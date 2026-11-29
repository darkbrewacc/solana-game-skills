// The browser learns where its chain is from a small public file:
//
//   public/chain.local.json   written by npm run chain (the local test chain)
//   public/chain.devnet.json  written by npm run share (devnet)
//
// { "rpcUrl", "programId", "configAddress", "authority", "slug" }: public addresses and URLs
// only, never keys. This file checks it before anything connects: a local file must point at
// this computer, a devnet file must not, and neither may look like mainnet. The config address
// must be the one its authority and slug give, which catches a stale or hand-edited file.

import { isAddress, type Address } from '@solana/kit';

import { assertProgramLoaded, type GameChain } from './chain';
import { isLocalHost, matchesMainnetHost, rpcHost } from './network';
import { checkSlug, fetchConfig, findConfigAddress, type GameConfig } from './program';
import { connectRpcChain, type RpcChain } from './rpc';

export type ChainFileMode = 'local' | 'devnet';

export interface ChainFile {
  readonly rpcUrl: string;
  readonly programId: Address;
  readonly configAddress: Address;
  readonly authority: Address;
  readonly slug: string;
}

export type ChainFileCheck = { readonly ok: true; readonly file: ChainFile } | { readonly ok: false; readonly reason: string };

function fileName(mode: ChainFileMode): string {
  return mode === 'local' ? 'public/chain.local.json' : 'public/chain.devnet.json';
}

/** True for a valid Solana address (base58, 32 bytes), such as the one in a fund link. */
export function isAddressText(value: string): value is Address {
  return isAddress(value);
}

/** Checks the shape and the safety rules of a chain file. Pure: no network calls. */
export function parseChainFile(raw: unknown, mode: ChainFileMode): ChainFileCheck {
  const name = fileName(mode);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, reason: `${name} is not a JSON object.` };
  const r = raw as Record<string, unknown>;
  const rpcUrl = r.rpcUrl;
  if (typeof rpcUrl !== 'string') return { ok: false, reason: `${name} has no rpcUrl.` };
  let url: URL;
  try {
    url = new URL(rpcUrl);
  } catch {
    return { ok: false, reason: `The rpcUrl in ${name} is not a valid address.` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: `The rpcUrl in ${name} must start with http:// or https://.` };
  if (matchesMainnetHost(rpcUrl)) return { ok: false, reason: `${name} points at ${rpcHost(rpcUrl)}, which looks like mainnet. This game never connects to mainnet.` };
  if (mode === 'local' && !isLocalHost(rpcUrl)) {
    return { ok: false, reason: `Local mode only talks to a chain on this computer, but ${name} points at ${rpcHost(rpcUrl)}.` };
  }
  if (mode === 'devnet' && isLocalHost(rpcUrl)) {
    return { ok: false, reason: `${name} points at this computer (${rpcHost(rpcUrl)}). Devnet mode needs a devnet address.` };
  }
  if (url.username || url.password) return { ok: false, reason: `The rpcUrl in ${name} contains a user name or password. Keep keyed addresses out of public files.` };
  for (const key of ['programId', 'configAddress', 'authority'] as const) {
    const value = r[key];
    if (typeof value !== 'string' || !isAddress(value)) return { ok: false, reason: `${key} in ${name} is not a valid Solana address.` };
  }
  const slug = r.slug;
  if (typeof slug !== 'string' || checkSlug(slug) !== null) return { ok: false, reason: `slug in ${name} must be 1 to 32 bytes.` };
  return {
    ok: true,
    file: {
      rpcUrl,
      programId: r.programId as Address,
      configAddress: r.configAddress as Address,
      authority: r.authority as Address,
      slug,
    },
  };
}

/** Fetches and checks the chain file next to the page. Null when it does not exist yet. */
export async function loadChainFile(mode: ChainFileMode, base: string): Promise<ChainFileCheck | null> {
  const name = mode === 'local' ? 'chain.local.json' : 'chain.devnet.json';
  let response: Response;
  try {
    response = await fetch(new URL(name, base), { cache: 'no-store', headers: { accept: 'application/json' } });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('json')) return null; // a dev server answering with the page itself
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    return { ok: false, reason: `${fileName(mode)} is not valid JSON.` };
  }
  return parseChainFile(raw, mode);
}

export interface ConnectedGame {
  readonly chain: RpcChain;
  readonly config: Address;
  readonly settings: GameConfig;
}

/**
 * Connects to the chain a file names: checks the network by its genesis hash (only `mode` is
 * allowed, mainnet never), that the program is loaded and that the game's settings account exists.
 */
export async function connectFromChainFile(file: ChainFile, mode: ChainFileMode): Promise<ConnectedGame> {
  const expected = await findConfigAddress(file.authority, file.slug, file.programId);
  if (expected !== file.configAddress) {
    throw new Error(`${fileName(mode)} is out of date: its configAddress does not match its authority and slug. ${mode === 'local' ? 'Restart the local chain with npm run chain.' : 'Run npm run share again.'}`);
  }
  const chain = await connectRpcChain({ rpcUrl: file.rpcUrl, allow: [mode], programAddress: file.programId });
  await assertProgramLoaded(chain as GameChain);
  const settings = await fetchConfig(chain.rpc, file.configAddress);
  if (!settings) {
    throw new Error(
      mode === 'local'
        ? "The game's settings account isn't on this chain (it restarts empty). Run npm run chain again to set it up."
        : "The game's settings account isn't on devnet. Run npm run share to set it up.",
    );
  }
  return { chain, config: file.configAddress, settings };
}
