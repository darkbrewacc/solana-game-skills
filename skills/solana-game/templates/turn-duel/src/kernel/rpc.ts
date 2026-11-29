// Talking to a chain over RPC, with the kit 8 plugin pattern: createClient().use(...).
//
// connectRpcChain also decides which network it is (network.ts) and refuses networks the caller
// did not allow. Mainnet is never allowed: this package has no mainnet write path.

import { createClient, type Address } from '@solana/kit';
import { solanaRpcConnection } from '@solana/kit-plugin-rpc';

import { TURN_DUEL_PROGRAM_ADDRESS } from '../generated/programs';
import { airdropLocal, BurnerRefusedError } from './burner';
import { fetchChainClock, type GameChain } from './chain';
import { detectCluster, type ClusterInfo, type ClusterName } from './network';
import { rpcTransport } from './send';

/**
 * A Kit client with an RPC connection (and RPC subscriptions, created lazily). The plugin turns
 * http://127.0.0.1:8899 into ws://127.0.0.1:8900 for subscriptions; pass `rpcSubscriptionsUrl`
 * when your chain uses other ports. The game itself only polls, so it never needs them.
 */
export function createRpcClient(rpcUrl: string, rpcSubscriptionsUrl?: string) {
  return createClient().use(solanaRpcConnection({ rpcUrl, ...(rpcSubscriptionsUrl ? { rpcSubscriptionsUrl } : {}) }));
}

/** The full Solana RPC the client above provides. */
export type GameRpc = ReturnType<typeof createRpcClient>['rpc'];

export interface ConnectOptions {
  readonly rpcUrl: string;
  /** Networks the caller accepts. Default: the local chain and devnet. Mainnet is always refused. */
  readonly allow?: readonly ClusterName[];
  /** Defaults to the address in the IDL. */
  readonly programAddress?: Address;
}

/** A chain reached over RPC, after checking which network it is. */
export interface RpcChain extends GameChain {
  readonly rpc: GameRpc;
}

/** Connects, identifies the network, and refuses networks outside `allow` (mainnet always). */
export async function connectRpcChain(options: ConnectOptions): Promise<RpcChain> {
  const allow = options.allow ?? ['local', 'devnet'];
  const client = createRpcClient(options.rpcUrl);
  const cluster: ClusterInfo = await detectCluster(client.rpc, options.rpcUrl);
  if (cluster.name === 'mainnet') {
    throw new BurnerRefusedError(`${cluster.reason} This game never writes to mainnet.`);
  }
  if (!allow.includes(cluster.name)) {
    const wanted = allow.map((name) => (name === 'local' ? 'the local chain' : name)).join(' or ');
    throw new BurnerRefusedError(`This only runs on ${wanted}. ${cluster.reason}`);
  }
  return {
    cluster,
    programAddress: options.programAddress ?? TURN_DUEL_PROGRAM_ADDRESS,
    rpc: client.rpc,
    transport: rpcTransport(client.rpc),
    async airdrop(recipient, amount) {
      await airdropLocal(client.rpc, cluster, recipient, amount);
    },
    async now() {
      return fetchChainClock(client.rpc);
    },
  };
}
