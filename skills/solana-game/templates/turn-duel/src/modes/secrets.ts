// Coin-flip secrets, kept until they are revealed so a page reload in the middle of a coin flip
// does not lose them. A secret is random bytes for one match only (never a key): it only decides
// who moves first, and it is deleted once revealed.

export interface SecretStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array | null {
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export class SecretStore {
  private readonly storage: SecretStorage;
  private readonly owner: string;
  /** Also kept in memory, for browsers that block storage. */
  private readonly memory = new Map<string, Uint8Array>();

  constructor(storage: SecretStorage, owner: string) {
    this.storage = storage;
    this.owner = owner;
  }

  private key(match: string): string {
    return `turn-duel.coinflip.v1.${this.owner}.${match}`;
  }

  save(match: string, secret: Uint8Array): void {
    this.memory.set(match, secret.slice());
    try {
      this.storage.setItem(this.key(match), toBase64(secret));
    } catch {
      // Storage can be blocked; the secret then lives only as long as the page.
    }
  }

  load(match: string): Uint8Array | null {
    const kept = this.memory.get(match);
    if (kept) return kept.slice();
    try {
      const raw = this.storage.getItem(this.key(match));
      const bytes = raw ? fromBase64(raw) : null;
      return bytes && bytes.length === 32 ? bytes : null;
    } catch {
      return null;
    }
  }

  forget(match: string): void {
    this.memory.delete(match);
    try {
      this.storage.removeItem(this.key(match));
    } catch {
      // Nothing to do.
    }
  }
}
