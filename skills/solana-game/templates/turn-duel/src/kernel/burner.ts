// Burner wallets: throwaway player keys for test networks only. Each browser origin keeps its
// own (localStorage), so http://localhost:<port> and http://127.0.0.1:<port> are two different
// players. Bots in Node keep theirs in memory.
//
// A burner refuses to be created, loaded or used to sign when the network is mainnet (by
// genesis hash or by a mainnet-looking RPC address), and it only works on the local chain and
// devnet. The checks are recomputed from the raw genesis hash and RPC address every time, never
// trusted from a label.
//
// Builds whose mode is not local or devnet must leave this file out; scan.mjs looks for
// BURNER_CODE_MARKER in production bundles.

import {
  createKeyPairSignerFromPrivateKeyBytes,
  getBase64Decoder,
  getBase64Encoder,
  lamports,
  type Address,
  type GetSignatureStatusesApi,
  type KeyPairSigner,
  type RequestAirdropApi,
  type Rpc,
  type Signature,
  type TransactionPartialSigner,
} from '@solana/kit';

import { classifyCluster, isLocalHost, isMainnetGenesis, matchesMainnetHost, rpcHost, type ClusterInfo } from './network';

/** A fixed string that marks burner code, so scans can find it in a production bundle. */
export const BURNER_CODE_MARKER = 'turn-duel:burner-wallet:v1';

/** Thrown when a burner is refused (mainnet, or a network it was not made for). */
export class BurnerRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BurnerRefusedError';
  }
}

/** The raw facts a burner check needs. */
export type NetworkFacts = Pick<ClusterInfo, 'genesisHash' | 'rpcUrl'>;

/** Networks a burner may live on. */
export type BurnerNetwork = 'local' | 'devnet';

/** Decides whether a burner may be used on this network. Pure: no network calls. */
export function checkBurnerNetwork(network: NetworkFacts): { ok: true; network: BurnerNetwork } | { ok: false; reason: string } {
  const host = rpcHost(network.rpcUrl);
  if (isMainnetGenesis(network.genesisHash)) {
    return { ok: false, reason: `Test wallets never work on mainnet, and the chain at ${host} reports mainnet's genesis hash.` };
  }
  if (matchesMainnetHost(network.rpcUrl)) {
    return { ok: false, reason: `Test wallets never work on mainnet, and ${host} looks like a mainnet RPC address.` };
  }
  const cluster = classifyCluster(network);
  if (cluster.name === 'local' || cluster.name === 'devnet') return { ok: true, network: cluster.name };
  return { ok: false, reason: `Test wallets only work on the local chain and devnet. ${cluster.reason}` };
}

/** Throws a `BurnerRefusedError` unless a burner may be used on this network. */
export function assertBurnerAllowed(network: NetworkFacts): BurnerNetwork {
  const verdict = checkBurnerNetwork(network);
  if (!verdict.ok) throw new BurnerRefusedError(verdict.reason);
  return verdict.network;
}

/** Where burners are kept: localStorage in a browser, memory in Node. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Storage that lives only as long as the page or process. */
export function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** The browser's localStorage when it exists and works (private modes can block it), else null. */
export function browserStorage(): KeyValueStorage | null {
  try {
    const storage = (globalThis as { localStorage?: KeyValueStorage }).localStorage;
    if (!storage) return null;
    const probe = 'turn-duel.storage-probe';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** localStorage when available, otherwise memory (the burner then lasts until the page closes). */
export function defaultBurnerStorage(): KeyValueStorage {
  return browserStorage() ?? memoryStorage();
}

/** A player key for test networks. Only `signer` can sign, and it re-checks the network first. */
export interface Burner {
  /** Always BURNER_CODE_MARKER, so the marker stays in any bundle that makes or loads a burner. */
  readonly kind: typeof BURNER_CODE_MARKER;
  readonly address: Address;
  readonly signer: TransactionPartialSigner;
  /** The network it was loaded for; sending elsewhere is refused (see ChainPlayer). */
  readonly cluster: ClusterInfo;
  readonly network: BurnerNetwork;
  /** Which saved burner this is, such as "player" or "bot". */
  readonly slot: string;
}

export interface BurnerOptions {
  readonly cluster: ClusterInfo;
  readonly storage?: KeyValueStorage;
  /** Several burners can live side by side (for example "player" and "bot"). Letters, digits, - and _. */
  readonly slot?: string;
}

interface StoredBurner {
  v: 1;
  address: string;
  seed: string;
  network: BurnerNetwork;
  createdAt: string;
}

export function burnerStorageKey(network: BurnerNetwork, slot: string): string {
  return `turn-duel.burner.v1.${network}.${slot}`;
}

function slotOf(options: BurnerOptions): string {
  const slot = options.slot ?? 'player';
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(slot)) throw new BurnerRefusedError('A burner slot name may only use letters, digits, - and _ (up to 32).');
  return slot;
}

/**
 * Wraps a key so it re-checks the network before every signature. Exported for tests; use
 * `loadBurner`, `createBurner` or `loadOrCreateBurner` in game code.
 */
export function guardBurnerSigner(inner: KeyPairSigner, network: NetworkFacts): TransactionPartialSigner {
  return Object.freeze({
    address: inner.address,
    async signTransactions(...args: Parameters<KeyPairSigner['signTransactions']>) {
      assertBurnerAllowed(network);
      return inner.signTransactions(...args);
    },
  });
}

async function burnerFromSeed(seed: Uint8Array, options: BurnerOptions, network: BurnerNetwork, slot: string): Promise<Burner> {
  const key = await createKeyPairSignerFromPrivateKeyBytes(seed);
  seed.fill(0);
  return Object.freeze({
    kind: BURNER_CODE_MARKER,
    address: key.address,
    signer: guardBurnerSigner(key, options.cluster),
    cluster: options.cluster,
    network,
    slot,
  });
}

/** The saved burner for this network and slot, or null when there is none (or it is damaged). */
export async function loadBurner(options: BurnerOptions): Promise<Burner | null> {
  const network = assertBurnerAllowed(options.cluster);
  const slot = slotOf(options);
  const storage = options.storage ?? defaultBurnerStorage();
  const raw = storage.getItem(burnerStorageKey(network, slot));
  if (raw === null) return null;
  let stored: StoredBurner;
  try {
    stored = JSON.parse(raw) as StoredBurner;
  } catch {
    return null;
  }
  if (stored?.v !== 1 || stored.network !== network || typeof stored.seed !== 'string') return null;
  const seed = new Uint8Array(getBase64Encoder().encode(stored.seed));
  if (seed.length !== 32) return null;
  const burner = await burnerFromSeed(seed, options, network, slot);
  // A saved address that does not match its key means the entry was edited: ignore it.
  return burner.address === stored.address ? burner : null;
}

/** Makes a new burner and saves it, replacing any burner in the same network and slot. */
export async function createBurner(options: BurnerOptions): Promise<Burner> {
  const network = assertBurnerAllowed(options.cluster);
  const slot = slotOf(options);
  const storage = options.storage ?? defaultBurnerStorage();
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const encoded = getBase64Decoder().decode(seed);
  const burner = await burnerFromSeed(seed, options, network, slot);
  const record: StoredBurner = { v: 1, address: burner.address, seed: encoded, network, createdAt: new Date().toISOString() };
  storage.setItem(burnerStorageKey(network, slot), JSON.stringify(record));
  return burner;
}

/** The saved burner, or a new one when none is saved yet. */
export async function loadOrCreateBurner(options: BurnerOptions): Promise<Burner> {
  return (await loadBurner(options)) ?? createBurner(options);
}

/** Deletes the saved burner for this network and slot (its test SOL is lost with it). */
export function forgetBurner(options: BurnerOptions): void {
  const network = assertBurnerAllowed(options.cluster);
  (options.storage ?? defaultBurnerStorage()).removeItem(burnerStorageKey(network, slotOf(options)));
}

/** True only for a local test chain, by the raw facts (not by the label). */
export function isLocalChain(network: NetworkFacts): boolean {
  return !isMainnetGenesis(network.genesisHash) && !matchesMainnetHost(network.rpcUrl) && isLocalHost(network.rpcUrl) && classifyCluster(network).name === 'local';
}

/**
 * Asks the local chain for free test SOL and waits until the airdrop is confirmed. Refuses every
 * network except a local test chain (devnet airdrops are rate-limited and have their own script).
 */
export async function airdropLocal(
  rpc: Rpc<RequestAirdropApi & GetSignatureStatusesApi>,
  cluster: ClusterInfo,
  recipient: Address,
  amount: bigint,
  options: { timeoutMs?: number; pollIntervalMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<Signature> {
  if (!isLocalChain(cluster)) {
    throw new BurnerRefusedError(`Free airdrops only work on the local test chain. ${classifyCluster(cluster).reason}`);
  }
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const signature = await rpc.requestAirdrop(recipient, lamports(amount), { commitment: 'confirmed' }).send();
  const giveUpAt = Date.now() + (options.timeoutMs ?? 30_000);
  for (;;) {
    const { value } = await rpc.getSignatureStatuses([signature]).send();
    const status = value[0];
    if (status?.err) throw new Error(`The local airdrop failed on chain (${JSON.stringify(status.err, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}).`);
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) return signature;
    if (Date.now() > giveUpAt) throw new Error(`The local chain at ${cluster.host} did not confirm the airdrop in time. Is it still running?`);
    await sleep(options.pollIntervalMs ?? 400);
  }
}
