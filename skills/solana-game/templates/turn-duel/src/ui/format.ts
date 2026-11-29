// Formatting for the screen: short addresses, clocks, SOL amounts and ages.

/** "7Gq3…k2Xa": the first four and last four characters of an address. */
export function shortAddress(address: string): string {
  return address.length <= 11 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** "1:42" for 102 seconds; never negative. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(s / 60);
  const rest = s % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** "2 minutes" / "45 seconds", for sentences. */
export function durationWords(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} second${s === 1 ? '' : 's'}`;
  const m = Math.round(s / 60);
  return `${m} minute${m === 1 ? '' : 's'}`;
}

const LAMPORTS_PER_SOL = 1_000_000_000n;

/**
 * Lamports as SOL with up to four decimals, rounded down so it never overstates a balance:
 * 12_345_678n gives "0.0123".
 */
export function formatSol(lamports: bigint): string {
  const negative = lamports < 0n;
  const abs = negative ? -lamports : lamports;
  const whole = abs / LAMPORTS_PER_SOL;
  const fraction = ((abs % LAMPORTS_PER_SOL) * 10_000n) / LAMPORTS_PER_SOL;
  let text = whole.toLocaleString('en-US');
  if (fraction > 0n) text += `.${String(fraction).padStart(4, '0').replace(/0+$/, '')}`;
  else if (abs > 0n && whole === 0n) text = '< 0.0001';
  return negative ? `-${text}` : text;
}

/** "just now", "3 min ago", "2 h ago", "4 days ago". */
export function ago(unixSeconds: number, nowSeconds: number): string {
  const s = Math.max(0, Math.round(nowSeconds - unixSeconds));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  const days = Math.round(s / 86_400);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** "A1" names a square: the column letter from the left, the row number from the top. */
export { squareName } from '../rules';
