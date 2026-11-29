// A small window onto the machine: find programs, run them, read files, check free space.
// doctor.mjs takes this object as an argument, so tests can swap in fake command output.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Find a program on PATH without running a shell. Returns its full path or null.
 * @param {string} cmd
 */
export function which(cmd, { env = process.env, platform = process.platform } = {}) {
  if (cmd.includes('/') || cmd.includes('\\')) return fs.existsSync(cmd) ? cmd : null;
  const searchPath = env.PATH || env.Path || '';
  const exts = platform === 'win32' ? ['', ...(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')] : [''];
  for (const dir of searchPath.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, cmd + ext);
      try {
        const st = fs.statSync(candidate);
        if (st.isFile() && (platform === 'win32' || (st.mode & 0o111) !== 0)) return candidate;
      } catch {
        // not here
      }
    }
  }
  return null;
}

/**
 * Run a program and capture its output. Never throws.
 * The default working folder is the system temp folder, so version checks never pick up a
 * game's rust-toolchain.toml or Anchor.toml (either can trigger a download).
 * @returns {{ok: boolean, code: number|null, stdout: string, stderr: string, error?: string}}
 */
export function runCommand(cmd, args = [], { cwd = os.tmpdir(), env = process.env, timeout = 20000 } = {}) {
  const result = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) {
    return { ok: false, code: null, stdout: result.stdout || '', stderr: result.stderr || '', error: result.error.code || result.error.message };
  }
  return { ok: result.status === 0, code: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
}

/** Free bytes for the disk that holds `p` (or the nearest existing parent), or null. */
export function freeBytes(p) {
  let current = path.resolve(p);
  for (;;) {
    try {
      const st = fs.statfsSync(current);
      return Number(st.bavail) * Number(st.bsize);
    } catch (err) {
      if (err.code !== 'ENOENT') return null;
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

/** The real machine, as doctor.mjs sees it. */
export function realSystem() {
  const env = { ...process.env };
  // Version checks never auto-install toolchains and always run the Anchor CLI with NO_DNA=1.
  const toolEnv = { ...env, RUSTUP_AUTO_INSTALL: '0', NO_DNA: '1' };
  return {
    platform: process.platform,
    arch: process.arch,
    env,
    home: os.homedir(),
    cwd: process.cwd(),
    nodeVersion: process.versions.node,
    execPath: process.execPath,
    which: (cmd) => which(cmd, { env }),
    run: (cmd, args) => runCommand(cmd, args, { env: toolEnv }),
    exists: (p) => fs.existsSync(p),
    realpath: (p) => fs.realpathSync.native(p),
    readFile: (p) => {
      try {
        return fs.readFileSync(p, 'utf8');
      } catch {
        return null;
      }
    },
    writeFile: (p, text) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
    },
    freeBytes: (p) => freeBytes(p),
  };
}
