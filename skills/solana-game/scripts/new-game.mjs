#!/usr/bin/env node
// new-game.mjs: makes a new game folder from a starter template (docs/architecture.md section 4).
//
//   node new-game.mjs --name "Space Duel" [--idea "..."] [--dir <path>] [--template turn-duel]
//                     [--no-install] [--json]
//
// Where the game goes: --dir if given; otherwise this folder when it is empty (dotfiles are
// fine, a .git folder is not); otherwise ~/Games/<slug>. It never writes into a folder that
// already has files or is already a git repository, and it refuses folders synced by iCloud
// Desktop & Documents, Dropbox, OneDrive or Google Drive.
//
// It copies the template, adds the project guards and the error explainer, writes
// .solana-game/{state,lock,stack}.json, runs git init with the first checkpoint commit
// ("new game from the starter"), then npm ci. The only network use is npm ci. Files that were
// already in the folder (dotfiles) are never committed.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { expandHome, findGameRoot, findSyncedFolder, folderState, slugify, suffixSlug, syncedFolderReason } from './lib/folders.mjs';
import { guardsHash, kernelHash, watchedHash } from './lib/hash.mjs';
import { loadStack, SKILL_ROOT } from './lib/stack.mjs';

export const PLACEHOLDER_NAME = 'Game Maker';
export const PLACEHOLDER_EMAIL = 'game@example.invalid';
export const IDEA_SLOT = 'One-line idea to confirm';
export const FIRST_CHECKPOINT = 'new game from the starter';
const MAX_NAME = 60;
const MAX_IDEA = 280;

/** Lines every game's .gitignore must have so keys and secrets never reach git. */
export const SECRET_IGNORES = Object.freeze(['node_modules/', '.keys/', '.env', '.env.*', '!.env.example', '.envrc', '.npmrc', '.claude/settings.local.json']);

/** Files every game root must have (docs/architecture.md section 4). */
export const REQUIRED_FILES = Object.freeze(['GAME.md', 'AUTHORITY.md', 'ASSETS.md', 'AGENTS.md', 'CLAUDE.md', 'game.config.json', '.githooks/pre-commit']);

/** Agent skill folders an `npx skills add` may have put in the folder: kept out of the game's git. */
const AGENT_FOLDERS = Object.freeze(['.agents/', '.claude/skills/', '.claude/commands/', '.claude/agents/', '.cursor/', '.codex/']);

/** A refusal or a mistake the person can fix. Printed without a stack trace. */
export class UserError extends Error {}

const SKIP_NAMES = new Set(['node_modules', 'target', '.keys', 'dist', '.git', '.solana-game', 'test-ledger', '.anchor', '.surfpool', '.DS_Store', '.taste-skill', '.vscode', '.idea', '.cache', '.vite', '.turbo']);

/** Template entries that never go into a game: build output, keys, local chain state, secrets. */
export function skipEntry(name) {
  if (SKIP_NAMES.has(name)) return true;
  if (name.endsWith('.tsbuildinfo')) return true;
  if ((name === '.env' || name.startsWith('.env.')) && name !== '.env.example') return true;
  return false;
}

function cleanText(value) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function display(p, home) {
  if (home && (p === home || p.startsWith(home + path.sep))) return `~${p.slice(home.length)}`;
  return p;
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Every file under `root` that a game gets, as relative paths (symbolic links are listed apart). */
export function planFiles(root, { skipTopLevel = [] } = {}) {
  const files = [];
  const links = [];
  const walk = (relDir) => {
    for (const entry of fs.readdirSync(path.join(root, relDir), { withFileTypes: true })) {
      if (skipEntry(entry.name)) continue;
      if (!relDir && skipTopLevel.includes(entry.name)) continue;
      const rel = relDir ? path.join(relDir, entry.name) : entry.name;
      if (entry.isDirectory()) walk(rel);
      else if (entry.isFile()) files.push(rel);
      else if (entry.isSymbolicLink()) links.push(rel);
    }
  };
  walk('');
  return { files: files.sort(), links: links.sort() };
}

function copyFile(src, dest, { replace = false } = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (replace && fs.existsSync(dest)) fs.unlinkSync(dest);
  fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
  try {
    fs.chmodSync(dest, fs.statSync(src).mode & 0o777);
  } catch {
    // modes are best effort (Windows)
  }
}

function makeExecutable(file) {
  try {
    const mode = fs.statSync(file).mode & 0o777;
    fs.chmodSync(file, mode | 0o755);
  } catch {
    // missing file or no chmod (Windows)
  }
}

function fill(text, values) {
  return text.split('{{name}}').join(values.name).split('{{idea}}').join(values.idea).split('{{slug}}').join(values.slug);
}

function deepFill(value, values) {
  if (typeof value === 'string') return fill(value, values);
  if (Array.isArray(value)) return value.map((v) => deepFill(v, values));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepFill(v, values)]));
  return value;
}

/** Add any missing secret-safety lines to a .gitignore text. Returns the new text and what was added. */
export function ensureSecretIgnores(text) {
  const have = new Set(text.split(/\r?\n/).map((l) => l.trim()));
  const missing = SECRET_IGNORES.filter((line) => !have.has(line));
  if (!missing.length) return { text, added: [] };
  const base = text.length && !text.endsWith('\n') ? `${text}\n` : text;
  const block = `${base.length ? '\n' : ''}# Added by new-game: keep keys and secrets out of git\n${missing.join('\n')}\n`;
  return { text: base + block, added: missing };
}

function listTemplates(skillRoot) {
  const dir = path.join(skillRoot, 'templates');
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'package.json')))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Pick the folder for the game.
 * @returns {{target: string, slug: string, reason: 'dir'|'cwd'|'games', notes: string[]}}
 */
export function chooseTarget({ dir, cwd, home, slug, platform = process.platform, env = process.env, skillRoot = SKILL_ROOT }) {
  const syncOpts = { platform, home, env };
  const notes = [];
  const refuseIfSpecial = (target) => {
    if (isInside(target, skillRoot)) throw new UserError(`${target} is inside the solana-game package itself. Pick a folder outside it.`);
    const game = findGameRoot(target);
    if (game) throw new UserError(`${target} is inside another game (${display(game, home)}). Pick a folder outside it.`);
  };
  if (dir) {
    const target = path.resolve(cwd, expandHome(dir, home));
    const hit = findSyncedFolder(target, syncOpts);
    if (hit) throw new UserError(`I won't make a game there. ${syncedFolderReason(hit)} Try --dir ~/Games/${slug}.`);
    const state = folderState(target);
    if (state.isFile) throw new UserError(`${target} is a file, not a folder.`);
    if (!state.dotOnly) throw new UserError(`${target} already has files in it, and I never write over a folder that has files. Pick an empty or new folder.`);
    if (state.entries.includes('.git')) throw new UserError(`${target} is already a git repository, and a game needs its own fresh one (new-game sets its own git hooks and first commit). Pick an empty or new folder.`);
    refuseIfSpecial(target);
    return { target, slug, reason: 'dir', notes };
  }
  const here = folderState(cwd);
  if (here.exists && here.dotOnly && !here.entries.includes('.git') && !isInside(cwd, skillRoot) && !findGameRoot(cwd)) {
    const hit = findSyncedFolder(cwd, syncOpts);
    if (!hit) return { target: path.resolve(cwd), slug, reason: 'cwd', notes };
    notes.push(`This folder is empty, but ${syncedFolderReason(hit)} So the game goes in ~/Games instead.`);
  }
  const gamesDir = path.join(home, 'Games');
  const gamesHit = findSyncedFolder(gamesDir, syncOpts);
  if (gamesHit) throw new UserError(`I won't make a game in ~/Games. ${syncedFolderReason(gamesHit)} Pass --dir with a folder outside it.`);
  for (let n = 1; n < 100; n += 1) {
    const candidate = n === 1 ? slug : suffixSlug(slug, n);
    const target = path.join(gamesDir, candidate);
    const state = folderState(target);
    if (state.isFile) continue;
    if (state.dotOnly && !state.entries.includes('.git')) {
      if (candidate !== slug) notes.push(`~/Games/${slug} already has files, so this game is ~/Games/${candidate}.`);
      return { target, slug: candidate, reason: 'games', notes };
    }
  }
  throw new UserError(`~/Games already has 99 games named like "${slug}". Pick another name, or pass --dir.`);
}

/** Files already in a (dotfiles-only) target folder, as relative paths. */
function existingFiles(target) {
  const files = [];
  const walk = (relDir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(target, relDir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (files.length >= 2000) return;
      const rel = relDir ? path.join(relDir, e.name) : e.name;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && depth < 12) walk(rel, depth + 1);
      } else files.push(rel);
    }
  };
  walk('', 0);
  return { files: files.sort() };
}

function git(args, cwd, env) {
  const r = spawnSync('git', args, { cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0' }, encoding: 'utf8', windowsHide: true });
  if (r.error) return { ok: false, stdout: '', stderr: r.error.message, missing: r.error.code === 'ENOENT' };
  return { ok: r.status === 0, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function gitOrThrow(args, cwd, env, what) {
  const r = git(args, cwd, env);
  if (!r.ok) {
    const output = `${r.stdout}\n${r.stderr}`.trim();
    throw new UserError(`${what} failed${output ? `:\n${output}` : '.'}`);
  }
  return r;
}

/**
 * Make a game. Returns a result object; throws UserError for refusals and fixable problems.
 * @param {object} o
 */
export function createGame(o) {
  const cwd = path.resolve(o.cwd || process.cwd());
  const home = o.home || os.homedir();
  const env = o.env || process.env;
  const platform = o.platform || process.platform;
  const skillRoot = o.skillRoot || SKILL_ROOT;
  const progress = o.onProgress || (() => {});
  const install = o.install !== false;
  const warnings = [];
  const done = [];

  const name = cleanText(o.name);
  if (!name) throw new UserError('Give the game a name, for example: --name "Space Duel"');
  if (name.length > MAX_NAME) throw new UserError(`Pick a shorter name (${MAX_NAME} characters at most).`);
  const ideaGiven = cleanText(o.idea);
  if (ideaGiven.length > MAX_IDEA) throw new UserError(`Keep the idea to one line (${MAX_IDEA} characters at most).`);
  const idea = ideaGiven || IDEA_SLOT;
  const template = o.template || 'turn-duel';
  if (!/^[a-z0-9][a-z0-9-]*$/.test(template)) throw new UserError(`"${template}" is not a template name. Use lowercase letters, digits and hyphens.`);

  const templateDir = path.join(skillRoot, 'templates', template);
  const templatePkgFile = path.join(templateDir, 'package.json');
  if (!fs.existsSync(templatePkgFile)) {
    const known = listTemplates(skillRoot);
    throw new UserError(`There is no ready template called "${template}"${known.length ? `. Templates: ${known.join(', ')}` : ' (no template has a package.json yet)'}.`);
  }
  let templatePkg;
  try {
    templatePkg = JSON.parse(fs.readFileSync(templatePkgFile, 'utf8'));
  } catch (err) {
    throw new UserError(`The ${template} template's package.json is not valid JSON (${err.message}).`);
  }
  if (!templatePkg.version) throw new UserError(`The ${template} template's package.json has no "version", so lock.json cannot record it.`);
  const stackFile = path.join(skillRoot, 'stack.json');
  const stack = loadStack(stackFile);

  const gitCheck = git(['--version'], cwd, env);
  if (!gitCheck.ok) throw new UserError('git is not installed, and every game saves its checkpoints with git. Run the doctor (node doctor.mjs) for the exact fix.');

  const chosen = chooseTarget({ dir: o.dir, cwd, home, slug: slugify(name), platform, env, skillRoot });
  const { target, slug } = chosen;
  warnings.push(...chosen.notes);
  const values = { name, idea, slug };

  // Plan every file first, so nothing is written when anything would be overwritten.
  const templatePlan = planFiles(templateDir);
  for (const link of templatePlan.links) warnings.push(`Skipped ${link}: templates should not contain symbolic links.`);
  const guardsDir = path.join(skillRoot, 'guards');
  const guardsPlan = fs.existsSync(guardsDir) ? planFiles(guardsDir, { skipTopLevel: ['test'] }) : null;
  const fixItDir = path.join(path.dirname(skillRoot), 'fix-it');
  const fixItFiles = ['explain-error.mjs', 'errors.json'];
  const settingsSrc = path.join(guardsDir, 'project-settings.json');
  // The doctor travels with every game (npm run doctor), so its fixes work without the plugin.
  const doctorFiles = ['doctor.mjs', 'lib/folders.mjs', 'lib/stack.mjs', 'lib/system.mjs'].filter((f) => fs.existsSync(path.join(skillRoot, 'scripts', ...f.split('/'))));

  const missingRequired = REQUIRED_FILES.filter((rel) => !templatePlan.files.includes(path.join(...rel.split('/'))));
  if (missingRequired.length) throw new UserError(`The ${template} template is missing ${missingRequired.join(', ')}, which every game needs (docs/architecture.md section 4). Nothing was written.`);
  const missingFixIt = fixItFiles.filter((f) => !fs.existsSync(path.join(fixItDir, f)));
  if (missingFixIt.length) throw new UserError(`The fix-it skill's ${missingFixIt.join(' and ')} ${missingFixIt.length > 1 ? 'are' : 'is'} missing next to the solana-game skill (${display(fixItDir, home)}), and every game needs them for \`npm run explain\`. Install all of the package's skills together, then try again. Nothing was written.`);

  const outputs = new Set(templatePlan.files);
  if (guardsPlan) for (const f of guardsPlan.files) outputs.add(path.join('scripts', 'guard', f));
  for (const f of fixItFiles) outputs.add(path.join('scripts', f));
  for (const f of doctorFiles) outputs.add(path.join('scripts', ...f.split('/')));
  outputs.add(path.join('.claude', 'settings.json'));
  for (const f of ['state.json', 'lock.json', 'stack.json']) outputs.add(path.join('.solana-game', f));
  const clashes = [...outputs].filter((rel) => fs.existsSync(path.join(target, rel)));
  if (clashes.length) {
    const shown = clashes.slice(0, 5).join(', ');
    throw new UserError(`${target} already has ${shown}${clashes.length > 5 ? ' and more' : ''}, and I never write over existing files. Pick an empty or new folder.`);
  }

  // Whatever was already in the folder (only dotfiles can be) stays out of the first commit.
  const before = existingFiles(target);
  if (before.files.length) warnings.push(`Left out of git: ${before.files.slice(0, 6).join(', ')}${before.files.length > 6 ? ' and more' : ''} (already in the folder before the game was made). They stay on disk.`);

  progress(`Making "${name}" from the ${template} starter game in ${display(target, home)}`);
  fs.mkdirSync(target, { recursive: true });

  // 1. The template.
  for (const rel of templatePlan.files) copyFile(path.join(templateDir, rel), path.join(target, rel));
  done.push(`Copied the ${template} starter game (template ${templatePkg.version}, stack ${stack.id})`);

  // 2. Guards, the error explainer and the project settings.
  if (guardsPlan) {
    fs.rmSync(path.join(target, 'scripts', 'guard'), { recursive: true, force: true });
    for (const rel of guardsPlan.files) copyFile(path.join(guardsDir, rel), path.join(target, 'scripts', 'guard', rel));
    for (const rel of guardsPlan.files) if (rel.endsWith('.sh')) makeExecutable(path.join(target, 'scripts', 'guard', rel));
  } else {
    warnings.push(`The guards folder (${display(guardsDir, home)}) is missing, so this game has no scripts/guard/ yet.`);
  }
  for (const f of fixItFiles) copyFile(path.join(fixItDir, f), path.join(target, 'scripts', f), { replace: true });
  for (const f of doctorFiles) copyFile(path.join(skillRoot, 'scripts', ...f.split('/')), path.join(target, 'scripts', ...f.split('/')), { replace: true });
  if (doctorFiles.includes('doctor.mjs')) done.push('Added the doctor (npm run doctor), which checks this computer against the game\'s stack');
  if (fs.existsSync(settingsSrc)) {
    copyFile(settingsSrc, path.join(target, '.claude', 'settings.json'), { replace: true });
  } else {
    warnings.push(`guards/project-settings.json is missing, so .claude/settings.json was ${fs.existsSync(path.join(target, '.claude', 'settings.json')) ? "left as the template's" : 'not written'}.`);
  }
  if (guardsPlan && fs.existsSync(settingsSrc)) done.push('Added the safety guards (scripts/guard/ and .claude/settings.json). They only block, never allow.');
  const hook = path.join(target, '.githooks', 'pre-commit');
  if (fs.existsSync(hook)) makeExecutable(hook);
  else warnings.push('The template has no .githooks/pre-commit, so commits are not scanned for secrets yet.');

  const gitignoreFile = path.join(target, '.gitignore');
  const ignore = ensureSecretIgnores(fs.existsSync(gitignoreFile) ? fs.readFileSync(gitignoreFile, 'utf8') : '');
  let ignoreText = ignore.text;
  if (ignore.added.length) warnings.push(`Added ${ignore.added.join(', ')} to .gitignore so keys and secrets stay out of git.`);
  const agentFolders = AGENT_FOLDERS.filter((f) => fs.existsSync(path.join(target, f)) && !ignoreText.split(/\r?\n/).includes(f));
  if (agentFolders.length) {
    ignoreText += `${ignoreText.endsWith('\n') || !ignoreText ? '' : '\n'}\n# Added by new-game: agent skill folders installed here are not part of the game\n${agentFolders.join('\n')}\n`;
    warnings.push(`Kept the agent skill folders ${agentFolders.join(', ')} out of the game's git.`);
  }
  if (ignoreText !== (fs.existsSync(gitignoreFile) ? fs.readFileSync(gitignoreFile, 'utf8') : '')) fs.writeFileSync(gitignoreFile, ignoreText);

  // 3. Name, idea and slug.
  for (const rel of templatePlan.files) {
    if (rel.includes(path.sep) || !/\.md$|^index\.html$/i.test(rel)) continue;
    const file = path.join(target, rel);
    fs.writeFileSync(file, fill(fs.readFileSync(file, 'utf8'), values));
  }
  const configFile = path.join(target, 'game.config.json');
  if (fs.existsSync(configFile)) {
    let config;
    try {
      config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    } catch (err) {
      throw new UserError(`The template's game.config.json is not valid JSON (${err.message}).`);
    }
    config = deepFill(config, values);
    config.name = name;
    config.slug = slug;
    fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  } else {
    warnings.push('The template has no game.config.json, so the name was not set there.');
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(md|html|json|txt)$/i.test(entry.name)) continue;
    const text = fs.readFileSync(path.join(target, entry.name), 'utf8');
    if (/\{\{(name|idea|slug)\}\}/.test(text)) warnings.push(`${entry.name} still has a {{name}}, {{idea}} or {{slug}} placeholder.`);
  }

  // 4. The .solana-game marker folder.
  const marker = path.join(target, '.solana-game');
  fs.mkdirSync(marker, { recursive: true });
  fs.copyFileSync(stackFile, path.join(marker, 'stack.json'));
  const state = { milestone: 'practice', mode: 'practice', network: 'none', lastCheck: null, checkpoints: [] };
  fs.writeFileSync(path.join(marker, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  const lock = {
    stack: stack.id,
    template,
    templateVersion: String(templatePkg.version),
    kernelHash: kernelHash(target),
    startHash: watchedHash(target),
    guardsHash: guardsHash(target),
  };
  fs.writeFileSync(path.join(marker, 'lock.json'), `${JSON.stringify(lock, null, 2)}\n`);

  // 5. git: init, hooks, identity, the first checkpoint.
  const init = git(['init', '-b', 'main'], target, env);
  if (!init.ok) gitOrThrow(['init'], target, env, 'git init');
  gitOrThrow(['config', 'core.hooksPath', '.githooks'], target, env, 'Setting git hooks');
  const configured = (key) => {
    const r = git(['config', '--get', key], target, env);
    return r.ok && r.stdout.trim() !== '';
  };
  const envIdentity = env.GIT_AUTHOR_NAME && env.GIT_AUTHOR_EMAIL && env.GIT_COMMITTER_NAME && env.GIT_COMMITTER_EMAIL;
  const hasName = envIdentity || configured('user.name');
  const hasEmail = envIdentity || configured('user.email');
  let identity = 'existing';
  if (!hasName || !hasEmail) {
    if (!hasName) gitOrThrow(['config', 'user.name', PLACEHOLDER_NAME], target, env, 'Setting a git name');
    if (!hasEmail) gitOrThrow(['config', 'user.email', PLACEHOLDER_EMAIL], target, env, 'Setting a git email');
    identity = 'placeholder';
    warnings.push(
      `No git name or email is set up on this computer, so this game's commits use a placeholder (${PLACEHOLDER_NAME} <${PLACEHOLDER_EMAIL}>), saved in this game only. To use your own, run inside the game folder: git config user.name "Your Name" and git config user.email "you@example.com".`,
    );
  }
  gitOrThrow(['add', '-A'], target, env, 'git add');
  if (before.files.length) {
    gitOrThrow(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...before.files], target, env, 'Leaving existing files out of git');
    try {
      fs.appendFileSync(path.join(target, '.git', 'info', 'exclude'), `\n# Already in the folder before new-game made the game\n${before.files.map((f) => `/${f.split(path.sep).join('/')}`).join('\n')}\n`);
    } catch {
      // best effort: the files stay untracked either way
    }
  }
  try {
    gitOrThrow(['commit', '-q', '-m', FIRST_CHECKPOINT], target, env, 'The first commit');
  } catch (err) {
    throw new UserError(`${err.message}\n\nThe game files are in ${target}. Fix the problem above, then save the first checkpoint with:\n  git -C "${target}" commit -m "${FIRST_CHECKPOINT}"`);
  }
  const firstCommit = gitOrThrow(['rev-parse', 'HEAD'], target, env, 'Reading the first commit').stdout.trim();
  state.checkpoints.push({ id: firstCommit, label: FIRST_CHECKPOINT, at: new Date().toISOString() });
  fs.writeFileSync(path.join(marker, 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
  const stateChanged = git(['status', '--porcelain', '--', '.solana-game/state.json'], target, env);
  if (stateChanged.ok && stateChanged.stdout.trim()) {
    gitOrThrow(['add', '.solana-game/state.json'], target, env, 'git add');
    gitOrThrow(['commit', '-q', '-m', `Record checkpoint: ${FIRST_CHECKPOINT}`], target, env, 'Recording the first checkpoint');
  }
  done.push(`Saved the first checkpoint in git: "${FIRST_CHECKPOINT}"`);

  // 6. Packages.
  let installed = 'skipped';
  let installError = null;
  if (install) {
    progress('Installing the game\'s packages (npm ci). This can take a minute.');
    const npm = platform === 'win32' ? 'npm.cmd' : 'npm';
    const r = spawnSync(npm, ['ci', '--no-audit', '--no-fund'], {
      cwd: target,
      env,
      stdio: o.json ? ['ignore', 2, 2] : 'inherit',
      shell: platform === 'win32',
      windowsHide: true,
    });
    if (r.status === 0) {
      installed = true;
      done.push("Installed the game's packages (npm ci)");
    } else {
      installed = false;
      installError = r.error ? r.error.message : `npm ci exited with code ${r.status}`;
    }
  }

  return {
    ok: installed !== false,
    path: target,
    name,
    slug,
    idea: ideaGiven || null,
    template,
    templateVersion: String(templatePkg.version),
    stack: stack.id,
    kernelHash: lock.kernelHash,
    guardsHash: lock.guardsHash,
    placement: chosen.reason,
    git: { firstCommit, identity, hooksPath: '.githooks' },
    installed,
    installError,
    done,
    warnings,
    next: `cd "${target}" && npm run play`,
  };
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage: node new-game.mjs --name <name> [--idea <text>] [--dir <path>] [--template turn-duel] [--no-install] [--json]

Makes a new game folder from a starter template.

  --name <name>       the game's display name (required)
  --idea <text>       a one-line idea for GAME.md
  --dir <path>        where to put the game (an empty or new folder)
  --template <name>   which starter game to copy (default: turn-duel)
  --no-install        skip npm ci
  --json              print the result as JSON

Without --dir the game goes in this folder when it is empty, otherwise in ~/Games/<name>.
`;

export function renderText(result, home = os.homedir()) {
  const lines = [];
  const where = display(result.path, home);
  if (result.ok) lines.push(`Your game "${result.name}" is ready in ${where}`);
  else lines.push(`Your game "${result.name}" was made in ${where}, but installing its packages failed (${result.installError}).`);
  lines.push('');
  for (const item of result.done) lines.push(`  - ${item}`);
  if (result.warnings.length) {
    lines.push('');
    for (const w of result.warnings) lines.push(`Note: ${w}`);
  }
  lines.push('');
  if (!result.ok) lines.push(`Check your internet connection, then run: cd "${result.path}" && npm ci`);
  else if (result.installed === 'skipped') lines.push(`Next: cd "${result.path}" && npm ci && npm run play`);
  else lines.push(`Next: ${result.next}`);
  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2)) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        name: { type: 'string' },
        idea: { type: 'string' },
        dir: { type: 'string' },
        template: { type: 'string' },
        'no-install': { type: 'boolean' },
        json: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (err) {
    process.stderr.write(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const json = !!values.json;
  try {
    const result = createGame({
      name: values.name,
      idea: values.idea,
      dir: values.dir,
      template: values.template,
      install: !values['no-install'],
      json,
      onProgress: json ? () => {} : (msg) => process.stdout.write(`${msg}...\n`),
    });
    process.stdout.write(json ? `${JSON.stringify(result, null, 2)}\n` : renderText(result));
    return result.ok ? 0 : 1;
  } catch (err) {
    const message = err instanceof UserError ? err.message : `Something unexpected went wrong: ${err.stack || err.message}`;
    if (json) process.stdout.write(`${JSON.stringify({ ok: false, error: message }, null, 2)}\n`);
    else process.stderr.write(`${message}\n`);
    return 1;
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = main();
