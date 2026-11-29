// The kernel parts the browser client added: the chain file check, test-SOL transfers (devnet
// only), the player's own matches, the wallet network rule and the Node-only key files.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { findProgramBinary } from '../../scripts/lib/program-binary.mjs';
import { createBurner, memoryStorage } from './burner';
import { parseChainFile } from './chain-file';
import { CLUSTERS } from './clusters.generated';
import { GameTxError } from './errors';
import { fetchBalance, matchAccountSpace, sendTestSol, transferSolInstruction } from './funding';
import { assertGameKeyPath, createKeypairFile, loadKeypairFile } from './keyfile';
import { startLiteSvmChain } from './litesvm';
import { listPlayerMatches, newMatchId, usesCoinFlip } from './lobby';
import { TxLog } from './log';
import { classifyCluster } from './network';
import { ChainPlayer } from './player';
import { DEFAULT_SETTINGS } from './program';
import { sendAndConfirm } from './send';
import { walletProblem } from './wallet';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROGRAM = '9SoYmbzpSht2Rv4AM93kQD2KjvuYHL1wNHPKkUy2wNdt';
const good = {
  rpcUrl: 'http://127.0.0.1:8899',
  programId: PROGRAM,
  configAddress: '9XzHYfJh9jUBtZvC3EcTH729LoAKm5RHAoBuNTW2B2N9',
  authority: 'CEbjhLnW4yxzsRZtF42HMpRrQMk25c4jbhoBbNsuVT9r',
  slug: 'grid-duel',
};

describe('chain files (public/chain.local.json, public/chain.devnet.json)', () => {
  it('accepts a local file that points at this computer', () => {
    expect(parseChainFile(good, 'local')).toEqual({ ok: true, file: good });
  });

  it('refuses mainnet hosts, remote hosts in local mode and this computer in devnet mode', () => {
    const reason = (raw: unknown, mode: 'local' | 'devnet') => {
      const check = parseChainFile(raw, mode);
      return check.ok ? null : check.reason;
    };
    expect(reason({ ...good, rpcUrl: 'https://api.mainnet-beta.solana.com' }, 'devnet')).toMatch(/looks like mainnet/);
    expect(reason({ ...good, rpcUrl: 'https://api.devnet.solana.com' }, 'local')).toMatch(/only talks to a chain on this computer/);
    expect(reason(good, 'devnet')).toMatch(/needs a devnet address/);
    expect(parseChainFile({ ...good, rpcUrl: 'https://api.devnet.solana.com' }, 'devnet').ok).toBe(true);
    expect(reason({ ...good, rpcUrl: 'https://user:pass@rpc.example.com' }, 'devnet')).toMatch(/user name or password/);
    expect(reason({ ...good, programId: 'not-an-address' }, 'local')).toMatch(/programId/);
    expect(reason({ ...good, slug: '' }, 'local')).toMatch(/slug/);
    expect(reason([], 'local')).toMatch(/not a JSON object/);
  });
});

describe('test SOL and matches on LiteSVM', () => {
  it('moves lamports with the System transfer, and sendTestSol refuses anything but devnet', async () => {
    const chain = startLiteSvmChain({ programPath: findProgramBinary(ROOT).path });
    const storage = memoryStorage();
    const from = await createBurner({ cluster: chain.cluster, storage, slot: 'from' });
    const to = await createBurner({ cluster: chain.cluster, storage, slot: 'to' });
    await chain.airdrop(from.address, 1_000_000_000n);
    await sendAndConfirm(chain.transport, from.signer, [transferSolInstruction(from.signer, to.address, 123_456_789n)]);
    expect(await fetchBalance(chain.rpc, to.address)).toBe(123_456_789n);

    const log = new TxLog();
    await expect(sendTestSol({ chain, signer: from.signer, recipient: to.address, lamports: 1n, log })).rejects.toBeInstanceOf(GameTxError);
    expect(log.entries.at(-1)?.text).toMatch(/^Not sent: Funding a friend only works on devnet/);
    expect(await fetchBalance(chain.rpc, to.address)).toBe(123_456_789n);
    expect(matchAccountSpace()).toBe(340);
  });

  it("lists a player's own matches (created or joined) newest first", async () => {
    const chain = startLiteSvmChain({ programPath: findProgramBinary(ROOT).path });
    const storage = memoryStorage();
    const make = async (slot: string) => {
      const burner = await createBurner({ cluster: chain.cluster, storage, slot });
      await chain.airdrop(burner.address, 1_000_000_000n);
      return ChainPlayer.fromBurner(chain, burner);
    };
    const host = await make('host');
    const x = await make('x');
    const o = await make('o');
    const config = await host.initConfig('lobby-test', DEFAULT_SETTINGS);
    await x.register(config);
    await o.register(config);
    const first = await x.createMatch(config, newMatchId());
    const second = await o.createMatch(config, newMatchId());
    await x.joinMatch(second);
    const mine = await listPlayerMatches(chain.rpc, config, x.address);
    expect(mine.map((m) => m.address).sort()).toEqual([first, second].sort());
    expect((await listPlayerMatches(chain.rpc, config, host.address))).toEqual([]);
    expect(usesCoinFlip(mine[0]!)).toBe(false);
  });
});

describe('wallet network rule', () => {
  const devnet = classifyCluster({ genesisHash: CLUSTERS.devnet.genesisHash, rpcUrl: 'https://api.devnet.solana.com' });
  const local = classifyCluster({ genesisHash: 'LocalHash11111111111111111111111111111111111', rpcUrl: 'http://127.0.0.1:8899' });
  const mainnet = classifyCluster({ genesisHash: CLUSTERS.mainnet.genesisHash, rpcUrl: 'https://api.mainnet-beta.solana.com' });

  it('signs only on devnet, for an account that supports devnet and version 0', () => {
    expect(walletProblem({ cluster: devnet }, ['solana:devnet', 'solana:mainnet'], true)).toBeNull();
    expect(walletProblem({ cluster: devnet }, ['solana:mainnet'], true)).toBe('Your wallet is set to another network. Switch it to Devnet to play.');
    expect(walletProblem({ cluster: devnet }, ['solana:devnet'], false)).toMatch(/version 0/);
    expect(walletProblem({ cluster: local }, ['solana:devnet'], true)).toMatch(/only used on devnet/);
    expect(walletProblem({ cluster: mainnet }, ['solana:devnet', 'solana:mainnet'], true)).toMatch(/never asks a wallet to sign on mainnet/);
  });
});

describe('key files (Node only)', () => {
  it('makes a private key file once, loads it back, and refuses the Solana CLI folder', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-duel-keys-'));
    try {
      const file = path.join(dir, 'local', 'game-master.json');
      const made = await createKeypairFile(file);
      expect((fs.statSync(file).mode & 0o777).toString(8)).toBe('600');
      expect((await loadKeypairFile(file)).address).toBe(made.address);
      await expect(createKeypairFile(file)).rejects.toThrow(/already exists/);
      expect(() => assertGameKeyPath(path.join(os.homedir(), '.config', 'solana', 'id.json'))).toThrow(/Refusing/);
      fs.writeFileSync(path.join(dir, 'bad.json'), '[1,2,3]');
      await expect(loadKeypairFile(path.join(dir, 'bad.json'))).rejects.toThrow(/not a Solana key file/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
