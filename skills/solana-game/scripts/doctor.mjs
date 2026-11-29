#!/usr/bin/env node
// doctor.mjs: checks this computer against the stack file and prints exact fixes.
// It installs nothing. The only file it writes is ~/.config/solana-games/node-path, which
// holds the path to Node so the safety guards can find it (no secrets).
//
//   node doctor.mjs            quick check: Node, git, disk space, folder location, Surfpool
//   node doctor.mjs --full     also Rust, Solana CLI, cargo-build-sbf, platform-tools, Anchor,
//                              the game's Anchor.toml and every trap listed in stack.json
//   node doctor.mjs --json     machine-readable report
//
// Inside a game folder it checks against the game's own .solana-game/stack.json (the stack the
// game was made with); elsewhere against the package stack.json.
//
// Plain Node, no dependencies, and syntax old Node can parse, so it can tell you to upgrade.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { findGameRoot, findSyncedFolder, syncedFolderReason } from './lib/folders.mjs';
import { compareToolsTags, compareVersions, extractVersion, loadStack, parseVersion, STACK_FILE, versionAtLeast } from './lib/stack.mjs';
import { realSystem } from './lib/system.mjs';

/** Where each tool's own makers publish it. Printed next to every fix. */
export const SOURCES = Object.freeze({
  node: 'https://nodejs.org/en/download',
  gitMac: 'https://git-scm.com/downloads/mac',
  gitLinux: 'https://git-scm.com/downloads/linux',
  gitWindows: 'https://git-scm.com/downloads/win',
  rust: 'https://www.rust-lang.org/tools/install',
  rustupToolchains: 'https://rust-lang.github.io/rustup/overrides.html',
  solana: 'https://docs.anza.xyz/cli/install',
  anchor: 'https://www.anchor-lang.com/docs/installation',
  wsl: 'https://learn.microsoft.com/en-us/windows/wsl/install',
});

const GB = 1e9;
export const DISK_FAIL_GB = 2;
export const DISK_WARN_GB = 10;
export const NODE_PATH_FILE = ['.config', 'solana-games', 'node-path'];

// ---------------------------------------------------------------------------------------------
// Parsers for tool output. Each takes the raw text and returns what doctor needs, or null.

export function parseGitVersion(text) {
  const m = /git version (\d+\.\d+\.\d+)/.exec(text || '');
  return m ? m[1] : null;
}

export function parseSolanaVersion(text) {
  const m = /solana-cli (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(text || '');
  if (!m) return null;
  const client = /client:([A-Za-z]+)/.exec(text);
  return { version: m[1], client: client ? client[1] : null };
}

export function parseCargoBuildSbfVersion(text) {
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  const first = lines.find((line) => /cargo-build-sbf/.test(line));
  const tools = /platform-tools (v\d+\.\d+(?:\.\d+)?)/.exec(text);
  const rustc = /rustc (\d+\.\d+\.\d+)/.exec(text);
  if (!first && !tools) return null;
  return {
    version: first ? extractVersion(first) : null,
    platformTools: tools ? tools[1] : null,
    rustc: rustc ? rustc[1] : null,
  };
}

export function parseAnchorVersion(text) {
  const m = /anchor-cli (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(text || '');
  return m ? m[1] : null;
}

export function parseSurfpoolVersion(text) {
  const m = /surfpool[^\d\n]*(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i.exec(text || '');
  return m ? m[1] : null;
}

export function parseRustcVersion(text) {
  const m = /rustc (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(text || '');
  return m ? m[1] : null;
}

export function parseCargoVersion(text) {
  const m = /cargo (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(text || '');
  return m ? m[1] : null;
}

/** Names from `rustup toolchain list`, without "(default)" style notes. */
export function parseRustupToolchains(text) {
  return (text || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s*\(.*\)\s*$/, '').trim())
    .filter(Boolean);
}

/** True when a help text lists the flag (for example "--offline"). */
export function hasFlag(helpText, flag) {
  const escaped = flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[\\s,\\[])${escaped}(?=$|[\\s,=<\\]])`, 'm').test(helpText || '');
}

/**
 * The [toolchain] section of an Anchor.toml as plain key/value strings.
 * Minimal TOML: enough for `key = "value"` lines.
 */
export function parseAnchorToml(text) {
  const out = { hasToolchain: false, toolchain: {} };
  if (!text) return out;
  let inToolchain = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      inToolchain = header[1].trim() === 'toolchain';
      if (inToolchain) out.hasToolchain = true;
      continue;
    }
    if (!inToolchain) continue;
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    let value = kv[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out.toolchain[kv[1]] = value;
  }
  return out;
}

/** The build-target name a platform-tools release uses ("sbf" before the rename, then the stack's name). */
export function targetNameFor(toolsTag, stack) {
  const pt = (stack.toolchain && stack.toolchain.platformTools) || {};
  if (!toolsTag || !pt.expected || !pt.targetName) return null;
  try {
    return compareToolsTags(toolsTag, pt.expected) >= 0 ? pt.targetName : 'sbf';
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Small helpers

function displayPath(p, home) {
  if (!p) return p;
  if (home && (p === home || p.startsWith(home + path.sep) || p.startsWith(home + '/'))) return `~${p.slice(home.length)}`;
  return p;
}

function result(id, title, status, detail, extra = {}) {
  return { id, title, status, detail, ...extra };
}

function joinPath(sys, ...parts) {
  return sys.platform === 'win32' ? path.win32.join(...parts) : path.posix.join(...parts);
}

function platformLabel(sys) {
  const os = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[sys.platform] || sys.platform;
  const arch = { arm64: 'Apple silicon / ARM64', x64: 'Intel / x64' }[sys.arch] || sys.arch;
  return sys.platform === 'darwin' ? `${os}, ${arch}` : `${os} ${sys.arch || ''}`.trim();
}

function minVersion(list) {
  const valid = (list || []).filter((v) => parseVersion(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => (compareVersions(a, b) <= 0 ? a : b));
}

function windowsNote() {
  return {
    steps: ['Solana program builds run inside WSL (Windows Subsystem for Linux). Install WSL with Ubuntu, then run this doctor inside the Ubuntu terminal.'],
    commands: ['wsl --install'],
    source: SOURCES.wsl,
  };
}

// ---------------------------------------------------------------------------------------------
// Fixes

/** Linux on ARM64: Anza, Anchor and Surfpool publish no ready-made builds of the pinned releases for it. */
export function isLinuxArm64(sys) {
  return sys.platform === 'linux' && sys.arch === 'arm64';
}

function linuxArm64Note(tool, source) {
  return {
    steps: [
      `${tool} publishes no ready-made Linux ARM64 build of the pinned release, so no download will work on this computer.`,
      'Your options: build it from source with cargo (slow, and only if its makers document that), or build on an x64 machine. Practice mode keeps working either way.',
    ],
    commands: [],
    source,
  };
}

export function solanaFix(sys, stack) {
  if (sys.platform === 'win32') return windowsNote();
  if (isLinuxArm64(sys)) return linuxArm64Note('Anza (the Solana CLI)', SOURCES.solana);
  const pinned = stack.toolchain.solana.pinned;
  const commands = [];
  const steps = [];
  const cached = joinPath(sys, sys.home, '.local', 'share', 'solana', 'install', 'releases', pinned);
  if (sys.which('agave-install') && sys.exists(cached)) {
    steps.push(`Solana ${pinned} is already downloaded on this computer. The first command makes it the active release; the second installs it fresh from Anza instead.`);
    commands.push(`agave-install init ${pinned}`);
  } else {
    steps.push(`Install the pinned Solana release (${pinned}) from Anza:`);
  }
  commands.push(`sh -c "$(curl -sSfL https://release.anza.xyz/v${pinned}/install)"`);
  const after = [
    'Then open a new terminal, or add $HOME/.local/share/solana/install/active_release/bin to your PATH.',
    "Use Anza's release, not Homebrew: Homebrew's solana has no cargo-build-sbf.",
  ];
  return { steps, commands, after, source: SOURCES.solana };
}

export function anchorFix(sys, stack) {
  if (sys.platform === 'win32') return windowsNote();
  if (isLinuxArm64(sys)) return linuxArm64Note('Anchor', SOURCES.anchor);
  const anchor = stack.toolchain.anchor;
  const pinned = anchor.pinned;
  const repo = anchor.repo;
  const avmPinned = joinPath(sys, sys.home, '.avm', 'bin', `anchor-${pinned}`);
  if (sys.exists(avmPinned)) {
    return {
      steps: [`Anchor ${pinned} is already installed with avm (the Anchor version manager). Run one of these: the first switches your anchor command to it; the second points only the game scripts at it.`],
      commands: [`avm use ${pinned}`, `export ANCHOR_BIN="$HOME/.avm/bin/anchor-${pinned}"`],
      after: [
        'To keep ANCHOR_BIN after you close the terminal, add that export line to ~/.zshrc or ~/.bashrc.',
        'Install the pinned Solana release before you run anchor by hand, and set NO_DNA=1 when you do: when solana is missing, avm downloads and runs a Solana installer of its own choosing.',
      ],
      source: SOURCES.anchor,
    };
  }
  if (sys.which('avm')) {
    return {
      steps: [`Install and switch to Anchor ${pinned} with avm (the Anchor version manager):`],
      commands: [`avm install ${pinned}`, `avm use ${pinned}`],
      after: ['Install the pinned Solana release first, and set NO_DNA=1 whenever you run anchor: when solana is missing, avm downloads and runs a Solana installer of its own choosing.'],
      source: SOURCES.anchor,
    };
  }
  return {
    steps: [`Install avm (the Anchor version manager), then Anchor ${pinned}. This needs Rust first.`],
    commands: [`cargo install --git ${repo} avm --locked --force`, `avm install ${pinned}`, `avm use ${pinned}`],
    after: [`Or download the ready-made program for your computer from ${repo}/releases/tag/v${pinned}.`],
    source: SOURCES.anchor,
  };
}

export function surfpoolAsset(sys) {
  const os = sys.platform === 'darwin' ? 'darwin' : sys.platform === 'linux' ? 'linux' : null;
  const arch = sys.arch === 'arm64' ? 'arm64' : sys.arch === 'x64' ? 'x64' : null;
  if (!os || !arch || (os === 'linux' && arch !== 'x64')) return null;
  return `surfpool-${os}-${arch}.tar.gz`;
}

export function surfpoolFix(sys, stack) {
  const sp = stack.toolchain.surfpool;
  const asset = surfpoolAsset(sys);
  const source = `${sp.repo}/releases/tag/v${sp.pinned}`;
  if (!asset && isLinuxArm64(sys)) return linuxArm64Note('Surfpool', source);
  if (!asset) {
    return {
      steps: [`Download the Surfpool ${sp.pinned} file for your computer (${platformLabel(sys)}) from the release page below, unpack it, and move the surfpool program into a folder on your PATH, such as ~/.local/bin.`],
      commands: [],
      source,
    };
  }
  const url = `${sp.repo}/releases/download/v${sp.pinned}/${asset}`;
  return {
    steps: [`Download the pinned Surfpool ${sp.pinned} for ${platformLabel(sys)} into ~/.local/bin (about 35 MB; no admin password needed), then check it:`],
    commands: [
      'mkdir -p ~/.local/bin',
      `curl -fL -o /tmp/${asset} ${url}`,
      `tar -xzf /tmp/${asset} -C ~/.local/bin surfpool`,
      'chmod +x ~/.local/bin/surfpool && rm /tmp/' + asset,
      '~/.local/bin/surfpool --version',
    ],
    after: [
      'If ~/.local/bin is not on your PATH yet, the game scripts still find Surfpool there.',
      'Compare the file with the SHA-256 shown on the release page if you want to be sure it is genuine.',
      "Surfpool's README installer (curl ... | bash) installs the newest release, which can be newer than the pinned one, so this uses the pinned file instead.",
    ],
    source,
  };
}

function rustFix(sys) {
  if (sys.platform === 'win32') return windowsNote();
  return {
    steps: ["Install Rust with rustup, the Rust project's installer, then open a new terminal:"],
    commands: ["curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"],
    source: SOURCES.rust,
  };
}

function gitFix(sys) {
  if (sys.platform === 'darwin') {
    return { steps: ["Install Apple's Command Line Tools, which include git:"], commands: ['xcode-select --install'], source: SOURCES.gitMac };
  }
  if (sys.platform === 'win32') {
    return { steps: ['Download Git for Windows and run the installer.'], commands: [], source: SOURCES.gitWindows };
  }
  return {
    steps: ['On Debian or Ubuntu, run the command below. Other Linux systems use their own package manager.'],
    commands: ['sudo apt-get install git'],
    source: SOURCES.gitLinux,
  };
}

// ---------------------------------------------------------------------------------------------
// Quick checks

export function checkNode(sys, stack) {
  const min = stack.toolchain && stack.toolchain.node && stack.toolchain.node.min;
  const found = sys.nodeVersion;
  const fix = { steps: [`Install Node.js ${min || 'LTS'} or later (the LTS download is fine), then open a new terminal.`], commands: [], source: SOURCES.node };
  if (!min || !parseVersion(found)) return result('node', 'Node.js', 'info', `Node.js ${found}`, { found });
  if (versionAtLeast(found, min)) return result('node', 'Node.js', 'ok', `Node.js ${found} (needs ${min} or later)`, { found, want: `>= ${min}` });
  return result('node', 'Node.js', 'fail', `Node.js ${found} is too old: this package needs ${min} or later.`, { found, want: `>= ${min}`, fix });
}

export function checkGit(sys, stack) {
  const min = stack.toolchain && stack.toolchain.git && stack.toolchain.git.min;
  const r = sys.run('git', ['--version']);
  if (!r.ok) return result('git', 'git', 'fail', 'git is not installed. Games save checkpoints with git.', { found: null, fix: gitFix(sys) });
  const found = parseGitVersion(r.stdout);
  if (!found) return result('git', 'git', 'warn', `git is installed, but doctor could not read its version ("${r.stdout.trim()}").`, { found: null });
  if (min && !versionAtLeast(found, min)) {
    return result('git', 'git', 'fail', `git ${found} is too old: this package needs ${min} or later.`, { found, want: `>= ${min}`, fix: gitFix(sys) });
  }
  return result('git', 'git', 'ok', `git ${found}`, { found, want: min ? `>= ${min}` : undefined });
}

export function checkDisk(sys) {
  const bytes = sys.freeBytes(sys.cwd);
  if (bytes == null) return result('disk', 'Disk space', 'info', 'Could not read the free disk space here.');
  const gb = bytes / GB;
  const shown = `${gb.toFixed(1)} GB free`;
  if (gb < DISK_FAIL_GB) {
    return result('disk', 'Disk space', 'fail', `Disk space: only ${shown}. Installing packages and building can fail below ${DISK_FAIL_GB} GB.`, {
      found: shown,
      fix: { steps: ['Free up disk space (empty the trash, remove old downloads), then run doctor again.'], commands: [], source: null },
    });
  }
  if (gb < DISK_WARN_GB) {
    return result('disk', 'Disk space', 'warn', `Disk space: ${shown}. Enough to play, but the full toolchain (Rust, the Solana CLI, platform-tools and build files) needs several GB; ${DISK_WARN_GB} GB or more is comfortable.`, { found: shown });
  }
  return result('disk', 'Disk space', 'ok', `Disk space: ${shown}`, { found: shown });
}

export function checkFolder(sys, gameRoot) {
  const opts = { platform: sys.platform, home: sys.home, env: sys.env, exists: sys.exists, realpath: sys.realpath };
  const hit = findSyncedFolder(sys.cwd, opts);
  if (hit && gameRoot) {
    const copy = sys.platform === 'win32' ? [] : [`mkdir -p ~/Games && cp -R "${gameRoot}" ~/Games/`];
    return result('folder', 'Folder', 'fail', `Folder: this game is in a synced folder. ${syncedFolderReason(hit)}`, {
      found: hit.provider,
      fix: { steps: ['Copy the game out of the synced folder and keep working on the copy:'], commands: copy, source: null },
    });
  }
  if (hit) {
    return result('folder', 'Folder', 'warn', `Folder: ${syncedFolderReason(hit)} new-game will not create a game here; it uses ~/Games/<name> instead.`, { found: hit.provider });
  }
  const games = joinPath(sys, sys.home, 'Games');
  const gamesHit = findSyncedFolder(games, opts);
  if (gamesHit) {
    return result('folder', 'Folder', 'warn', `Folder: this one is fine, but ~/Games (where new games go) is synced by ${gamesHit.provider}. Pass --dir with a folder outside it when you make a game.`, { found: gamesHit.provider });
  }
  return result('folder', 'Folder', 'ok', 'Folder: not inside iCloud, Dropbox, OneDrive or Google Drive', { found: null });
}

/** Windows: the Claude Code guards run through sh, which comes with Git Bash (or use WSL). */
export function checkGuardShell(sys) {
  if (sys.which('sh') || sys.which('bash')) return result('guards-shell', 'Guard shell', 'ok', 'A POSIX shell (sh) is available for the safety guards.');
  return result('guards-shell', 'Guard shell', 'fail', 'The solana-games safety guards run through sh, which is missing. Without it Claude Code blocks every tool call the guards watch. Install Git for Windows (it brings Git Bash), or work inside WSL.', {
    fix: { steps: ['Install Git for Windows, which includes Git Bash, then restart Claude Code. Or run Claude Code inside WSL.'], commands: [], source: SOURCES.gitWindows },
  });
}

export function checkSurfpool(sys, stack) {
  const sp = (stack.toolchain && stack.toolchain.surfpool) || {};
  const r = sys.run('surfpool', ['--version']);
  if (!r.ok) {
    return result('surfpool', 'Surfpool', 'warn', 'Surfpool (the local test chain) is not installed. Practice mode works without it; the local chain needs it.', {
      found: null,
      want: sp.pinned,
      fix: surfpoolFix(sys, stack),
    });
  }
  const found = parseSurfpoolVersion(r.stdout);
  const help = sys.run('surfpool', ['start', '--help']);
  const helpText = `${help.stdout || ''}\n${help.stderr || ''}`;
  const required = sp.requiredFlags || [];
  const missing = help.ok ? required.filter((flag) => !hasFlag(helpText, flag)) : required.slice();
  if (missing.length) {
    return result('surfpool', 'Surfpool', 'fail', `Surfpool ${found || '(unknown version)'} is missing ${missing.join(', ')}. Local play must start it with --offline so it never copies mainnet.`, {
      found,
      want: sp.pinned,
      fix: surfpoolFix(sys, stack),
    });
  }
  const flags = required.length ? `, supports ${required.join(', ')}` : '';
  if (found && sp.pinned && found !== sp.pinned) {
    return result('surfpool', 'Surfpool', 'warn', `Surfpool ${found}${flags}; this stack pins ${sp.pinned}.`, { found, want: sp.pinned, fix: surfpoolFix(sys, stack) });
  }
  return result('surfpool', 'Surfpool', 'ok', `Surfpool ${found || '(unknown version)'} (pinned ${sp.pinned})${flags}`, { found, want: sp.pinned });
}

// ---------------------------------------------------------------------------------------------
// Full checks

export function checkRust(sys, stack) {
  const rustcRun = sys.run('rustc', ['--version']);
  const cargoRun = sys.run('cargo', ['--version']);
  const rustc = rustcRun.ok ? parseRustcVersion(rustcRun.stdout) : null;
  const cargo = cargoRun.ok ? parseCargoVersion(cargoRun.stdout) : null;
  const facts = { rustc, cargo };
  if (!rustcRun.ok || !cargoRun.ok) {
    const missing = [!rustcRun.ok ? 'rustc' : null, !cargoRun.ok ? 'cargo' : null].filter(Boolean).join(' and ');
    return { check: result('rust', 'Rust', 'fail', `Rust is not installed (${missing} not found). The on-chain rules are written in Rust.`, { found: null, fix: rustFix(sys) }), facts };
  }
  const channel = stack.toolchain && stack.toolchain.rust && stack.toolchain.rust.channel;
  let detail = `Rust ${rustc || '(unknown)'} and cargo ${cargo || '(unknown)'}`;
  if (channel && sys.which('rustup')) {
    const list = sys.run('rustup', ['toolchain', 'list']);
    const names = list.ok ? parseRustupToolchains(list.stdout) : [];
    const installed = names.some((name) => name === channel || name.startsWith(`${channel}-`));
    if (list.ok && !installed) {
      return {
        check: result('rust', 'Rust', 'warn', `${detail}. Games pin Rust ${channel} in rust-toolchain.toml, and it is not installed yet.`, {
          found: rustc,
          want: channel,
          fix: { steps: [`Install Rust ${channel} next to your current Rust:`], commands: [`rustup toolchain install ${channel}`], source: SOURCES.rustupToolchains },
        }),
        facts,
      };
    }
    if (installed) detail += `; Rust ${channel} for games is installed`;
  } else if (channel && rustc && parseVersion(rustc) && parseVersion(channel)) {
    // No rustup: rust-toolchain.toml is ignored and every build uses this Rust as it is.
    const fix = { steps: ['Install Rust with rustup. A system Rust (for example from apt or Homebrew) ignores the rust-toolchain.toml file that pins the version games build with:'], commands: [], source: SOURCES.rust };
    if (compareVersions(rustc, channel) < 0) {
      return { check: result('rust', 'Rust', 'fail', `${detail}, without rustup. Games need Rust ${channel} or later, and without rustup the pinned version in rust-toolchain.toml is ignored.`, { found: rustc, want: channel, fix }), facts };
    }
    if (rustc !== channel) {
      return { check: result('rust', 'Rust', 'warn', `${detail}, without rustup. Games pin Rust ${channel}; this Rust is newer and may work, but rust-toolchain.toml is ignored without rustup.`, { found: rustc, want: channel, fix }), facts };
    }
  }
  return { check: result('rust', 'Rust', 'ok', detail, { found: rustc, want: channel }), facts };
}

export function checkSolana(sys, stack) {
  const sol = stack.toolchain.solana;
  const r = sys.run('solana', ['--version']);
  const binPath = sys.which('solana');
  let realPath = binPath;
  if (binPath) {
    try {
      realPath = sys.realpath(binPath);
    } catch {
      realPath = binPath;
    }
  }
  const facts = { found: r.ok, path: binPath, realPath, version: null, client: null };
  if (!r.ok) {
    return { check: result('solana', 'Solana CLI', 'fail', 'The Solana CLI is not installed. It runs the local chain and builds the on-chain rules.', { found: null, want: sol.pinned, fix: solanaFix(sys, stack) }), facts };
  }
  const parsed = parseSolanaVersion(r.stdout);
  facts.version = parsed ? parsed.version : null;
  facts.client = parsed ? parsed.client : null;
  const v = facts.version;
  const known = sol.knownGood || [];
  const fix = solanaFix(sys, stack);
  if (!v) return { check: result('solana', 'Solana CLI', 'warn', `The Solana CLI is installed, but doctor could not read its version ("${r.stdout.trim()}").`, { found: null, want: sol.pinned, fix }), facts };
  if ((sol.never || []).includes(v)) {
    return { check: result('solana', 'Solana CLI', 'fail', `Solana CLI ${v} is on the never-use list for this stack. Install the pinned ${sol.pinned}.`, { found: v, want: sol.pinned, fix }), facts };
  }
  if (known.includes(v)) {
    const note = v === sol.pinned ? `pinned ${sol.pinned}` : `known good; the pinned version is ${sol.pinned}`;
    return { check: result('solana', 'Solana CLI', 'ok', `Solana CLI ${v} (${note})`, { found: v, want: sol.pinned }), facts };
  }
  const oldest = minVersion(known);
  const tested = known.length ? known.join(', ') : sol.pinned;
  if (oldest && parseVersion(v) && compareVersions(v, oldest) < 0) {
    return { check: result('solana', 'Solana CLI', 'fail', `Solana CLI ${v} is older than this stack supports (tested: ${tested}; pinned ${sol.pinned}).`, { found: v, want: sol.pinned, fix }), facts };
  }
  return { check: result('solana', 'Solana CLI', 'warn', `Solana CLI ${v} has not been tested with this stack (tested: ${tested}; pinned ${sol.pinned}).`, { found: v, want: sol.pinned, fix }), facts };
}

export function checkCargoBuildSbf(sys, stack) {
  const r = sys.run('cargo-build-sbf', ['--version']);
  const facts = { found: r.ok, version: null, platformTools: null, rustc: null };
  if (!r.ok) {
    return {
      check: result('cargo-build-sbf', 'cargo-build-sbf', 'fail', "cargo-build-sbf is missing. It comes with Anza's Solana release and builds the on-chain rules.", { found: null, fix: solanaFix(sys, stack) }),
      facts,
    };
  }
  const parsed = parseCargoBuildSbfVersion(r.stdout) || {};
  Object.assign(facts, parsed);
  const bits = [parsed.platformTools ? `default platform-tools ${parsed.platformTools}` : null, parsed.rustc ? `Rust ${parsed.rustc}` : null].filter(Boolean).join(', ');
  return { check: result('cargo-build-sbf', 'cargo-build-sbf', 'ok', `cargo-build-sbf ${parsed.version || '(unknown version)'}${bits ? ` (${bits})` : ''}`, { found: parsed.version || null }), facts };
}

export function checkPlatformTools(sys, stack, sbf) {
  const pt = (stack.toolchain && stack.toolchain.platformTools) || {};
  const expected = pt.expected;
  const target = pt.targetName;
  if (!expected || !target) return result('platform-tools', 'platform-tools', 'info', 'stack.json names no platform-tools version.');
  if (sys.platform === 'win32') return result('platform-tools', 'platform-tools', 'skip', 'Checked inside WSL, not on Windows itself.', { fix: windowsNote() });
  const defaultName = sbf && sbf.platformTools ? targetNameFor(sbf.platformTools, stack) : null;
  const defaultNote = sbf && sbf.platformTools ? ` Your cargo-build-sbf defaults to platform-tools ${sbf.platformTools} (target name "${defaultName}"); the pinned Anchor asks for ${expected} when it builds.` : '';
  const rustc = joinPath(sys, sys.home, '.cache', 'solana', expected, 'platform-tools', 'rust', 'bin', 'rustc');
  if (!sys.exists(rustc)) {
    return result('platform-tools', 'platform-tools', 'info', `platform-tools ${expected} (target name "${target}") is not downloaded yet. The first program build downloads it.${defaultNote}`, { found: null, want: `${expected} (${target})` });
  }
  const r = sys.run(rustc, ['--print', 'target-list']);
  const targets = r.ok ? r.stdout.split(/\r?\n/).map((t) => t.trim()).filter((t) => /^sb(p)?f/.test(t)) : [];
  if (targets.some((t) => t === target || t.startsWith(`${target}-`) || t.startsWith(target))) {
    return result('platform-tools', 'platform-tools', 'ok', `platform-tools ${expected} is downloaded and has the "${target}" target.${defaultNote}`, { found: expected, want: `${expected} (${target})` });
  }
  return result('platform-tools', 'platform-tools', 'fail', `platform-tools ${expected} is downloaded, but it has no "${target}" target${r.ok ? '' : ' (its compiler did not run)'}.`, {
    found: expected,
    want: `${expected} (${target})`,
    fix: {
      steps: ['Reinstall platform-tools from inside your game folder:'],
      commands: [`cargo build-sbf --force-tools-install --tools-version ${expected}`],
      source: SOURCES.anchor,
    },
  });
}

export function checkAnchor(sys, stack, solanaFacts = null) {
  const pinned = stack.toolchain.anchor.pinned;
  let anchorBin = sys.env.ANCHOR_BIN ? String(sys.env.ANCHOR_BIN).trim() : '';
  if (anchorBin === '~' || anchorBin.startsWith('~/')) anchorBin = joinPath(sys, sys.home, anchorBin.slice(2));
  const via = anchorBin ? 'ANCHOR_BIN' : 'PATH';
  // Running `anchor` through Anchor's version manager (avm) while `solana` is missing from PATH
  // makes avm download and run a Solana installer by itself. So without Solana, never run it:
  // only look for the pinned binary on disk.
  if (solanaFacts && solanaFacts.found === false) {
    const avmPinned = joinPath(sys, sys.home, '.avm', 'bin', `anchor-${pinned}`);
    const present = sys.exists(avmPinned);
    return result('anchor', 'Anchor CLI', present ? 'warn' : 'fail', present
      ? `Anchor ${pinned} is on disk (${displayPath(avmPinned, sys.home)}), but it was not run: install the Solana tools first, because running Anchor without them makes its version manager download a Solana installer by itself.`
      : 'Not checked yet: install the Solana tools first. Running Anchor without them makes its version manager download a Solana installer by itself.', {
      found: null,
      want: pinned,
      via,
      fix: anchorFix(sys, stack),
    });
  }
  const r = sys.run(anchorBin || 'anchor', ['--version']);
  if (!r.ok) {
    if (anchorBin) {
      return result('anchor', 'Anchor CLI', 'fail', `ANCHOR_BIN is set to ${displayPath(anchorBin, sys.home)}, but that program does not run.`, {
        found: null,
        want: pinned,
        via,
        fix: { ...anchorFix(sys, stack), steps: ['Point ANCHOR_BIN at a working Anchor program, or remove it (unset ANCHOR_BIN) to use the one on your PATH.', ...anchorFix(sys, stack).steps] },
      });
    }
    return result('anchor', 'Anchor CLI', 'fail', 'The Anchor CLI is not installed. It builds the on-chain rules.', { found: null, want: pinned, via, fix: anchorFix(sys, stack) });
  }
  const found = parseAnchorVersion(r.stdout);
  const where = via === 'ANCHOR_BIN' ? `ANCHOR_BIN (${displayPath(anchorBin, sys.home)})` : 'anchor on your PATH';
  if (found === pinned) return result('anchor', 'Anchor CLI', 'ok', `Anchor CLI ${found} (found via ${where})`, { found, want: pinned, via });
  return result('anchor', 'Anchor CLI', 'fail', `Anchor CLI ${found || '(unknown version)'} (found via ${where}); this stack pins ${pinned}.`, { found, want: pinned, via, fix: anchorFix(sys, stack) });
}

export function checkAnchorToml(sys, stack, gameRoot, anchorToml) {
  if (!gameRoot) return result('anchor-toml', "Game's Anchor.toml", 'skip', 'Not inside a game folder, so there is no Anchor.toml to check.');
  if (!anchorToml) return result('anchor-toml', "Game's Anchor.toml", 'info', 'This game has no Anchor.toml yet.');
  const tc = anchorToml.toolchain || {};
  const pinned = stack.toolchain.anchor.pinned;
  if (tc.solana_version) {
    const sf = solanaFix(sys, stack);
    return result('anchor-toml', "Game's Anchor.toml", 'fail', `Anchor.toml sets [toolchain] solana_version = "${tc.solana_version}", so anchor build tries to download a Solana installer, which can fail with HTTP 404.`, {
      found: tc.solana_version,
      fix: { steps: ['Delete the solana_version line from the [toolchain] section of Anchor.toml, then install the pinned Solana release yourself.', ...sf.steps], commands: sf.commands, after: sf.after, source: sf.source },
    });
  }
  if (tc.anchor_version && tc.anchor_version !== pinned) {
    return result('anchor-toml', "Game's Anchor.toml", 'warn', `Anchor.toml asks for Anchor ${tc.anchor_version}, but this stack pins ${pinned}. That line can make anchor run avm install on its own.`, {
      found: tc.anchor_version,
      want: pinned,
      fix: { steps: ['Delete the anchor_version line from the [toolchain] section of Anchor.toml, and install the pinned Anchor yourself.'], commands: [], source: SOURCES.anchor },
    });
  }
  return result('anchor-toml', "Game's Anchor.toml", 'ok', 'Anchor.toml has no [toolchain] solana_version', {});
}

// ---------------------------------------------------------------------------------------------
// Traps: each entry in stack.json "traps" gets a detector by id. A trap without a detector is
// listed as "not checked automatically" so new traps are never silently skipped.

function edition2024Floor(trap) {
  const m = /older than (\d+\.\d+(?:\.\d+)?)/.exec((trap && trap.detect) || '');
  if (!m) return '1.85.0';
  return m[1].split('.').length === 2 ? `${m[1]}.0` : m[1];
}

export const TRAP_DETECTORS = Object.freeze({
  'brew-solana': (ctx) => {
    const { solana, sbf } = ctx;
    const real = (solana.realPath || solana.path || '').replace(/\\/g, '/');
    const fromBrew = /\/(Cellar|homebrew|linuxbrew)\//i.test(real);
    if (fromBrew) return { detected: true, evidence: `solana comes from Homebrew (${displayPath(real, ctx.sys.home)}).` };
    if (solana.found && !sbf.found) return { detected: true, evidence: 'solana is installed, but cargo-build-sbf is missing.' };
    if (!solana.found) return { detected: false, evidence: 'The Solana CLI is not installed, so this trap cannot happen yet.' };
    return { detected: false, evidence: 'solana is not from Homebrew, and cargo-build-sbf is present.' };
  },
  'stable-rust-1-79': (ctx, trap) => {
    const floor = edition2024Floor(trap);
    const shortFloor = floor.replace(/\.0$/, '');
    const hits = [];
    if (ctx.sbf.rustc && parseVersion(ctx.sbf.rustc) && compareVersions(ctx.sbf.rustc, floor) < 0) {
      hits.push(`cargo-build-sbf builds with Rust ${ctx.sbf.rustc} (platform-tools ${ctx.sbf.platformTools || 'unknown'}), which cannot read edition2024 crates (they need Rust ${shortFloor} or later).`);
    }
    // Only the platform-tools Rust: the host Rust is judged by the Rust check, because a game's
    // rust-toolchain.toml picks the host version, and installing Solana cannot change it.
    if (hits.length) return { detected: true, evidence: hits.join(' ') };
    if (!ctx.sbf.rustc) return { detected: null, evidence: 'Not checked: cargo-build-sbf did not report its Rust version.' };
    return { detected: false, evidence: `cargo-build-sbf builds with Rust ${ctx.sbf.rustc}, which is ${shortFloor} or later.` };
  },
  'avm-auto-solana': (ctx) => {
    const sys = ctx.sys;
    const avm = !!sys.which('avm') || sys.exists(joinPath(sys, sys.home, '.avm', 'bin'));
    if (!avm) return { detected: false, evidence: 'avm (the Anchor version manager) is not installed.' };
    if (!ctx.solana.found) return { detected: true, evidence: 'avm is installed but the Solana CLI is not on PATH. Running anchor now would make avm download and run a Solana installer of its own choosing.' };
    const pinned = ctx.stack.toolchain.solana.pinned;
    if (ctx.solana.version && pinned && ctx.solana.version !== pinned && !(ctx.stack.toolchain.solana.knownGood || []).includes(ctx.solana.version)) {
      return { detected: true, evidence: `avm is installed and the solana on PATH is ${ctx.solana.version}, not the pinned ${pinned}. avm may switch Solana versions when anchor runs.` };
    }
    return { detected: false, evidence: 'avm is installed and the pinned Solana CLI is on PATH.' };
  },
  'sbf-sbpf-rename': (ctx) => {
    const pt = ctx.stack.toolchain.platformTools || {};
    if (!ctx.sbf.found) return { detected: null, evidence: 'Not checked: cargo-build-sbf is not installed.' };
    const defaultName = targetNameFor(ctx.sbf.platformTools, ctx.stack);
    const knownGood = (ctx.stack.toolchain.solana.knownGood || []).includes(ctx.solana.version);
    if (defaultName && pt.targetName && defaultName !== pt.targetName && !knownGood) {
      return {
        detected: true,
        evidence: `Your Solana ${ctx.solana.version || '(unknown)'} ships platform-tools ${ctx.sbf.platformTools}, which names the build target "${defaultName}". The pinned Anchor builds for "${pt.targetName}" with platform-tools ${pt.expected}.`,
      };
    }
    if (!defaultName) return { detected: null, evidence: 'Not checked: cargo-build-sbf did not report its platform-tools version.' };
    return { detected: false, evidence: knownGood ? `Solana ${ctx.solana.version} is a known-good pair for the pinned Anchor.` : `Build target names match ("${defaultName}").` };
  },
  'anchor-toolchain-404': (ctx) => {
    if (!ctx.gameRoot) return { detected: false, evidence: 'No game folder here to check.' };
    const tc = (ctx.anchorToml && ctx.anchorToml.toolchain) || {};
    if (tc.solana_version) return { detected: true, evidence: `Anchor.toml sets [toolchain] solana_version = "${tc.solana_version}".` };
    return { detected: false, evidence: "The game's Anchor.toml has no [toolchain] solana_version." };
  },
});

export function checkTraps(ctx) {
  const traps = Array.isArray(ctx.stack.traps) ? ctx.stack.traps : [];
  return traps.map((trap) => {
    const detector = TRAP_DETECTORS[trap.id];
    let outcome;
    if (!detector) {
      outcome = { detected: null, evidence: `doctor has no automatic check for this one yet. Look for: ${trap.detect}` };
    } else {
      try {
        outcome = detector(ctx, trap);
      } catch (err) {
        outcome = { detected: null, evidence: `The check itself failed (${err.message}).` };
      }
    }
    const status = outcome.detected === true ? 'fail' : outcome.detected === false ? 'ok' : 'info';
    return { id: trap.id, status, detected: outcome.detected, evidence: outcome.evidence, detect: trap.detect, fix: trap.fix };
  });
}

// ---------------------------------------------------------------------------------------------
// Node path for the guard wrapper

export function recordNodePath(sys, nodeCheck) {
  const file = joinPath(sys, sys.home, ...NODE_PATH_FILE);
  if (nodeCheck && nodeCheck.status === 'fail') {
    return { file, path: sys.execPath, written: false, reason: 'This Node is too old for the guards, so its path was not saved.' };
  }
  try {
    sys.writeFile(file, `${sys.execPath}\n`);
    return { file, path: sys.execPath, written: true };
  } catch (err) {
    return { file, path: sys.execPath, written: false, reason: `Could not save it (${err.code || err.message}).` };
  }
}

// ---------------------------------------------------------------------------------------------
// The whole run

function chooseStack(sys, gameRoot, options) {
  if (options.stack) return { stack: options.stack, source: options.stackSource || 'given', file: null };
  if (gameRoot) {
    const file = joinPath(sys, gameRoot, '.solana-game', 'stack.json');
    const text = sys.readFile(file);
    if (text) {
      try {
        const stack = JSON.parse(text);
        if (stack && typeof stack.id === 'string') return { stack, source: 'game', file: displayPath(file, sys.home) };
      } catch {
        // fall back to the package stack below
      }
    }
  }
  const file = options.stackFile || STACK_FILE;
  return { stack: loadStack(file), source: 'package', file: displayPath(file, sys.home) };
}

/**
 * Run every check and return the report. Never throws for a broken machine; a broken stack
 * file comes back as a single failed check.
 */
export function runDoctor(options = {}) {
  const sys = options.sys || realSystem();
  const full = !!options.full;
  const gameRoot = findGameRoot(sys.cwd, { exists: sys.exists, platform: sys.platform });
  let chosen;
  try {
    chosen = chooseStack(sys, gameRoot, options);
  } catch (err) {
    const check = result('stack', 'Stack file', 'fail', err.message);
    return { ok: false, mode: full ? 'full' : 'quick', stack: null, platform: `${sys.platform}-${sys.arch}`, gameRoot, checks: [check], traps: [], nodePath: null, counts: { fail: 1, warn: 0 } };
  }
  const { stack } = chosen;
  const checks = [];
  const safe = (id, title, fn) => {
    try {
      return fn();
    } catch (err) {
      return result(id, title, 'warn', `doctor could not finish this check (${err.message}).`);
    }
  };

  const nodeCheck = safe('node', 'Node.js', () => checkNode(sys, stack));
  checks.push(nodeCheck);
  checks.push(safe('git', 'git', () => checkGit(sys, stack)));
  checks.push(safe('disk', 'Disk space', () => checkDisk(sys)));
  checks.push(safe('folder', 'Folder', () => checkFolder(sys, gameRoot)));
  if (sys.platform === 'win32') checks.push(safe('guards-shell', 'Guard shell', () => checkGuardShell(sys)));
  checks.push(safe('surfpool', 'Surfpool', () => checkSurfpool(sys, stack)));

  let traps = [];
  if (full) {
    const rust = checkRust(sys, stack);
    checks.push(rust.check);
    const solana = checkSolana(sys, stack);
    checks.push(solana.check);
    const sbf = checkCargoBuildSbf(sys, stack);
    checks.push(sbf.check);
    checks.push(safe('platform-tools', 'platform-tools', () => checkPlatformTools(sys, stack, sbf.facts)));
    checks.push(safe('anchor', 'Anchor CLI', () => checkAnchor(sys, stack, solana.facts)));
    const tomlText = gameRoot ? sys.readFile(joinPath(sys, gameRoot, 'Anchor.toml')) : null;
    const anchorToml = tomlText == null ? null : parseAnchorToml(tomlText);
    checks.push(safe('anchor-toml', "Game's Anchor.toml", () => checkAnchorToml(sys, stack, gameRoot, anchorToml)));
    traps = checkTraps({ sys, stack, solana: solana.facts, sbf: sbf.facts, rust: rust.facts, gameRoot, anchorToml });
  }

  const nodePath = recordNodePath(sys, nodeCheck);
  const all = [...checks, ...traps];
  const counts = { fail: all.filter((c) => c.status === 'fail').length, warn: all.filter((c) => c.status === 'warn').length };
  return {
    ok: counts.fail === 0,
    mode: full ? 'full' : 'quick',
    stack: { id: stack.id, source: chosen.source, file: chosen.file },
    platform: `${sys.platform}-${sys.arch}`,
    gameRoot: gameRoot ? displayPath(gameRoot, sys.home) : null,
    checks,
    traps,
    nodePath: { ...nodePath, file: displayPath(nodePath.file, sys.home) },
    counts,
  };
}

// ---------------------------------------------------------------------------------------------
// Text output

const LABELS = { ok: 'ok  ', warn: 'warn', fail: 'FAIL', info: 'note', skip: 'skip' };

function renderFix(fix, lines) {
  if (!fix) return;
  lines.push('        How to fix:');
  for (const step of fix.steps || []) lines.push(`          ${step}`);
  for (const cmd of fix.commands || []) lines.push(`          $ ${cmd}`);
  for (const note of fix.after || []) lines.push(`          ${note}`);
  if (fix.source) lines.push(`        Source: ${fix.source}`);
}

function stackLabel(stack) {
  if (!stack) return 'no stack file';
  if (stack.source === 'game') return `stack ${stack.id}, from this game's .solana-game/stack.json`;
  if (stack.source === 'package') return `stack ${stack.id}, from the package stack.json`;
  return `stack ${stack.id}`;
}

export function renderText(report) {
  const lines = [];
  const stackLine = stackLabel(report.stack);
  lines.push(`Solana game doctor: ${report.mode} check (${stackLine})`);
  if (report.gameRoot) lines.push(`Game folder: ${report.gameRoot}`);
  lines.push('');
  for (const c of report.checks) {
    lines.push(`  ${LABELS[c.status] || c.status}  ${c.detail}`);
    if (c.status === 'fail' || c.status === 'warn' || c.status === 'skip') renderFix(c.fix, lines);
  }
  if (report.traps.length) {
    lines.push('');
    lines.push('Known traps (from stack.json):');
    for (const t of report.traps) {
      lines.push(`  ${LABELS[t.status] || t.status}  ${t.id}: ${t.evidence}`);
      if (t.status === 'fail') lines.push(`        How to fix: ${t.fix}`);
    }
  }
  lines.push('');
  if (report.nodePath) {
    if (report.nodePath.written) {
      lines.push(`Saved the path to Node (${report.nodePath.path}) in ${report.nodePath.file}, so the safety guards can find Node. The file holds no secrets.`);
    } else {
      lines.push(`Did not save the path to Node in ${report.nodePath.file}: ${report.nodePath.reason}`);
    }
  }
  const { fail, warn } = report.counts;
  if (fail === 0) {
    const tail = report.mode === 'quick' ? ' Run it again with --full before you build the on-chain rules.' : '';
    lines.push(`${report.mode === 'quick' ? 'Quick' : 'Full'} check passed${warn ? ` with ${warn} warning${warn === 1 ? '' : 's'}` : ''}.${tail}`);
  } else {
    lines.push(`${fail} problem${fail === 1 ? '' : 's'} to fix${warn ? ` and ${warn} warning${warn === 1 ? '' : 's'}` : ''}. doctor installed nothing: run the commands above yourself, or ask Claude to run them after you say yes.`);
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------------
// Command line

const USAGE = `Usage: node doctor.mjs [--full] [--json]

Checks this computer for what a Solana game needs and prints exact fixes.
It installs nothing.

  --full   also check Rust, the Solana CLI, cargo-build-sbf, platform-tools, Anchor,
           the game's Anchor.toml and the known toolchain traps
  --json   print the report as JSON
`;

export function main(argv = process.argv.slice(2)) {
  let values;
  try {
    values = parseFlags(argv);
  } catch (err) {
    process.stderr.write(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  const report = runDoctor({ full: !!values.full });
  process.stdout.write(values.json ? `${JSON.stringify(report, null, 2)}\n` : renderText(report));
  return report.ok ? 0 : 1;
}

// --full, --json and --help only, parsed by hand: Node too old for the util module helper can still run this.
export function parseFlags(argv) {
  const values = { full: false, json: false, help: false };
  for (const arg of argv) {
    if (arg === '--full') values.full = true;
    else if (arg === '--json') values.json = true;
    else if (arg === '--help' || arg === '-h') values.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  return values;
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
