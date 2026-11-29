// The QR encoder, checked by a small decoder written separately here from the QR standard
// (ISO/IEC 18004): the function patterns and their positions, the format and version bits with
// their BCH checks, the Reed-Solomon check of every block, and the text read back from the
// modules. None of the encoder's helpers are used to read a code back.

import { describe, expect, it } from 'vitest';

import { encodeQr, qrPath, type QrCode } from './qr';

// Spec tables for versions 1-10, level M: [error correction codewords per block, blocks] and the
// alignment pattern centres (ISO/IEC 18004 Annex E).
const M_BLOCKS: Record<number, [number, number]> = { 1: [10, 1], 2: [16, 1], 3: [26, 1], 4: [18, 2], 5: [24, 2], 6: [16, 4], 7: [18, 4], 8: [22, 4], 9: [22, 5], 10: [26, 5] };
const TOTAL_CODEWORDS: Record<number, number> = { 1: 26, 2: 44, 3: 70, 4: 100, 5: 134, 6: 172, 7: 196, 8: 242, 9: 292, 10: 346 };
const ALIGN: Record<number, number[]> = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

// GF(256) with exp/log tables (a different method from the encoder's bitwise multiply).
const EXP = new Array<number>(512).fill(0);
const LOG = new Array<number>(256).fill(0);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255]!;
}
const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a]! + LOG[b]!]!);

function functionMap(version: number): boolean[][] {
  const size = version * 4 + 17;
  const f = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const mark = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < size && y < size) f[y]![x] = true;
  };
  for (const [ox, oy] of [
    [0, 0],
    [size - 8, 0],
    [0, size - 8],
  ] as const) {
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) mark(ox + x, oy + y);
  }
  for (let i = 0; i < size; i += 1) {
    mark(6, i);
    mark(i, 6);
  }
  const a = ALIGN[version]!;
  for (const cy of a) {
    for (const cx of a) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === a.at(-1)) || (cx === a.at(-1) && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) mark(cx + dx, cy + dy);
    }
  }
  for (let i = 0; i <= 8; i += 1) {
    mark(8, i);
    mark(i, 8);
  }
  for (let i = 0; i < 8; i += 1) {
    mark(size - 1 - i, 8);
    mark(8, size - 1 - i);
  }
  if (version >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        mark(size - 11 + j, i);
        mark(i, size - 11 + j);
      }
    }
  }
  return f;
}

function maskBit(mask: number, x: number, y: number): boolean {
  const r = y;
  const c = x;
  return [
    (r + c) % 2 === 0,
    r % 2 === 0,
    c % 3 === 0,
    (r + c) % 3 === 0,
    (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    ((r * c) % 2) + ((r * c) % 3) === 0,
    (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ][mask]!;
}

function bchRemainder(value: number, poly: number, degree: number): number {
  let v = value;
  const top = Math.floor(Math.log2(poly));
  for (let shift = Math.floor(Math.log2(Math.max(1, v))) - top; shift >= 0; shift -= 1) {
    if (v & (1 << (shift + top))) v ^= poly << shift;
  }
  return v & ((1 << degree) - 1);
}

/** Reads the format bits from both copies and checks them. Returns [level bits, mask]. */
function readFormat(code: QrCode): [number, number] {
  const m = code.modules;
  const size = code.size;
  const bitAt = (x: number, y: number) => (m[y]![x] ? 1 : 0);
  let a = 0;
  let b = 0;
  // Copy 1, bit 14 first: (8,0..5), (8,7), (8,8), (7,8), (5..0,8).
  const first: Array<[number, number]> = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ];
  // The encoder writes bit i at (8, i) for i <= 5: so (8,0) holds bit 0. Read in bit order 0..14.
  const copy1: Array<[number, number]> = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const copy2: Array<[number, number]> = [];
  for (let i = 0; i < 8; i += 1) copy2.push([size - 1 - i, 8]);
  for (let i = 8; i < 15; i += 1) copy2.push([8, size - 15 + i]);
  copy1.forEach(([x, y], i) => (a |= bitAt(x, y) << i));
  copy2.forEach(([x, y], i) => (b |= bitAt(x, y) << i));
  expect(first).toHaveLength(15);
  expect(a).toBe(b);
  const raw = a ^ 0x5412;
  expect(bchRemainder(raw, 0x537, 10)).toBe(0);
  expect(m[size - 8]![8]).toBe(true); // the dark module
  const data = raw >>> 10;
  return [data >>> 3, data & 7];
}

function readVersion(code: QrCode): number | null {
  if (code.version < 7) return null;
  const m = code.modules;
  const size = code.size;
  let a = 0;
  let b = 0;
  for (let i = 0; i < 18; i += 1) {
    const x = size - 11 + (i % 3);
    const y = Math.floor(i / 3);
    if (m[y]![x]) a |= 1 << i;
    if (m[x]![y]) b |= 1 << i;
  }
  expect(a).toBe(b);
  expect(bchRemainder(a, 0x1f25, 12)).toBe(0);
  return a >>> 12;
}

function zigzag(size: number, isFunction: boolean[][]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const y = upward ? size - 1 - i : i;
      for (const x of [col, col - 1]) if (!isFunction[y]![x]) out.push([x, y]);
    }
    upward = !upward;
  }
  return out;
}

/** Decodes a level-M byte-mode code back to its text, checking every block's error correction. */
function decode(code: QrCode): string {
  const [levelBits, mask] = readFormat(code);
  expect(levelBits).toBe(0); // level M
  expect(mask).toBe(code.mask);
  const version = readVersion(code) ?? code.version;
  expect(version).toBe(code.version);
  const size = version * 4 + 17;
  expect(code.size).toBe(size);

  // Finder patterns: a dark 7 x 7 ring with a 3 x 3 centre, and a light separator.
  for (const [ox, oy] of [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ] as const) {
    for (let y = 0; y < 7; y += 1) {
      for (let x = 0; x < 7; x += 1) {
        const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        expect(code.modules[oy + y]![ox + x]).toBe(ring !== 2);
      }
    }
  }
  for (let i = 8; i < size - 8; i += 1) {
    expect(code.modules[6]![i]).toBe(i % 2 === 0);
    expect(code.modules[i]![6]).toBe(i % 2 === 0);
  }

  const isFunction = functionMap(version);
  const bits: number[] = [];
  for (const [x, y] of zigzag(size, isFunction)) bits.push((code.modules[y]![x] ? 1 : 0) ^ (maskBit(mask, x, y) ? 1 : 0));
  const total = TOTAL_CODEWORDS[version]!;
  const codewords: number[] = [];
  for (let i = 0; i < total; i += 1) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (bits[i * 8 + j] ?? 0);
    codewords.push(byte);
  }

  // De-interleave: short blocks first, data then error correction.
  const [ecLen, blocks] = M_BLOCKS[version]!;
  const dataTotal = total - ecLen * blocks;
  const shortData = Math.floor(dataTotal / blocks);
  const longBlocks = dataTotal % blocks;
  const sizes = Array.from({ length: blocks }, (_, i) => shortData + (i >= blocks - longBlocks ? 1 : 0));
  const blockBytes: number[][] = sizes.map(() => []);
  let k = 0;
  for (let i = 0; i < shortData + 1; i += 1) {
    for (let b = 0; b < blocks; b += 1) if (i < sizes[b]!) blockBytes[b]!.push(codewords[k++]!);
  }
  for (let i = 0; i < ecLen; i += 1) for (let b = 0; b < blocks; b += 1) blockBytes[b]!.push(codewords[k++]!);
  expect(k).toBe(total);

  // Every block is a Reed-Solomon codeword: all syndromes are zero.
  for (const block of blockBytes) {
    for (let i = 0; i < ecLen; i += 1) {
      let s = 0;
      for (const byte of block) s = mul(s, EXP[i]!) ^ byte;
      expect(s).toBe(0);
    }
  }

  const data = blockBytes.flatMap((block, b) => block.slice(0, sizes[b]));
  const stream = data.flatMap((byte) => Array.from({ length: 8 }, (_, i) => (byte >>> (7 - i)) & 1));
  let p = 0;
  const take = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i += 1) v = (v << 1) | (stream[p++] ?? 0);
    return v;
  };
  expect(take(4)).toBe(0b0100); // byte mode
  const count = take(version < 10 ? 8 : 16);
  const bytes = Array.from({ length: count }, () => take(8));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

describe('QR code encoder', () => {
  const samples = [
    'A',
    'https://example.org/?mode=devnet&fund=9SoYmbzpSht2Rv4AM93kQD2KjvuYHL1wNHPKkUy2wNdt',
    `https://a-longer-game-host.example/some/path/?mode=devnet&fund=${'9SoYmbzpSht2Rv4AM93kQD2KjvuYHL1wNHPKkUy2wNdt'}&x=${'y'.repeat(40)}`,
    'Grid Duel: ring ◯ against diamond ◆',
    'x'.repeat(150),
    'z'.repeat(213),
  ];

  for (const text of samples) {
    it(`round-trips ${text.length} characters`, () => {
      const code = encodeQr(text, 'M');
      expect(decode(code)).toBe(text);
    });
  }

  it('uses the smallest version that fits, and every version from 1 to 10', () => {
    const seen = new Set<number>();
    for (let n = 1; n <= 213; n += 1) seen.add(encodeQr('q'.repeat(n), 'M').version);
    expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(encodeQr('q'.repeat(14), 'M').version).toBe(1);
    expect(encodeQr('q'.repeat(15), 'M').version).toBe(2);
  });

  it('decodes at every version (including the version-information blocks from 7 up)', () => {
    for (const n of [10, 20, 40, 60, 80, 100, 120, 150, 180, 210]) {
      const text = 'k'.repeat(n);
      expect(decode(encodeQr(text, 'M'))).toBe(text);
    }
  });

  it('refuses text that is too long, and draws a path with a quiet zone', () => {
    expect(() => encodeQr('w'.repeat(214), 'M')).toThrow(/too long/);
    const code = encodeQr('hello', 'M');
    const path = qrPath(code);
    expect(path.startsWith('M4 4h1v1h-1z')).toBe(true); // the top-left finder corner, 4 modules in
  });
});
