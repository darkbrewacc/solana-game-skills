// game.config.json: good values pass through, bad ones fall back to defaults with one plain
// sentence each, and the two pieces always differ in shape and name.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DEFAULT_GAME_CONFIG, PIECE_SHAPES, readGameConfig, slugFromName } from './game-config';

describe('game.config.json', () => {
  it('the game file is valid (each game renames it, so only its shape is checked)', () => {
    const raw = JSON.parse(readFileSync(fileURLToPath(new URL('../../game.config.json', import.meta.url)), 'utf8')) as unknown;
    const { config, problems } = readGameConfig(raw);
    expect(problems).toEqual([]);
    expect(config.slug).toBe(slugFromName(config.slug));
    expect(config.pieces.x.shape).not.toBe(config.pieces.o.shape);
  });

  it('the defaults are a complete, valid config', () => {
    const { config, problems } = readGameConfig(DEFAULT_GAME_CONFIG);
    expect(problems).toEqual([]);
    expect(config).toEqual(DEFAULT_GAME_CONFIG);
  });

  it('keeps good values', () => {
    const { config, problems } = readGameConfig({
      name: 'Space Duel',
      slug: 'space-duel',
      board: { width: 7, height: 5, winLength: 3 },
      turnSeconds: 30,
      pieces: { x: { name: 'comet', shape: 'cross', color: '#FFAA00' }, o: { name: 'moon', shape: 'ring', color: '#00ccff' } },
    });
    expect(problems).toEqual([]);
    expect(config.board).toEqual({ width: 7, height: 5, winLength: 3 });
    expect(config.turnSeconds).toBe(30);
    expect(config.pieces.x).toEqual({ name: 'comet', shape: 'cross', color: '#ffaa00' });
  });

  it('replaces each bad value with its default and says why', () => {
    const { config, problems } = readGameConfig({
      name: '',
      board: { width: 9, height: 6, winLength: 4 },
      turnSeconds: 5,
      pieces: { x: { color: 'yellow' }, o: { shape: 'hexagon' } },
    });
    expect(config.name).toBe(DEFAULT_GAME_CONFIG.name);
    expect(config.board).toEqual(DEFAULT_GAME_CONFIG.board);
    expect(config.turnSeconds).toBe(DEFAULT_GAME_CONFIG.turnSeconds);
    expect(config.pieces.x.color).toBe(DEFAULT_GAME_CONFIG.pieces.x.color);
    expect(config.pieces.o.shape).toBe(DEFAULT_GAME_CONFIG.pieces.o.shape);
    expect(problems).toHaveLength(5);
    for (const p of problems) expect(p).toMatch(/\.$/);
  });

  it('never lets the two pieces share a shape or a name', () => {
    const { config, problems } = readGameConfig({ pieces: { x: { name: 'star', shape: 'diamond' }, o: { name: 'Star', shape: 'diamond' } } });
    expect(config.pieces.x.shape).not.toBe(config.pieces.o.shape);
    expect(config.pieces.x.name.toLowerCase()).not.toBe(config.pieces.o.name.toLowerCase());
    expect(problems).toHaveLength(2);
  });

  it('makes a slug from the name when there is none', () => {
    expect(slugFromName('Space Duel!')).toBe('space-duel');
    expect(slugFromName('***')).toBe(DEFAULT_GAME_CONFIG.slug);
    expect(slugFromName('a'.repeat(50))).toHaveLength(32);
    expect(readGameConfig({ name: 'Cats and Dogs' }).config.slug).toBe('cats-and-dogs');
  });

  it('survives a file that is not an object', () => {
    expect(readGameConfig(null).config).toEqual(DEFAULT_GAME_CONFIG);
    expect(readGameConfig([1, 2]).problems).toHaveLength(1);
    expect(PIECE_SHAPES).toContain('ring');
  });
});
