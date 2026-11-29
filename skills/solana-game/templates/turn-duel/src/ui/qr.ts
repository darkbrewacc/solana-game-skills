// A small QR code encoder, so the "fund a friend" link can be shown as a QR code drawn in code.
// No npm package and no remote QR service: a remote service would see the guest's address and
// break the content security policy (skills/game-client/references/onboarding.md).
//
// Byte mode, versions 1 to 10 (up to 213 bytes at level M), all eight masks scored, following
// ISO/IEC 18004. The structure (block interleaving, the Reed-Solomon helpers and the mask penalty
// rules) is adapted from the "QR Code generator library" by Project Nayuki, used under the MIT
// License:
//
//   Copyright (c) Project Nayuki. (MIT License)
//   https://www.nayuki.io/page/qr-code-generator-library
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software
//   and associated documentation files (the "Software"), to deal in the Software without
//   restriction, including without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
//   Software is furnished to do so, subject to the following conditions:
//   - The above copyright notice and this permission notice shall be included in all copies or
//     substantial portions of the Software.
//   - The Software is provided "as is", without warranty of any kind, express or implied,
//     including but not limited to the warranties of merchantability, fitness for a particular
//     purpose and noninfringement. In no event shall the authors or copyright holders be liable
//     for any claim, damages or other liability, whether in an action of contract, tort or
//     otherwise, arising from, out of or in connection with the Software or the use or other
//     dealings in the Software.

export type QrLevel = 'L' | 'M';

const FORMAT_BITS: Record<QrLevel, number> = { L: 1, M: 0 };
// Index = version (1-10). Error correction codewords per block, and number of blocks.
const ECC_PER_BLOCK: Record<QrLevel, readonly number[]> = {
  L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
};
const BLOCKS: Record<QrLevel, readonly number[]> = {
  L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
};
export const MAX_VERSION = 10;

export interface QrCode {
  readonly version: number;
  readonly size: number;
  readonly level: QrLevel;
  readonly mask: number;
  /** modules[y][x]: true is dark. */
  readonly modules: readonly (readonly boolean[])[];
}

function bit(value: number, i: number): boolean {
  return ((value >>> i) & 1) !== 0;
}

/** Modules left for data and error correction after the function patterns. */
export function rawDataModules(version: number): number {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    result -= (25 * align - 10) * align - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

export function dataCodewords(version: number, level: QrLevel): number {
  return Math.floor(rawDataModules(version) / 8) - (ECC_PER_BLOCK[level][version] ?? 0) * (BLOCKS[level][version] ?? 0);
}

/** Multiplication in GF(256) with the QR polynomial 0x11d. */
export function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < result.length; j += 1) {
      result[j] = gfMultiply(result[j] ?? 0, root);
      if (j + 1 < result.length) result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0);
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function rsRemainder(data: readonly number[], divisor: readonly number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ (result.shift() ?? 0);
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] = (result[i] ?? 0) ^ gfMultiply(coef, factor);
    });
  }
  return result;
}

/** Splits the data into blocks, adds error correction to each, and interleaves them. */
export function addEccAndInterleave(data: readonly number[], version: number, level: QrLevel): number[] {
  const numBlocks = BLOCKS[level][version] ?? 1;
  const eccLen = ECC_PER_BLOCK[level][version] ?? 0;
  const raw = Math.floor(rawDataModules(version) / 8);
  const numShort = numBlocks - (raw % numBlocks);
  const shortLen = Math.floor(raw / numBlocks);
  const divisor = rsDivisor(eccLen);
  const blocks: number[][] = [];
  for (let i = 0, k = 0; i < numBlocks; i += 1) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, divisor);
    if (i < numShort) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  const result: number[] = [];
  const width = blocks[0]?.length ?? 0;
  for (let i = 0; i < width; i += 1) {
    blocks.forEach((block, j) => {
      if (i !== shortLen - eccLen || j >= numShort) result.push(block[i] ?? 0);
    });
  }
  return result;
}

class Matrix {
  readonly size: number;
  readonly dark: boolean[][];
  readonly fixed: boolean[][];

  constructor(size: number) {
    this.size = size;
    this.dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }

  setFixed(x: number, y: number, isDark: boolean): void {
    const row = this.dark[y];
    const fixedRow = this.fixed[y];
    if (!row || !fixedRow) return;
    row[x] = isDark;
    fixedRow[x] = true;
  }

  get(x: number, y: number): boolean {
    return this.dark[y]?.[x] ?? false;
  }
}

function alignmentPositions(version: number, size: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const result = [6];
  for (let pos = size - 7; result.length < count; pos -= step) result.splice(1, 0, pos);
  return result;
}

function drawFormatBits(m: Matrix, level: QrLevel, mask: number): void {
  const data = (FORMAT_BITS[level] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const size = m.size;
  for (let i = 0; i <= 5; i += 1) m.setFixed(8, i, bit(bits, i));
  m.setFixed(8, 7, bit(bits, 6));
  m.setFixed(8, 8, bit(bits, 7));
  m.setFixed(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i += 1) m.setFixed(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i += 1) m.setFixed(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i += 1) m.setFixed(8, size - 15 + i, bit(bits, i));
  m.setFixed(8, size - 8, true);
}

function drawFunctionPatterns(m: Matrix, version: number, level: QrLevel): void {
  const size = m.size;
  for (let i = 0; i < size; i += 1) {
    m.setFixed(6, i, i % 2 === 0);
    m.setFixed(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < size && y >= 0 && y < size) m.setFixed(x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  const positions = alignmentPositions(version, size);
  const n = positions.length;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
      const ax = positions[i] ?? 0;
      const ay = positions[j] ?? 0;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) m.setFixed(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  drawFormatBits(m, level, 0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const color = bit(bits, i);
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      m.setFixed(a, b, color);
      m.setFixed(b, a, color);
    }
  }
}

/** The order data modules are filled in: two-column zigzag from the bottom right. */
export function dataModuleOrder(size: number, isFixed: (x: number, y: number) => boolean): Array<[number, number]> {
  const order: Array<[number, number]> = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFixed(x, y)) order.push([x, y]);
      }
    }
  }
  return order;
}

export function maskApplies(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function applyMask(m: Matrix, mask: number): void {
  for (let y = 0; y < m.size; y += 1) {
    const row = m.dark[y];
    const fixedRow = m.fixed[y];
    if (!row || !fixedRow) continue;
    for (let x = 0; x < m.size; x += 1) if (!fixedRow[x] && maskApplies(mask, x, y)) row[x] = !row[x];
  }
}

function penalty(m: Matrix): number {
  const size = m.size;
  let result = 0;
  const addHistory = (run: number, history: number[]) => {
    if (history[0] === 0) run += size;
    history.pop();
    history.unshift(run);
  };
  const countPatterns = (h: number[]) => {
    const n = h[1] ?? 0;
    const core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
    return (core && (h[0] ?? 0) >= n * 4 && (h[6] ?? 0) >= n ? 1 : 0) + (core && (h[6] ?? 0) >= n * 4 && (h[0] ?? 0) >= n ? 1 : 0);
  };
  const terminate = (color: boolean, run: number, history: number[]) => {
    if (color) {
      addHistory(run, history);
      run = 0;
    }
    run += size;
    addHistory(run, history);
    return countPatterns(history);
  };
  for (const vertical of [false, true]) {
    for (let a = 0; a < size; a += 1) {
      let runColor = false;
      let run = 0;
      const history = [0, 0, 0, 0, 0, 0, 0];
      for (let b = 0; b < size; b += 1) {
        const color = vertical ? m.get(a, b) : m.get(b, a);
        if (color === runColor) {
          run += 1;
          if (run === 5) result += 3;
          else if (run > 5) result += 1;
        } else {
          addHistory(run, history);
          if (!runColor) result += countPatterns(history) * 40;
          runColor = color;
          run = 1;
        }
      }
      result += terminate(runColor, run, history) * 40;
    }
  }
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = m.get(x, y);
      if (c === m.get(x + 1, y) && c === m.get(x, y + 1) && c === m.get(x + 1, y + 1)) result += 3;
    }
  }
  let dark = 0;
  for (const row of m.dark) for (const cell of row) if (cell) dark += 1;
  const total = size * size;
  const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  return result + k * 10;
}

/** Encodes `text` (UTF-8) as a QR code at `level`, in the smallest version that fits. */
export function encodeQr(text: string, level: QrLevel = 'M'): QrCode {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  for (; version <= MAX_VERSION; version += 1) {
    const countBits = version < 10 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 <= dataCodewords(version, level) * 8) break;
  }
  if (version > MAX_VERSION) throw new Error(`That text is too long for a QR code here (${bytes.length} bytes).`);

  const capacity = dataCodewords(version, level) * 8;
  const bits: number[] = [];
  const put = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  put(0x4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (bits[i + j] ?? 0);
    data.push(byte);
  }

  const codewords = addEccAndInterleave(data, version, level);
  const size = version * 4 + 17;
  const m = new Matrix(size);
  drawFunctionPatterns(m, version, level);
  const order = dataModuleOrder(size, (x, y) => m.fixed[y]?.[x] ?? false);
  order.forEach(([x, y], i) => {
    const row = m.dark[y];
    if (row && i < codewords.length * 8) row[x] = bit(codewords[i >>> 3] ?? 0, 7 - (i & 7));
  });

  let best = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    applyMask(m, mask);
    drawFormatBits(m, level, mask);
    const score = penalty(m);
    if (score < bestScore) {
      best = mask;
      bestScore = score;
    }
    applyMask(m, mask);
  }
  applyMask(m, best);
  drawFormatBits(m, level, best);
  return { version, size, level, mask: best, modules: m.dark.map((row) => row.slice()) };
}

/** An SVG path ("M x y h1 v1 h-1 z" per dark module) inside a quiet zone of `border` modules. */
export function qrPath(code: QrCode, border = 4): string {
  const parts: string[] = [];
  code.modules.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x + border} ${y + border}h1v1h-1z`);
    });
  });
  return parts.join('');
}
