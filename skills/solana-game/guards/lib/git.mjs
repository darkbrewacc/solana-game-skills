// Read-only git calls for commit-guard and done-guard. Local only: status,
// diff, ls-files, ls-tree, show, rev-parse. Options turn off anything that
// could run another program (fsmonitor, hooks, external diff, pagers).
import { spawnSync } from 'node:child_process';

const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.hooksPath=/dev/null', '-c', 'diff.external=', '-c', 'core.pager=cat', '-c', 'color.ui=false', '-c', 'protocol.allow=never'];

export function git(cwd, args, { maxBuffer = 32 * 1024 * 1024, timeout = 5000 } = {}) {
  try {
    const r = spawnSync('git', [...SAFE, ...args], {
      cwd,
      encoding: 'buffer',
      timeout,
      maxBuffer,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', PAGER: 'cat', LC_ALL: 'C' },
    });
    if (r.error || r.status !== 0) return null;
    return r.stdout;
  } catch {
    return null;
  }
}

export function gitLines0(cwd, args) {
  const out = git(cwd, args);
  if (!out) return out === null ? null : [];
  return out.toString('utf8').split('\0').filter(Boolean);
}

export function gitTop(cwd) {
  const out = git(cwd, ['rev-parse', '--show-toplevel']);
  return out ? out.toString('utf8').trim() : null;
}

// Paths from `git status --porcelain=v1 -z`; skips deletions.
export function statusPaths(top, pathspecs = [], { ignored = false, trackedOnly = false } = {}) {
  const args = ['status', '--porcelain=v1', '-z', trackedOnly ? '--untracked-files=no' : '--untracked-files=all'];
  if (ignored) args.push('--ignored=matching');
  args.push('--', ...pathspecs);
  const entries = gitLines0(top, args);
  if (!entries) return [];
  const out = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const xy = e.slice(0, 2);
    const p = e.slice(3);
    if (xy[0] === 'R' || xy[0] === 'C') i++; // next entry is the old name
    if (xy === ' D' || xy === 'D ' || xy === 'DD') continue;
    if (xy === '!!' && !ignored) continue;
    out.push(p);
  }
  return out;
}

export function showBlob(top, spec, maxBuffer = 1024 * 1024) {
  const out = git(top, ['show', '--no-textconv', spec], { maxBuffer });
  return out ? out : null;
}
