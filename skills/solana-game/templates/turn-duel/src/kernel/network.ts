// Which network (cluster) is this? The answer decides what the game may do: test wallets
// (burners) and free local airdrops only work on test networks, never on mainnet.
//
// The chain's genesis hash is the strongest signal: it is fixed for mainnet, devnet and
// testnet (stack.json "clusters"). A local chain (Surfpool --offline, solana-test-validator)
// reports a fresh random hash, so "local" means: a local RPC host and a hash that is none of the
// public ones. Surfpool without --offline copies mainnet and reports mainnet's hash, so it is
// treated as mainnet even on 127.0.0.1.

import type { GetGenesisHashApi, Rpc } from '@solana/kit';

import { CLUSTERS } from './clusters.generated';
import { ChainUnreachableError } from './errors';

export type ClusterName = 'mainnet' | 'devnet' | 'testnet' | 'local' | 'unknown';

/** What the game knows about the network it talks to. Frozen, so it cannot be edited later. */
export interface ClusterInfo {
  readonly name: ClusterName;
  /** The RPC address, for connecting only. Never show it: hosted RPC addresses can hold an API key. */
  readonly rpcUrl: string;
  /** Host and port only, safe to show to players. */
  readonly host: string;
  /** What the chain reported from getGenesisHash (`null` for the in-process test chain). */
  readonly genesisHash: string | null;
  /** One plain sentence saying how the network was recognised. */
  readonly reason: string;
}

/** The address used for the in-process LiteSVM chain in bots and tests (no network at all). */
export const IN_PROCESS_RPC_URL = 'litesvm://in-process';

function parse(rpcUrl: string): URL | null {
  try {
    return new URL(rpcUrl);
  } catch {
    return null;
  }
}

/** Host and port of an RPC address, lowercase, without any path, query or password. */
export function rpcHost(rpcUrl: string): string {
  if (rpcUrl === IN_PROCESS_RPC_URL) return 'in-process test chain';
  const url = parse(rpcUrl);
  return url ? url.host.toLowerCase() : 'an address that is not a valid URL';
}

/** Host plus path, lowercase: what the stack.json host patterns are matched against. */
function hostAndPath(rpcUrl: string): string | null {
  const url = parse(rpcUrl);
  return url ? `${url.hostname}${url.pathname}`.toLowerCase() : null;
}

function matchesAny(rpcUrl: string, patterns: readonly string[]): boolean {
  const text = hostAndPath(rpcUrl);
  return text !== null && patterns.some((pattern) => text.includes(pattern));
}

/** True for 127.0.0.1, localhost, [::1] and 0.0.0.0 (exact host match), and the in-process chain. */
export function isLocalHost(rpcUrl: string): boolean {
  if (rpcUrl === IN_PROCESS_RPC_URL) return true;
  const url = parse(rpcUrl);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return false;
  return (CLUSTERS.local.knownRpcHostPatterns as readonly string[]).includes(url.hostname.toLowerCase());
}

/** True when the RPC address looks like a mainnet endpoint (any mainnet pattern from stack.json). */
export function matchesMainnetHost(rpcUrl: string): boolean {
  return matchesAny(rpcUrl, CLUSTERS.mainnet.knownRpcHostPatterns);
}

/** True when the genesis hash is mainnet's. */
export function isMainnetGenesis(genesisHash: string | null | undefined): boolean {
  return genesisHash === CLUSTERS.mainnet.genesisHash;
}

function publicClusterFor(genesisHash: string | null): 'mainnet' | 'devnet' | 'testnet' | null {
  if (genesisHash === null) return null;
  if (genesisHash === CLUSTERS.mainnet.genesisHash) return 'mainnet';
  if (genesisHash === CLUSTERS.devnet.genesisHash) return 'devnet';
  if (genesisHash === CLUSTERS.testnet.genesisHash) return 'testnet';
  return null;
}

/**
 * Decides the cluster from the genesis hash and the RPC address. Pure: no network calls.
 * When the two signals disagree, the answer is never "local" or "devnet".
 */
export function classifyCluster(input: { genesisHash: string | null; rpcUrl: string }): ClusterInfo {
  const { genesisHash, rpcUrl } = input;
  const host = rpcHost(rpcUrl);
  const result = (name: ClusterName, reason: string): ClusterInfo => Object.freeze({ name, rpcUrl, host, genesisHash, reason });
  const known = publicClusterFor(genesisHash);
  const mainnetHost = matchesMainnetHost(rpcUrl);

  if (known === 'mainnet') return result('mainnet', `The chain at ${host} reports mainnet's genesis hash, so it is mainnet (real money).`);
  if (mainnetHost) return result('mainnet', `The address ${host} looks like a mainnet RPC, so it is treated as mainnet (real money).`);
  if (known === 'devnet' || known === 'testnet') {
    return result(known, `The chain at ${host} reports ${known}'s genesis hash, so it is ${known} (test money).`);
  }
  if (rpcUrl === IN_PROCESS_RPC_URL && genesisHash === null) {
    return result('local', 'This is the in-process test chain (LiteSVM): fake money, nothing leaves this computer.');
  }
  if (isLocalHost(rpcUrl)) {
    if (genesisHash === null) return result('unknown', `I could not read which chain runs at ${host}.`);
    return result('local', `The chain at ${host} runs on this computer and is not a public network, so it is a local test chain (fake money).`);
  }
  return result('unknown', `I can't tell which network ${host} is: its genesis hash is not mainnet's, devnet's or testnet's, and it is not on this computer.`);
}

/** The in-process LiteSVM chain used by the bots and tests. */
export function inProcessCluster(): ClusterInfo {
  return classifyCluster({ genesisHash: null, rpcUrl: IN_PROCESS_RPC_URL });
}

/** Asks the chain for its genesis hash and decides the cluster. */
export async function detectCluster(rpc: Rpc<GetGenesisHashApi>, rpcUrl: string): Promise<ClusterInfo> {
  let genesisHash: string;
  try {
    genesisHash = await rpc.getGenesisHash().send();
  } catch (err) {
    throw new ChainUnreachableError(
      `Couldn't reach the chain at ${rpcHost(rpcUrl)} to check which network it is. ` +
        (isLocalHost(rpcUrl) ? 'Is the local chain running? Start it with npm run chain.' : 'Check the address and your connection.'),
      err,
    );
  }
  return classifyCluster({ genesisHash, rpcUrl });
}

/** True for mainnet by either signal: its genesis hash or a mainnet-looking RPC address. */
export function isMainnet(info: Pick<ClusterInfo, 'genesisHash' | 'rpcUrl'>): boolean {
  return isMainnetGenesis(info.genesisHash) || matchesMainnetHost(info.rpcUrl);
}

/** The words the network banner shows, so the player always knows what kind of money is involved. */
export function bannerText(info: ClusterInfo | 'practice'): string {
  if (info === 'practice') return 'Practice — no blockchain';
  switch (info.name) {
    case 'local':
      return 'Local test chain — fake money';
    case 'devnet':
      return 'Devnet — test money';
    case 'testnet':
      return 'Testnet — test money';
    case 'mainnet':
      return 'Mainnet — real money';
    default:
      return 'Unknown network — careful';
  }
}
