// Recognising private keys and seed phrases, so guards can block them.
// A 64-byte value only counts as a Solana keypair when its second half is the
// ed25519 public key derived from its first half (checked with node:crypto),
// so signatures, hashes and addresses are never mistaken for keys. A word list
// only counts as a seed phrase when every word is in the BIP39 English list
// and the checksum is valid.
import { createPrivateKey, createPublicKey, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_INDEX = new Map([...B58].map((c, i) => [c, i]));

export function base58Decode(s) {
  if (typeof s !== 'string' || s.length === 0 || s.length > 256) return null;
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  const le = []; // little-endian base-256 digits
  for (const ch of s) {
    const v = B58_INDEX.get(ch);
    if (v === undefined) return null;
    let carry = v;
    for (let j = 0; j < le.length; j++) {
      carry += le[j] * 58;
      le[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) { le.push(carry & 0xff); carry >>= 8; }
  }
  const out = Buffer.alloc(zeros + le.length);
  for (let k = 0; k < le.length; k++) out[zeros + k] = le[le.length - 1 - k];
  return out;
}

export function base58Encode(bytes) {
  const b = Buffer.from(bytes);
  let zeros = 0;
  while (zeros < b.length && b[zeros] === 0) zeros++;
  const digits = [];
  for (let i = zeros; i < b.length; i++) {
    let carry = b[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
}

// PKCS#8 DER prefix for a raw ed25519 seed (RFC 8410).
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

export function publicKeyFromSeed(seed) {
  const der = Buffer.concat([PKCS8_ED25519, Buffer.from(seed)]);
  const priv = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const spki = createPublicKey(priv).export({ format: 'der', type: 'spki' });
  return spki.subarray(spki.length - 32);
}

export function isVerifiedKeypair(bytes) {
  if (!bytes || bytes.length !== 64) return false;
  try {
    const b = Buffer.from(bytes);
    return publicKeyFromSeed(b.subarray(0, 32)).equals(b.subarray(32));
  } catch {
    return false;
  }
}

// ---- BIP39 ---------------------------------------------------------------

let WORDS = null;
let WORD_INDEX = null;

export function bip39Words() {
  if (!WORDS) {
    const text = readFileSync(new URL('../data/bip39-english.txt', import.meta.url), 'utf8');
    WORDS = text.split('\n').map((w) => w.trim()).filter(Boolean);
    WORD_INDEX = new Map(WORDS.map((w, i) => [w, i]));
  }
  return WORDS;
}

function wordIndex() {
  bip39Words();
  return WORD_INDEX;
}

const VALID_LENGTHS = [24, 21, 18, 15, 12];

export function bip39ChecksumValid(words) {
  const n = words.length;
  if (!VALID_LENGTHS.includes(n)) return false;
  const index = wordIndex();
  let bits = '';
  for (const w of words) {
    const v = index.get(w);
    if (v === undefined) return false;
    bits += v.toString(2).padStart(11, '0');
  }
  const csBits = (n * 11) / 33;
  const entBits = n * 11 - csBits;
  const entropy = Buffer.alloc(entBits / 8);
  for (let i = 0; i < entropy.length; i++) entropy[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const hash = createHash('sha256').update(entropy).digest();
  let hashBits = '';
  for (let i = 0; i < Math.ceil(csBits / 8); i++) hashBits += hash[i].toString(2).padStart(8, '0');
  return hashBits.slice(0, csBits) === bits.slice(entBits);
}

// Used by the tests to build phrases at run time (no phrase is stored in the repo).
export function entropyToMnemonic(entropy) {
  const ent = Buffer.from(entropy);
  if (![16, 20, 24, 28, 32].includes(ent.length)) throw new Error('entropy must be 16-32 bytes in steps of 4');
  const words = bip39Words();
  const hash = createHash('sha256').update(ent).digest();
  let bits = '';
  for (const byte of ent) bits += byte.toString(2).padStart(8, '0');
  const cs = (ent.length * 8) / 32;
  bits += hash[0].toString(2).padStart(8, '0').slice(0, cs);
  const out = [];
  for (let i = 0; i < bits.length; i += 11) out.push(words[parseInt(bits.slice(i, i + 11), 2)]);
  return out.join(' ');
}

// Find seed phrases in free text. Digits and punctuation between words are
// ignored ("1. word 2. word" still counts); any other word breaks a run.
// Only runs of 12 to 28 list words are tested (a phrase plus a couple of
// neighbouring words). Longer runs are word lists, such as a word game's
// dictionary, where some 12-word window would pass the 4-bit checksum by chance.
export function findBip39Phrases(text) {
  const index = wordIndex();
  const tokens = String(text || '').toLowerCase().match(/[a-z]+/g) || [];
  const found = [];
  let run = [];
  const flush = () => {
    if (run.length >= 12 && run.length <= 28) {
      let i = 0;
      while (i + 12 <= run.length) {
        let hit = 0;
        for (const len of VALID_LENGTHS) {
          if (i + len <= run.length && bip39ChecksumValid(run.slice(i, i + len))) { hit = len; break; }
        }
        if (hit) { found.push(hit); i += hit; } else i++;
      }
    }
    run = [];
  };
  for (const t of tokens) {
    if (index.has(t)) run.push(t); else flush();
  }
  flush();
  return found; // lengths of the phrases found
}

// ---- scanning text for secrets -------------------------------------------

// Built from parts so this source file never contains a complete PEM header.
const PEM_PRIVATE = new RegExp('-----BEGIN ((?:[A-Z0-9]+ )*)PRIV' + 'ATE KEY-----');

const ARRAY_64 = /\[\s*((?:\d{1,3}\s*,\s*){63}\d{1,3})\s*,?\s*\]/g;
const BASE58_RUN = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{85,90}(?![1-9A-HJ-NP-Za-km-z])/g;
const HEX_128 = /(?<![0-9a-fA-F])[0-9a-fA-F]{128}(?![0-9a-fA-F])/g;
const BASE64_64 = /(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{86}==(?![A-Za-z0-9+/=])/g;
// More developer encodings of the same 64 bytes (each still checked with the public-key test):
// 64 decimals separated by whitespace only, 64 hex bytes with 0x and/or separators, unpadded
// base64 and base64url, and Rust or Python byte strings (\xNN).
const ARRAY_WS = /(?<![\d,.])(?:\d{1,3}[ \t\r\n]+){63}\d{1,3}(?![\d,.])/g;
const HEX_SEP = /(?<![0-9a-fA-Fx])(?:(?:0x)?[0-9a-fA-F]{2}[\s,:;-]{0,3}){63}(?:0x)?[0-9a-fA-F]{2}(?![0-9a-fA-F])/g;
const BASE64_ANY = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{86}(?:==)?(?![A-Za-z0-9+/_=-])/g;
const BYTE_STRING = /(?:\\x[0-9a-fA-F]{2}){64}/g;

function verifiedArrays(text) {
  let n = 0;
  for (const m of text.matchAll(ARRAY_64)) {
    const nums = m[1].split(',').map((x) => Number(x.trim()));
    if (nums.length === 64 && nums.every((x) => Number.isInteger(x) && x >= 0 && x <= 255) && isVerifiedKeypair(Buffer.from(nums))) n++;
  }
  return n;
}

function verifiedEncoded(text) {
  let n = 0;
  for (const m of text.matchAll(BASE58_RUN)) {
    const b = base58Decode(m[0]);
    if (b && b.length === 64 && isVerifiedKeypair(b)) n++;
  }
  for (const m of text.matchAll(HEX_128)) {
    if (isVerifiedKeypair(Buffer.from(m[0], 'hex'))) n++;
  }
  for (const m of text.matchAll(BASE64_64)) {
    const b = Buffer.from(m[0], 'base64');
    if (b.length === 64 && isVerifiedKeypair(b)) n++;
  }
  for (const m of text.matchAll(ARRAY_WS)) {
    const nums = m[0].trim().split(/\s+/).map(Number);
    if (nums.length === 64 && nums.every((x) => x <= 255) && isVerifiedKeypair(Buffer.from(nums))) n++;
  }
  for (const m of text.matchAll(HEX_SEP)) {
    const hex = m[0].replace(/0x/g, '').replace(/[^0-9a-fA-F]/g, '');
    if (hex.length === 128 && isVerifiedKeypair(Buffer.from(hex, 'hex'))) n++;
  }
  for (const m of text.matchAll(BASE64_ANY)) {
    const b = Buffer.from(m[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (b.length === 64 && isVerifiedKeypair(b)) n++;
  }
  for (const m of text.matchAll(BYTE_STRING)) {
    const b = Buffer.from(m[0].replace(/\\x/g, ''), 'hex');
    if (b.length === 64 && isVerifiedKeypair(b)) n++;
  }
  return n;
}

// Returns a list of plain-English kinds found, e.g. ['a Solana private key'].
export function findSecrets(text, { bip39 = true, maxChars = 4 * 1024 * 1024 } = {}) {
  const s = String(text || '').slice(0, maxChars);
  const kinds = [];
  if (s.length < 40) return kinds;
  if (verifiedArrays(s) + verifiedEncoded(s) > 0) kinds.push('a Solana private key');
  if (PEM_PRIVATE.test(s)) kinds.push('a PEM private key');
  if (bip39 && findBip39Phrases(s).length > 0) kinds.push('a seed phrase');
  return kinds;
}

// True when a whole file's text is a keypair (any of the usual encodings).
export function textIsKeypairFile(text) {
  if (text === null || text === undefined) return false;
  const s = String(text).trim();
  if (!s) return false;
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr) && arr.length === 64 && arr.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)) {
        return isVerifiedKeypair(Buffer.from(arr));
      }
    } catch { /* fall through */ }
  }
  return findSecrets(s, { bip39: true }).length > 0;
}

// True only when the whole file is one key (a 64-number array, one encoded
// keypair, or one PEM block): such files must not be overwritten or deleted.
export function textIsWholeKeyFile(text) {
  if (text === null || text === undefined) return false;
  const s = String(text).trim();
  if (!s) return false;
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      return Array.isArray(arr) && arr.length === 64 && arr.every((x) => Number.isInteger(x) && x >= 0 && x <= 255) && isVerifiedKeypair(Buffer.from(arr));
    } catch { return false; }
  }
  if (/^-----BEGIN [A-Z0-9 ]*PRIV/.test(s) && /PRIVATE KEY-----$/.test(s)) return true;
  if (/\s/.test(s)) return false;
  const candidates = [base58Decode(s), /^[0-9a-fA-F]{128}$/.test(s) ? Buffer.from(s, 'hex') : null, /^[A-Za-z0-9+/]{86}==$/.test(s) ? Buffer.from(s, 'base64') : null];
  return candidates.some((b) => b && b.length === 64 && isVerifiedKeypair(b));
}

export { PEM_PRIVATE };
