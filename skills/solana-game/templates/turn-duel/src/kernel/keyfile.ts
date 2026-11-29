// NODE ONLY. Key files for the local chain's game-master key (the authority of the game's
// settings account), in the Solana CLI format: a JSON array of 64 numbers.
//
// Keys are only ever passed by path. Nothing here prints, returns or logs key bytes; the buffers
// are zeroed after use. Keys under ~/.config/solana are refused: the game never touches the
// player's own Solana CLI wallet.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createKeyPairSignerFromBytes, createKeyPairSignerFromPrivateKeyBytes, getAddressEncoder, type KeyPairSigner } from '@solana/kit';

/** Throws when a key path points into ~/.config/solana (checked before any file or network access). */
export function assertGameKeyPath(file: string): void {
  refuseCliWallet(file);
}

function refuseCliWallet(file: string): string {
  const resolved = path.resolve(file);
  const cliDir = path.join(os.homedir(), '.config', 'solana');
  if (resolved === cliDir || resolved.startsWith(cliDir + path.sep)) {
    throw new Error('Refusing to use a key from ~/.config/solana. Game keys live in the game folder, in .keys/local/.');
  }
  return resolved;
}

/** Loads a key file (64 numbers). The file is read, used and wiped from memory. */
export async function loadKeypairFile(file: string): Promise<KeyPairSigner> {
  const resolved = refuseCliWallet(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch {
    throw new Error(`The key file at ${path.relative(process.cwd(), resolved) || resolved} could not be read as a key.`);
  }
  if (!Array.isArray(parsed) || parsed.length !== 64 || !parsed.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    throw new Error(`The key file at ${path.relative(process.cwd(), resolved) || resolved} is not a Solana key file (64 numbers).`);
  }
  const bytes = Uint8Array.from(parsed as number[]);
  parsed.fill(0);
  try {
    return await createKeyPairSignerFromBytes(bytes);
  } finally {
    bytes.fill(0);
  }
}

/** Makes a new key file (never overwrites one). The folder is created private (0700), the file 0600. */
export async function createKeypairFile(file: string): Promise<KeyPairSigner> {
  const resolved = refuseCliWallet(file);
  if (fs.existsSync(resolved)) throw new Error(`A key file already exists at ${resolved}; it was left untouched.`);
  fs.mkdirSync(path.dirname(resolved), { recursive: true, mode: 0o700 });
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const signer = await createKeyPairSignerFromPrivateKeyBytes(seed.slice());
  const full = new Uint8Array(64);
  full.set(seed, 0);
  full.set(getAddressEncoder().encode(signer.address), 32);
  const numbers = Array.from(full);
  try {
    fs.writeFileSync(resolved, JSON.stringify(numbers), { mode: 0o600, flag: 'wx' });
  } finally {
    seed.fill(0);
    full.fill(0);
    numbers.fill(0);
  }
  return signer;
}

/** The key at `file`, made first if it does not exist yet. */
export async function loadOrCreateKeypairFile(file: string): Promise<{ signer: KeyPairSigner; created: boolean }> {
  if (fs.existsSync(path.resolve(file))) return { signer: await loadKeypairFile(file), created: false };
  return { signer: await createKeypairFile(file), created: true };
}
