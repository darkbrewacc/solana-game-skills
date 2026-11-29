// Real wallets (Wallet Standard) for devnet play, through @solana/kit-plugin-wallet.
//
// - Only wallets that can sign a transaction without sending it are listed: the kernel simulates
//   first, then asks the wallet to sign, then sends and confirms by polling itself (send.ts).
// - The plugin is bound to the devnet chain ("solana:devnet"). Before every signature the signer
//   checks again that the game is connected to devnet (by genesis hash) and that the wallet
//   account supports devnet; otherwise nothing is signed: "Your wallet is set to another
//   network. Switch it to Devnet to play." (skills/game-client/references/wallets.md)
// - It never connects on its own on a first visit: connect() runs only when the player picks a
//   wallet. The plugin may reconnect silently later to the wallet the player picked before.

import {
  createClient,
  isTransactionModifyingSigner,
  isTransactionPartialSigner,
  type Address,
  type TransactionModifyingSigner,
  type TransactionPartialSigner,
  type TransactionSigner,
} from '@solana/kit';
import { isWalletWarmingUp, walletWithoutSigner, type WalletState } from '@solana/kit-plugin-wallet';

import type { GameChain } from './chain';
import { isMainnet } from './network';

export const DEVNET_CHAIN = 'solana:devnet';
const STORAGE_KEY = 'turn-duel.wallet.v1';

export interface WalletSummary {
  readonly status: WalletState['status'];
  readonly warmingUp: boolean;
  /** Names of the wallets found on this page that can play on devnet. */
  readonly wallets: readonly string[];
  readonly connected: {
    readonly name: string;
    readonly address: Address;
    readonly chains: readonly string[];
    readonly canSignVersion0: boolean;
  } | null;
}

export class WalletNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WalletNetworkError';
  }
}

/** Why a wallet may not sign on this chain right now, or null when it may. Pure. */
export function walletProblem(chain: Pick<GameChain, 'cluster'>, chains: readonly string[], canSignVersion0: boolean): string | null {
  if (isMainnet(chain.cluster)) return 'This game never asks a wallet to sign on mainnet. Nothing was signed.';
  if (chain.cluster.name !== 'devnet') return `Wallets are only used on devnet, and the game is connected to ${chain.cluster.host}. Nothing was signed.`;
  if (!chains.includes(DEVNET_CHAIN)) return 'Your wallet is set to another network. Switch it to Devnet to play.';
  if (!canSignVersion0) return "Your wallet can't sign version 0 transactions, which this game uses. Try another wallet.";
  return null;
}

export interface WalletConnector {
  summary(): WalletSummary;
  subscribe(listener: () => void): () => void;
  connect(name: string): Promise<void>;
  disconnect(): Promise<void>;
  /** The connected wallet's signer, wrapped so it re-checks the network before every signature. */
  signerFor(chain: GameChain): TransactionSigner;
  dispose(): void;
}

export function createWalletConnector(): WalletConnector {
  const client = createClient().use(
    walletWithoutSigner({
      chain: DEVNET_CHAIN,
      storageKey: STORAGE_KEY,
      filter: (wallet) => wallet.features.includes('solana:signTransaction'),
    }),
  );

  const summary = (): WalletSummary => {
    const state = client.wallet.getState();
    const connected = state.connected;
    return {
      status: state.status,
      warmingUp: isWalletWarmingUp(state.status),
      wallets: state.wallets.map((wallet) => wallet.name),
      connected: connected
        ? {
            name: connected.wallet.name,
            address: connected.account.address as Address,
            chains: [...connected.account.chains],
            canSignVersion0: connected.supportedTransactionVersions.has(0),
          }
        : null,
    };
  };

  return {
    summary,
    subscribe: (listener) => client.wallet.subscribe(listener),
    async connect(name) {
      const wallet = client.wallet.getState().wallets.find((w) => w.name === name);
      if (!wallet) throw new Error(`The wallet "${name}" isn't on this page any more. Reload and try again.`);
      try {
        await client.wallet.connect(wallet);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return; // a newer click won
        throw new Error('The wallet did not connect. If a window opened, approve it there, or pick another wallet.', { cause: err });
      }
    },
    async disconnect() {
      await client.wallet.disconnect();
    },
    signerFor(chain) {
      const state = client.wallet.getState();
      const connected = state.connected;
      if (!connected?.signer) throw new WalletNetworkError('Connect a wallet first.');
      const inner = connected.signer;
      const check = () => {
        const now = summary().connected;
        const problem = now ? walletProblem(chain, now.chains, now.canSignVersion0) : 'The wallet disconnected. Connect it again.';
        if (problem) throw new WalletNetworkError(problem);
      };
      check();
      if (isTransactionModifyingSigner(inner)) {
        const guarded: TransactionModifyingSigner = Object.freeze({
          address: inner.address,
          async modifyAndSignTransactions(...args: Parameters<TransactionModifyingSigner['modifyAndSignTransactions']>) {
            check();
            return inner.modifyAndSignTransactions(...args);
          },
        });
        return guarded;
      }
      if (isTransactionPartialSigner(inner)) {
        const guarded: TransactionPartialSigner = Object.freeze({
          address: inner.address,
          async signTransactions(...args: Parameters<TransactionPartialSigner['signTransactions']>) {
            check();
            return inner.signTransactions(...args);
          },
        });
        return guarded;
      }
      throw new WalletNetworkError('This wallet can only send transactions itself, so the game cannot check each move first. Try another wallet.');
    },
    dispose() {
      client[Symbol.dispose]();
    },
  };
}
