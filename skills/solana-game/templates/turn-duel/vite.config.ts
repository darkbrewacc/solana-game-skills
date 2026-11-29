// Vite: the dev server and the production build.
//
//   npm run dev                  all three modes, practice first; binds 127.0.0.1 only
//   npm run build                a practice-only build (no chain or burner code in it)
//   vite build --mode local-chain   practice + local chain (Vite reserves the mode name "local")
//   vite build --mode devnet        practice + devnet (what npm run share builds)
//
// A build only contains the modes it is made for: the __MODE_*__ switches are replaced with
// true or false, and the bundler drops the code behind a false one. Production builds also get a
// content security policy in index.html: scripts, styles and images only from the game's own
// site, and network calls only to the game itself and its RPC.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, type Plugin } from 'vite';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEVNET_PUBLIC_RPC = 'https://api.devnet.solana.com';

type ModeName = 'practice' | 'local' | 'devnet';

interface BuildModes {
  readonly local: boolean;
  readonly devnet: boolean;
  readonly defaultMode: ModeName;
}

function buildModes(command: 'serve' | 'build', viteMode: string): BuildModes {
  if (command === 'serve') return { local: true, devnet: true, defaultMode: 'practice' };
  if (viteMode === 'local-chain') return { local: true, devnet: false, defaultMode: 'practice' };
  if (viteMode === 'devnet') return { local: false, devnet: true, defaultMode: 'devnet' };
  return { local: false, devnet: false, defaultMode: 'practice' };
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** The devnet RPC the build will talk to: the one in public/chain.devnet.json, else the public one. */
function devnetRpcOrigin(): string {
  const file = readJson(path.join(ROOT, 'public', 'chain.devnet.json')) as { rpcUrl?: unknown } | null;
  try {
    if (file && typeof file.rpcUrl === 'string') return new URL(file.rpcUrl).origin;
  } catch {
    // Fall back to the public devnet RPC; the page checks the file again before connecting.
  }
  return DEVNET_PUBLIC_RPC;
}

export function contentSecurityPolicy(modes: BuildModes, devnetOrigin: string): string {
  const connect = ["'self'"];
  // The local chain picks its ports at start, so any port on this computer's loopback names.
  if (modes.local) connect.push('http://127.0.0.1:*', 'http://localhost:*');
  if (modes.devnet) connect.push(devnetOrigin);
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** Fills the page title and description from game.config.json, and adds the CSP to builds. */
function gamePage(modes: BuildModes, command: 'serve' | 'build'): Plugin {
  let outDir = 'dist';
  return {
    name: 'turn-duel-page',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    // public/ is copied into every build; a build keeps only the chain files for modes it has.
    closeBundle() {
      if (command !== 'build') return;
      if (!modes.local) fs.rmSync(path.join(outDir, 'chain.local.json'), { force: true });
      if (!modes.devnet) fs.rmSync(path.join(outDir, 'chain.devnet.json'), { force: true });
    },
    transformIndexHtml(html) {
      const config = (readJson(path.join(ROOT, 'game.config.json')) ?? {}) as { name?: unknown; tagline?: unknown };
      const name = typeof config.name === 'string' && config.name.trim() ? config.name.trim() : 'Grid Duel';
      const tagline = typeof config.tagline === 'string' && config.tagline.trim() ? config.tagline.trim() : 'A two-player grid game.';
      const filled = html.replaceAll('%GAME_NAME%', escapeHtml(name)).replaceAll('%GAME_TAGLINE%', escapeHtml(tagline));
      if (command === 'serve') return filled;
      // Right after <meta charset>, before any script or style the page loads.
      const csp = `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(contentSecurityPolicy(modes, devnetRpcOrigin()))}" />`;
      return filled.replace(/(<meta charset="utf-8" \/>)/, `$1\n    ${csp}`);
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const modes = buildModes(command, mode);
  return {
    base: './',
    define: {
      // The generated client (src/generated/errors) reads process.env["NODE_ENV"], which browsers
      // do not have. Builds replace it in the code; the dev server sets it on globalThis first.
      'process.env.NODE_ENV': JSON.stringify(command === 'serve' ? 'development' : 'production'),
      __MODE_LOCAL__: JSON.stringify(modes.local),
      __MODE_DEVNET__: JSON.stringify(modes.devnet),
      __DEFAULT_MODE__: JSON.stringify(modes.defaultMode),
    },
    plugins: [gamePage(modes, command)],
    // Loopback only: the dev server is never reachable from the local network. localhost and
    // 127.0.0.1 both reach it, as two different origins (two burner players).
    server: { host: '127.0.0.1', port: 5173, strictPort: false },
    preview: { host: '127.0.0.1', port: 4173, strictPort: false },
    build: {
      target: 'es2022',
      // Phaser is one large module (about 1.3 MB minified); that is expected for a game.
      chunkSizeWarningLimit: 1600,
    },
  };
});
