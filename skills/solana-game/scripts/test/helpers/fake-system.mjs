// A pretend computer for doctor tests: commands return canned output, files live in a map.

/**
 * @param {object} opts
 * @param {Record<string, string|{stdout?: string, stderr?: string, ok?: boolean, code?: number}>} [opts.commands]
 *   keyed by "cmd arg1 arg2"; a missing key means the program is not installed
 */
export function fakeSystem({
  platform = 'darwin',
  arch = 'arm64',
  home = '/Users/player',
  cwd = '/Users/player/work',
  env = {},
  nodeVersion = '24.21.0',
  execPath = '/usr/local/bin/node',
  commands = {},
  which = {},
  realpaths = {},
  files = {},
  dirs = [],
  freeGB = 50,
} = {}) {
  const written = {};
  const knownPaths = new Set([...Object.keys(files), ...dirs]);
  const exists = (p) => {
    if (knownPaths.has(p)) return true;
    for (const known of knownPaths) if (known.startsWith(`${p}/`)) return true;
    return false;
  };
  return {
    platform,
    arch,
    env,
    home,
    cwd,
    nodeVersion,
    execPath,
    written,
    which: (cmd) => (cmd in which ? which[cmd] : null),
    run: (cmd, args = []) => {
      const out = commands[[cmd, ...args].join(' ')];
      if (out === undefined) return { ok: false, code: null, stdout: '', stderr: '', error: 'ENOENT' };
      if (typeof out === 'string') return { ok: true, code: 0, stdout: out, stderr: '' };
      return { ok: true, code: 0, stdout: '', stderr: '', ...out };
    },
    exists,
    realpath: (p) => (p in realpaths ? realpaths[p] : p),
    readFile: (p) => (p in files ? files[p] : null),
    writeFile: (p, text) => {
      written[p] = text;
    },
    freeBytes: () => (freeGB == null ? null : freeGB * 1e9),
  };
}

// Real output captured from tools, trimmed to the lines doctor reads.
export const OUT = {
  git: 'git version 2.54.0 (Apple Git-157)\n',
  gitWindows: 'git version 2.47.1.windows.2\n',
  solana210: 'solana-cli 2.1.0 (src:c1080de4; feat:3176011155, client:Agave)\n',
  solana422: 'solana-cli 4.2.2 (src:c9c6f328; feat:21b0d33a, client:Agave)\n',
  solana442: 'solana-cli 4.4.2 (src:00000000; feat:00000000, client:Agave)\n',
  sbf210: 'solana-cargo-build-sbf 2.1.0\nplatform-tools v1.43\nrustc 1.79.0\n',
  sbf422: 'cargo-build-sbf 4.1.0\nplatform-tools v1.54\nrustc 1.89.0\n',
  anchor0311: 'anchor-cli 0.31.1\n',
  anchor122: 'anchor-cli 1.2.2\n',
  surfpool180: 'surfpool 1.8.0\n',
  surfpoolHelp: [
    'Start a local Solana network',
    '',
    'Usage: surfpool start [OPTIONS]',
    '',
    'Options:',
    '  -p, --port <PORT>',
    '  -w, --ws-port <PORT>',
    '      --offline',
    '      --no-tui',
    '',
  ].join('\n'),
  surfpoolOldHelp: ['Usage: surfpool start [OPTIONS]', '', 'Options:', '  -p, --port <PORT>', '  -w, --ws-port <PORT>', '      --no-tui', ''].join('\n'),
  rustc: 'rustc 1.98.1 (48a229cea 2026-09-01)\n',
  cargo: 'cargo 1.98.1 (797e8a9bc 2026-08-05)\n',
  rustupList: 'stable-aarch64-apple-darwin (default)\n1.89.0-aarch64-apple-darwin\n',
  rustupListNoPin: 'stable-aarch64-apple-darwin (default)\n',
  targets157: 'bpfeb-unknown-none\nbpfel-unknown-none\nsbf-solana-solana\nsbpf-solana-solana\nsbpfv3-solana-solana\n',
  targets143: 'bpfeb-unknown-none\nsbf-solana-solana\n',
};

/** The commands of a machine set up exactly as the stack pins (macOS, Apple silicon). */
export function pinnedMachineCommands(home = '/Users/player') {
  return {
    'git --version': OUT.git,
    'surfpool --version': OUT.surfpool180,
    'surfpool start --help': OUT.surfpoolHelp,
    'rustc --version': OUT.rustc,
    'cargo --version': OUT.cargo,
    'rustup toolchain list': OUT.rustupList,
    'solana --version': OUT.solana422,
    'cargo-build-sbf --version': OUT.sbf422,
    'anchor --version': OUT.anchor122,
    [`${home}/.cache/solana/v1.57/platform-tools/rust/bin/rustc --print target-list`]: OUT.targets157,
  };
}

export function pinnedMachineWhich(home = '/Users/player') {
  return {
    git: '/usr/bin/git',
    surfpool: `${home}/.local/bin/surfpool`,
    rustc: `${home}/.cargo/bin/rustc`,
    cargo: `${home}/.cargo/bin/cargo`,
    rustup: `${home}/.cargo/bin/rustup`,
    solana: `${home}/.local/share/solana/install/active_release/bin/solana`,
    'cargo-build-sbf': `${home}/.local/share/solana/install/active_release/bin/cargo-build-sbf`,
    'agave-install': `${home}/.local/share/solana/install/active_release/bin/agave-install`,
    anchor: `${home}/.cargo/bin/anchor`,
    avm: `${home}/.cargo/bin/avm`,
  };
}
