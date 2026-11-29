// Burners must refuse mainnet: by its genesis hash and by mainnet-looking RPC hosts, when
// creating, loading and signing. They work on the local chain and devnet only.

import { blockhash, compileTransaction, generateKeyPairSigner, type GetSignatureStatusesApi, type RequestAirdropApi, type Rpc } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import {
  BURNER_CODE_MARKER,
  BurnerRefusedError,
  airdropLocal,
  burnerStorageKey,
  checkBurnerNetwork,
  createBurner,
  forgetBurner,
  guardBurnerSigner,
  loadBurner,
  loadOrCreateBurner,
  memoryStorage,
  type KeyValueStorage,
} from './burner';
import { TURN_DUEL_PROGRAM_ADDRESS } from '../generated/programs';
import { CLUSTERS } from './clusters.generated';
import { classifyCluster, inProcessCluster } from './network';
import { buildMessage } from './send';

const RANDOM = 'FAKEgenesisHash1111111111111111111111111111';
const local = classifyCluster({ genesisHash: RANDOM, rpcUrl: 'http://127.0.0.1:8899' });
const devnet = classifyCluster({ genesisHash: CLUSTERS.devnet.genesisHash, rpcUrl: 'https://api.devnet.solana.com' });
const mainnetByHash = classifyCluster({ genesisHash: CLUSTERS.mainnet.genesisHash, rpcUrl: 'http://127.0.0.1:8899' });
const mainnetByHost = classifyCluster({ genesisHash: RANDOM, rpcUrl: 'https://api.mainnet-beta.solana.com' });
const mainnetProvider = classifyCluster({ genesisHash: CLUSTERS.devnet.genesisHash, rpcUrl: 'https://mainnet.helius-rpc.com/?api-key=x' });
const testnet = classifyCluster({ genesisHash: CLUSTERS.testnet.genesisHash, rpcUrl: 'https://api.testnet.solana.com' });
const unknown = classifyCluster({ genesisHash: RANDOM, rpcUrl: 'https://rpc.example.com' });

/** Storage that records every touch, to prove a refusal happens before storage is read or written. */
function spyStorage(): KeyValueStorage & { touches: string[] } {
  const inner = memoryStorage();
  const touches: string[] = [];
  return {
    touches,
    getItem: (key) => (touches.push(`get ${key}`), inner.getItem(key)),
    setItem: (key, value) => (touches.push(`set ${key}`), inner.setItem(key, value)),
    removeItem: (key) => (touches.push(`remove ${key}`), inner.removeItem(key)),
  };
}

async function unsignedTransaction(feePayer: Awaited<ReturnType<typeof generateKeyPairSigner>>) {
  const message = buildMessage(feePayer, [{ programAddress: TURN_DUEL_PROGRAM_ADDRESS, data: new Uint8Array([1]) }], {
    blockhash: blockhash('11111111111111111111111111111111'),
    lastValidBlockHeight: 10n,
  });
  return compileTransaction(message);
}

describe('burner wallets refuse mainnet', () => {
  for (const [label, cluster] of [
    ["mainnet's genesis hash (even on 127.0.0.1)", mainnetByHash],
    ['a mainnet RPC host', mainnetByHost],
    ['a mainnet provider host with a devnet hash', mainnetProvider],
  ] as const) {
    it(`refuses to create, load or forget on ${label}`, async () => {
      const storage = spyStorage();
      await expect(createBurner({ cluster, storage })).rejects.toBeInstanceOf(BurnerRefusedError);
      await expect(loadBurner({ cluster, storage })).rejects.toBeInstanceOf(BurnerRefusedError);
      await expect(loadOrCreateBurner({ cluster, storage })).rejects.toThrow(/never work on mainnet/);
      expect(() => forgetBurner({ cluster, storage })).toThrow(BurnerRefusedError);
      expect(storage.touches).toEqual([]);
    });
  }

  it('refuses to sign when the network is mainnet', async () => {
    const key = await generateKeyPairSigner();
    const tx = await unsignedTransaction(key);
    for (const network of [mainnetByHash, mainnetByHost]) {
      const guarded = guardBurnerSigner(key, network);
      await expect(guarded.signTransactions([tx as never])).rejects.toBeInstanceOf(BurnerRefusedError);
    }
    const allowed = guardBurnerSigner(key, local);
    const [signatures] = await allowed.signTransactions([tx as never]);
    expect(signatures?.[key.address]).toHaveLength(64);
  });

  it('refuses testnet and unknown networks', () => {
    expect(checkBurnerNetwork(testnet).ok).toBe(false);
    expect(checkBurnerNetwork(unknown).ok).toBe(false);
  });
});

describe('burner wallets on test networks', () => {
  it('creates, saves and reloads the same key on the local chain', async () => {
    const storage = memoryStorage();
    const created = await createBurner({ cluster: local, storage });
    const loaded = await loadBurner({ cluster: local, storage });
    expect(loaded?.address).toBe(created.address);
    expect((await loadOrCreateBurner({ cluster: local, storage })).address).toBe(created.address);
    expect(storage.getItem(burnerStorageKey('local', 'player'))).toContain(created.address);
    expect(created.network).toBe('local');
  });

  it('keeps separate burners per slot and per network', async () => {
    const storage = memoryStorage();
    const player = await createBurner({ cluster: local, storage, slot: 'player' });
    const bot = await createBurner({ cluster: local, storage, slot: 'bot' });
    const onDevnet = await loadOrCreateBurner({ cluster: devnet, storage });
    expect(new Set([player.address, bot.address, onDevnet.address]).size).toBe(3);
    expect(onDevnet.network).toBe('devnet');
  });

  it('works for the in-process test chain', async () => {
    const burner = await createBurner({ cluster: inProcessCluster(), storage: memoryStorage() });
    expect(burner.network).toBe('local');
  });

  it('ignores damaged or edited entries', async () => {
    const storage = memoryStorage();
    const key = burnerStorageKey('local', 'player');
    storage.setItem(key, 'not json');
    expect(await loadBurner({ cluster: local, storage })).toBeNull();
    const created = await createBurner({ cluster: local, storage });
    const record = JSON.parse(storage.getItem(key) ?? '{}') as { address: string };
    storage.setItem(key, JSON.stringify({ ...record, address: '11111111111111111111111111111111' }));
    expect(await loadBurner({ cluster: local, storage })).toBeNull();
    forgetBurner({ cluster: local, storage });
    expect(storage.getItem(key)).toBeNull();
    expect(created.address).toBeTruthy();
  });

  it('rejects odd slot names', async () => {
    await expect(createBurner({ cluster: local, storage: memoryStorage(), slot: '../x' })).rejects.toBeInstanceOf(BurnerRefusedError);
  });

  it('carries a marker that production-bundle scans can find', async () => {
    expect(BURNER_CODE_MARKER).toMatch(/burner/);
    // Every burner carries the marker, so a bundle that makes or loads one keeps the string (the
    // bundler cannot drop it as unused), and scan.mjs finds burner code in production builds.
    const burner = await createBurner({ cluster: local, storage: memoryStorage() });
    expect(burner.kind).toBe(BURNER_CODE_MARKER);
  });
});

describe('local airdrop', () => {
  function mockAirdropRpc() {
    const calls: string[] = [];
    const rpc = {
      requestAirdrop: () => ({ send: async () => (calls.push('requestAirdrop'), 'airdrop-sig') }),
      getSignatureStatuses: () => ({
        send: async () => (calls.push('getSignatureStatuses'), { context: { slot: 1n }, value: [{ err: null, confirmationStatus: 'confirmed', slot: 1n }] }),
      }),
    } as unknown as Rpc<RequestAirdropApi & GetSignatureStatusesApi>;
    return { rpc, calls };
  }

  it('asks the local chain and waits for confirmation', async () => {
    const { rpc, calls } = mockAirdropRpc();
    const key = await generateKeyPairSigner();
    await airdropLocal(rpc, local, key.address, 1_000_000_000n, { sleep: async () => {} });
    expect(calls).toEqual(['requestAirdrop', 'getSignatureStatuses']);
  });

  it('refuses every network but a local chain, before calling it', async () => {
    const key = await generateKeyPairSigner();
    for (const cluster of [devnet, testnet, mainnetByHash, mainnetByHost, unknown]) {
      const { rpc, calls } = mockAirdropRpc();
      await expect(airdropLocal(rpc, cluster, key.address, 1n)).rejects.toBeInstanceOf(BurnerRefusedError);
      expect(calls).toEqual([]);
    }
  });
});
