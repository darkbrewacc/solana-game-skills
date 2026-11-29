// Folder helpers: synced-folder detection, empty-folder checks, game-root lookup and slugs.
// Every function that touches the disk takes its file-system calls as options, so tests can
// describe any machine (macOS with iCloud Desktop & Documents, Windows with OneDrive, Linux).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The marker folder at every game root (docs/architecture.md section 3). */
export const GAME_MARKER = '.solana-game';

const defaultExists = (p) => fs.existsSync(p);
const defaultRealpath = (p) => fs.realpathSync.native(p);

function pathApiFor(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function caseInsensitive(platform) {
  return platform === 'win32' || platform === 'darwin';
}

/** Expand a leading "~" to the home folder. */
export function expandHome(p, home = os.homedir()) {
  if (p === '~') return home;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(home, p.slice(2));
  return p;
}

/**
 * Realpath of the nearest folder that exists, with the rest of the path added back.
 * Works for targets that do not exist yet.
 */
export function resolveThroughExisting(target, { platform = process.platform, exists = defaultExists, realpath = defaultRealpath } = {}) {
  const api = pathApiFor(platform);
  let current = api.resolve(target);
  const rest = [];
  for (;;) {
    if (exists(current)) {
      let real = current;
      try {
        real = realpath(current);
      } catch {
        real = current;
      }
      return rest.length ? api.join(real, ...rest.reverse()) : real;
    }
    const parent = api.dirname(current);
    if (parent === current) return api.resolve(target);
    rest.push(api.basename(current));
    current = parent;
  }
}

function isUnder(child, parent, api, insensitive) {
  const c = insensitive ? child.toLowerCase() : child;
  const p = insensitive ? parent.toLowerCase() : parent;
  const rel = api.relative(p, c);
  return rel === '' || (!rel.startsWith('..') && !api.isAbsolute(rel));
}

function providerFromCloudStorage(name) {
  const lower = name.toLowerCase();
  if (lower.startsWith('dropbox')) return 'Dropbox';
  if (lower.startsWith('onedrive')) return 'OneDrive';
  if (lower.startsWith('googledrive')) return 'Google Drive';
  if (lower.startsWith('iclouddrive')) return 'iCloud Drive';
  if (lower.startsWith('box')) return 'Box';
  return `a cloud storage app (${name})`;
}

function checkOne(p, homes, opts) {
  const { platform, env, exists, api } = opts;
  const insensitive = caseInsensitive(platform);

  for (const home of homes) {
    if (platform === 'darwin') {
      const mobile = api.join(home, 'Library', 'Mobile Documents');
      const cloudDocs = api.join(mobile, 'com~apple~CloudDocs');
      // With iCloud "Desktop & Documents Folders" on, iCloud Drive holds links named
      // Desktop and Documents that point at ~/Desktop and ~/Documents.
      const desktopAndDocumentsOn = exists(api.join(cloudDocs, 'Desktop')) || exists(api.join(cloudDocs, 'Documents'));
      if (desktopAndDocumentsOn) {
        for (const folder of ['Desktop', 'Documents']) {
          const root = api.join(home, folder);
          if (isUnder(p, root, api, insensitive)) return { provider: 'iCloud Desktop & Documents', root };
        }
      }
      if (isUnder(p, mobile, api, insensitive)) return { provider: 'iCloud Drive', root: mobile };
      const cloudStorage = api.join(home, 'Library', 'CloudStorage');
      if (isUnder(p, cloudStorage, api, insensitive)) {
        const first = api.relative(cloudStorage, p).split(api.sep)[0];
        if (first) return { provider: providerFromCloudStorage(first), root: api.join(cloudStorage, first) };
      }
    }
  }

  if (platform === 'win32') {
    for (const key of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
      const root = env && env[key];
      if (root && isUnder(p, root, api, true)) return { provider: 'OneDrive', root };
    }
  }

  const parts = p.split(/[\\/]+/);
  for (let i = 0; i < parts.length; i += 1) {
    const lower = parts[i].toLowerCase();
    if (!lower) continue;
    const root = parts.slice(0, i + 1).join(api.sep) || api.sep;
    if (lower === 'dropbox' || /^dropbox \(.+\)$/.test(lower)) return { provider: 'Dropbox', root };
    if (/^onedrive($|[ -])/.test(lower)) return { provider: 'OneDrive', root };
    if (lower === 'google drive' || lower === 'googledrive' || /^googledrive-/.test(lower)) return { provider: 'Google Drive', root };
    if (lower === 'icloud drive' || lower === 'iclouddrive' || /^iclouddrive-/.test(lower)) return { provider: 'iCloud Drive', root };
  }
  if (platform === 'win32' && /^[a-z]:$/i.test(parts[0] || '') && (parts[1] || '').toLowerCase() === 'my drive') {
    return { provider: 'Google Drive', root: `${parts[0]}\\${parts[1]}` };
  }
  if (platform === 'darwin' && parts[1] === 'Volumes' && /^googledrive/i.test(parts[2] || '')) {
    return { provider: 'Google Drive', root: `/Volumes/${parts[2]}` };
  }
  return null;
}

/**
 * Is `target` inside a folder that a sync app manages (iCloud Desktop & Documents, iCloud Drive,
 * Dropbox, OneDrive, Google Drive, Box or another macOS cloud-storage provider)?
 * @returns {{provider: string, root: string} | null}
 */
export function findSyncedFolder(target, options = {}) {
  const platform = options.platform || process.platform;
  const api = pathApiFor(platform);
  const home = options.home || os.homedir();
  const env = options.env || process.env;
  const exists = options.exists || defaultExists;
  const realpath = options.realpath || defaultRealpath;
  const fsOpts = { platform, exists, realpath };

  const abs = api.resolve(target);
  const candidates = [...new Set([abs, resolveThroughExisting(abs, fsOpts)])];
  const homes = [...new Set([api.resolve(home), resolveThroughExisting(home, fsOpts)])];
  for (const p of candidates) {
    const hit = checkOne(p, homes, { platform, env, exists, api });
    if (hit) return hit;
  }
  return null;
}

/** One plain-English sentence explaining why a synced folder is refused. */
export function syncedFolderReason(hit) {
  return `${hit.root} is synced by ${hit.provider}. Sync apps can roll back or delete files while a game is being built (an iCloud re-sync once wiped a whole game checkout), so games live outside synced folders.`;
}

/**
 * Look at a folder before writing into it.
 * "dotOnly" means it is missing, empty, or holds only dotfiles (such as .git or .claude).
 */
export function folderState(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir);
  } catch (err) {
    if (err.code === 'ENOENT') return { exists: false, dotOnly: true, entries: [], visible: [] };
    if (err.code === 'ENOTDIR') return { exists: true, isFile: true, dotOnly: false, entries: [], visible: [] };
    throw err;
  }
  const visible = entries.filter((name) => !name.startsWith('.'));
  return { exists: true, dotOnly: visible.length === 0, entries, visible };
}

/**
 * Walk up from `start` to the nearest folder that holds `.solana-game/`.
 * @returns {string | null}
 */
export function findGameRoot(start, { exists = defaultExists, platform = process.platform } = {}) {
  const api = pathApiFor(platform);
  let current = api.resolve(start);
  for (;;) {
    if (exists(api.join(current, GAME_MARKER))) return current;
    const parent = api.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * A folder and on-chain friendly slug: lowercase ASCII letters, digits and hyphens, at most 32
 * characters (the GameConfig seed limit in SPEC.md section 2). Falls back to "my-game".
 */
export function slugify(name, max = 32) {
  const base = String(name || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const cut = base.slice(0, max).replace(/-+$/g, '');
  return cut || 'my-game';
}

/** "space-duel" + 2 -> "space-duel-2", kept within the slug limit. */
export function suffixSlug(slug, n, max = 32) {
  const tail = `-${n}`;
  return `${slug.slice(0, max - tail.length).replace(/-+$/g, '')}${tail}`;
}
