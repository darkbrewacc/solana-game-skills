import { describe, expect, it } from 'vitest';

import { ago, durationWords, formatClock, formatSol, shortAddress } from './format';

describe('formatting', () => {
  it('shortens addresses to four and four characters', () => {
    expect(shortAddress('9SoYmbzpSht2Rv4AM93kQD2KjvuYHL1wNHPKkUy2wNdt')).toBe('9SoY…wNdt');
    expect(shortAddress('short')).toBe('short');
  });

  it('shows clocks as m:ss and never below zero', () => {
    expect(formatClock(120)).toBe('2:00');
    expect(formatClock(61.2)).toBe('1:02');
    expect(formatClock(9)).toBe('0:09');
    expect(formatClock(-3)).toBe('0:00');
    expect(durationWords(30)).toBe('30 seconds');
    expect(durationWords(1)).toBe('1 second');
    expect(durationWords(120)).toBe('2 minutes');
  });

  it('shows SOL with up to four decimals, rounded down', () => {
    expect(formatSol(2_000_000_000n)).toBe('2');
    expect(formatSol(1_998_900_000n)).toBe('1.9989');
    expect(formatSol(12_345_678n)).toBe('0.0123');
    expect(formatSol(5_000n)).toBe('< 0.0001');
    expect(formatSol(0n)).toBe('0');
    expect(formatSol(12_000_000_000_000n)).toBe('12,000');
  });

  it('says how long ago in words', () => {
    expect(ago(1000, 1010)).toBe('just now');
    expect(ago(1000, 1000 + 180)).toBe('3 min ago');
    expect(ago(1000, 1000 + 7200)).toBe('2 h ago');
    expect(ago(1000, 1000 + 86_400 * 3)).toBe('3 days ago');
  });
});
