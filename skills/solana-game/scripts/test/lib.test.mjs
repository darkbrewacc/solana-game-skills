import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { findGameRoot, findSyncedFolder, folderState, resolveThroughExisting, slugify, suffixSlug } from '../lib/folders.mjs';
import { GUARD_PATHS, guardsHash, kernelHash, listWatchedFiles, watchedHash, WATCHED_PATHS } from '../lib/hash.mjs';
import { compareToolsTags, compareVersions, extractVersion, githubRepo, loadStack, parseVersion, versionAtLeast } from '../lib/stack.mjs';

const tmpRoots = [];
function tmp(prefix = 'sgs-lib-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}
after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

describe('lib/stack', () => {
  it('parses and compares versions with semver rules', () => {
    assert.deepEqual(parseVersion('v1.2.2'), { major: 1, minor: 2, patch: 2, pre: [], raw: '1.2.2' });
    assert.equal(parseVersion('2.0.0-rc.4').raw, '2.0.0-rc.4');
    assert.equal(parseVersion('1.2'), null);
    assert.equal(compareVersions('4.2.2', '4.1.2'), 1);
    assert.equal(compareVersions('2.0.0-rc.4', '2.0.0'), -1);
    assert.equal(compareVersions('2.0.0-rc.4', '2.0.0-rc.10'), -1);
    assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
    assert.equal(compareVersions('1.2.2', '1.2.2'), 0);
    assert.ok(versionAtLeast('22.20.0', '22.20.0'));
    assert.ok(!versionAtLeast('22.19.1', '22.20.0'));
    assert.throws(() => compareVersions('one', '1.0.0'));
  });

  it('finds a version inside tool output', () => {
    assert.equal(extractVersion('solana-cargo-build-sbf 2.1.0'), '2.1.0');
    assert.equal(extractVersion('anchor-cli 2.0.0-rc.4'), '2.0.0-rc.4');
    assert.equal(extractVersion('no version here'), null);
  });

  it('compares platform-tools tags', () => {
    assert.equal(compareToolsTags('v1.43', 'v1.57'), -1);
    assert.equal(compareToolsTags('v1.57', 'v1.57'), 0);
    assert.equal(compareToolsTags('v2.0', 'v1.57'), 1);
  });

  it('reads owner/repo from GitHub URLs', () => {
    assert.equal(githubRepo('https://github.com/otter-sec/anchor'), 'otter-sec/anchor');
    assert.equal(githubRepo('https://github.com/solana-foundation/surfpool/'), 'solana-foundation/surfpool');
    assert.equal(githubRepo('https://example.com/x/y'), null);
  });

  it('loads the real stack file and explains a broken one', () => {
    const stack = loadStack();
    assert.equal(typeof stack.id, 'string');
    assert.ok(stack.toolchain && stack.npm && stack.crates);
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ nope');
    assert.throws(() => loadStack(path.join(dir, 'broken.json')), /not valid JSON/);
    assert.throws(() => loadStack(path.join(dir, 'missing.json')), /Could not read/);
  });
});

describe('lib/hash: the watched-hash algorithm (architecture.md 7a)', () => {
  it('matches a hand-computed value and skips node_modules, target and dotfiles', () => {
    const root = tmp();
    write(root, 'programs/turn_duel/src/lib.rs', 'rs');
    write(root, 'src/kernel/a.ts', 'a');
    write(root, 'src/kernel/sub/b.ts', 'b');
    write(root, 'src/kernel/.hidden', 'x');
    write(root, 'src/kernel/node_modules/dep.js', 'x');
    write(root, 'src/kernel/target/out.bin', 'x');
    write(root, 'src/kernel/.cache/c.ts', 'x');
    write(root, 'src/other/ignored.ts', 'x');
    const expectedText = `programs/turn_duel/src/lib.rs\0${sha('rs')}\nsrc/kernel/a.ts\0${sha('a')}\nsrc/kernel/sub/b.ts\0${sha('b')}\n`;
    assert.deepEqual(listWatchedFiles(root, WATCHED_PATHS), ['programs/turn_duel/src/lib.rs', 'src/kernel/a.ts', 'src/kernel/sub/b.ts']);
    assert.equal(watchedHash(root), sha(expectedText));
    assert.match(watchedHash(root), /^[0-9a-f]{64}$/);
  });

  it('hashes nothing to the sha256 of an empty string when folders are missing', () => {
    assert.equal(watchedHash(tmp()), sha(''));
  });

  it('uses plain string order, not locale order', () => {
    const root = tmp();
    write(root, 'src/kernel/B.ts', '1');
    write(root, 'src/kernel/a.ts', '2');
    assert.deepEqual(listWatchedFiles(root, ['src/kernel/']), ['src/kernel/B.ts', 'src/kernel/a.ts']);
  });

  it('includes explicitly listed dotfile paths in guardsHash', () => {
    const root = tmp();
    write(root, 'scripts/guard/run.sh', '#!/bin/sh\n');
    write(root, 'scripts/guard/key-guard.mjs', 'export {}\n');
    write(root, '.claude/settings.json', '{}\n');
    write(root, '.githooks/pre-commit', '#!/bin/sh\n');
    assert.deepEqual(listWatchedFiles(root, GUARD_PATHS), ['.claude/settings.json', '.githooks/pre-commit', 'scripts/guard/key-guard.mjs', 'scripts/guard/run.sh']);
    const before = guardsHash(root);
    write(root, '.claude/settings.json', '{"changed":true}\n');
    assert.notEqual(guardsHash(root), before);
  });

  it('kernelHash covers src/kernel only', () => {
    const root = tmp();
    write(root, 'src/kernel/rpc.ts', 'k');
    const k1 = kernelHash(root);
    write(root, 'src/generated/client.ts', 'g');
    assert.equal(kernelHash(root), k1);
    write(root, 'src/kernel/rpc.ts', 'k2');
    assert.notEqual(kernelHash(root), k1);
  });

  it('skips symbolic links', { skip: process.platform === 'win32' }, () => {
    const root = tmp();
    write(root, 'src/kernel/real.ts', 'r');
    fs.symlinkSync(path.join(root, 'src/kernel/real.ts'), path.join(root, 'src/kernel/link.ts'));
    assert.deepEqual(listWatchedFiles(root, ['src/kernel/']), ['src/kernel/real.ts']);
  });
});

describe('lib/folders', () => {
  it('makes short, safe slugs', () => {
    assert.equal(slugify('Space Duel'), 'space-duel');
    assert.equal(slugify('  Crème Brûlée: Battle!! '), 'creme-brulee-battle');
    assert.equal(slugify('幻想'), 'my-game');
    assert.equal(slugify(''), 'my-game');
    const long = slugify('A very long game name that keeps going and going');
    assert.ok(long.length <= 32 && !long.endsWith('-'), long);
    assert.equal(suffixSlug('space-duel', 2), 'space-duel-2');
    assert.ok(suffixSlug('a'.repeat(32), 12).length <= 32);
  });

  it('treats a folder with only dotfiles as empty', () => {
    const dir = tmp();
    assert.equal(folderState(path.join(dir, 'nope')).exists, false);
    assert.equal(folderState(dir).dotOnly, true);
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, '.DS_Store'), '');
    assert.equal(folderState(dir).dotOnly, true);
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'hi');
    assert.equal(folderState(dir).dotOnly, false);
    assert.equal(folderState(path.join(dir, 'notes.txt')).isFile, true);
  });

  it('finds the game root by walking up to .solana-game', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'game', '.solana-game'), { recursive: true });
    fs.mkdirSync(path.join(root, 'game', 'src', 'kernel'), { recursive: true });
    assert.equal(findGameRoot(path.join(root, 'game', 'src', 'kernel')), path.join(root, 'game'));
    assert.equal(findGameRoot(root), null);
  });

  describe('findSyncedFolder', () => {
    const mac = (exists = []) => ({ platform: 'darwin', home: '/Users/p', env: {}, exists: (p) => exists.includes(p), realpath: (p) => p });

    it('knows iCloud Desktop & Documents only when it is turned on', () => {
      const on = mac(['/Users/p/Library/Mobile Documents/com~apple~CloudDocs/Desktop']);
      assert.deepEqual(findSyncedFolder('/Users/p/Documents/game', on), { provider: 'iCloud Desktop & Documents', root: '/Users/p/Documents' });
      assert.equal(findSyncedFolder('/Users/p/desktop/game', on).provider, 'iCloud Desktop & Documents');
      assert.equal(findSyncedFolder('/Users/p/Documents/game', mac()), null);
      assert.equal(findSyncedFolder('/Users/p/Games/game', on), null);
    });

    it('knows iCloud Drive and macOS cloud-storage providers', () => {
      assert.equal(findSyncedFolder('/Users/p/Library/Mobile Documents/com~apple~CloudDocs/game', mac()).provider, 'iCloud Drive');
      const cases = {
        'Dropbox/game': 'Dropbox',
        'OneDrive-Personal/game': 'OneDrive',
        'GoogleDrive-someone/My Drive/game': 'Google Drive',
        'Box-Box/game': 'Box',
        'pCloud/game': 'a cloud storage app (pCloud)',
      };
      for (const [rel, provider] of Object.entries(cases)) {
        assert.equal(findSyncedFolder(`/Users/p/Library/CloudStorage/${rel}`, mac()).provider, provider, rel);
      }
    });

    it('knows classic Dropbox, OneDrive and Google Drive folders on any system', () => {
      const linux = { platform: 'linux', home: '/home/p', env: {}, exists: () => false, realpath: (p) => p };
      assert.deepEqual(findSyncedFolder('/home/p/Dropbox/game', linux), { provider: 'Dropbox', root: '/home/p/Dropbox' });
      assert.equal(findSyncedFolder('/home/p/Dropbox (Studio)/game', linux).provider, 'Dropbox');
      assert.equal(findSyncedFolder('/home/p/Google Drive/game', linux).provider, 'Google Drive');
      assert.equal(findSyncedFolder('/home/p/OneDrive - Studio/game', linux).provider, 'OneDrive');
      assert.equal(findSyncedFolder('/home/p/projects/dropboxish/game', linux), null);
      assert.equal(findSyncedFolder('/home/p/Games/game', linux), null);
    });

    it('knows Windows OneDrive (from its environment variable) and Google Drive drives', () => {
      const win = { platform: 'win32', home: 'C:\\Users\\p', env: { OneDrive: 'C:\\Users\\p\\OneDrive - Studio' }, exists: () => false, realpath: (p) => p };
      assert.equal(findSyncedFolder('C:\\Users\\p\\OneDrive - Studio\\Desktop\\game', win).provider, 'OneDrive');
      assert.equal(findSyncedFolder('c:\\users\\p\\onedrive - studio\\game', win).provider, 'OneDrive');
      assert.equal(findSyncedFolder('G:\\My Drive\\game', win).provider, 'Google Drive');
      assert.equal(findSyncedFolder('C:\\Users\\p\\Games\\game', win), null);
    });

    it('sees through a symbolic link into a synced folder', { skip: process.platform === 'win32' }, () => {
      const root = tmp();
      fs.mkdirSync(path.join(root, 'Dropbox', 'real'), { recursive: true });
      fs.symlinkSync(path.join(root, 'Dropbox', 'real'), path.join(root, 'shortcut'));
      const opts = { platform: process.platform, home: root, env: {} };
      assert.equal(findSyncedFolder(path.join(root, 'shortcut', 'new-game'), opts).provider, 'Dropbox');
      assert.equal(resolveThroughExisting(path.join(root, 'shortcut', 'a', 'b')), path.join(fs.realpathSync(root), 'Dropbox', 'real', 'a', 'b'));
    });
  });
});
