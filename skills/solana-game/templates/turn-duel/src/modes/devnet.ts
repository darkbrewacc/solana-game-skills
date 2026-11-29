// Devnet mode: Solana's public practice network (test money). The page reads
// public/chain.devnet.json, written by npm run share; without it, devnet is not set up yet.
//
// Players use a guest burner funded by the person who shared the game ("fund a friend", no
// faucet), or a Wallet Standard wallet set to devnet. Sending is refused off devnet.

import type { GameConfig } from '../config/game-config';
import { connectFromChainFile, createWalletConnector, defaultBurnerStorage, explainFailure, isAddressText, loadChainFile } from '../kernel';
import { ChainSession, type PageLocation } from './chain-session';

export function createDevnetSession(input: {
  config: GameConfig;
  base: string;
  location: PageLocation;
  initialMatch: string | null;
  fundRecipient: string | null;
}): ChainSession {
  const fundRecipient = input.fundRecipient && isAddressText(input.fundRecipient) ? input.fundRecipient : null;
  return new ChainSession({
    mode: 'devnet',
    config: input.config,
    storage: defaultBurnerStorage(),
    location: input.location,
    initialMatch: input.initialMatch,
    fundRecipient,
    wallets: () => createWalletConnector(),
    visible: () => document.visibilityState !== 'hidden',
    connect: async () => {
      if (input.fundRecipient && !fundRecipient) return { ok: false, reason: "That fund link doesn't hold a valid address. Ask your friend to copy it again." };
      const check = await loadChainFile('devnet', input.base);
      if (!check) {
        return {
          ok: false,
          reason: "This game isn't on devnet yet. Its owner runs npm run share to put it there. Practice mode works without it.",
        };
      }
      if (!check.ok) return { ok: false, reason: check.reason };
      try {
        const game = await connectFromChainFile(check.file, 'devnet');
        return { ok: true, chain: game.chain, configAddress: game.config, settings: game.settings, fundingRpc: game.chain.rpc };
      } catch (err) {
        return { ok: false, reason: explainFailure(err).message };
      }
    },
  });
}
