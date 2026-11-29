// paste-guard (UserPromptSubmit)
// Stops a message before it reaches Claude when it contains a Solana private
// key (a verified 64-byte keypair as a number array, base58, hex or base64),
// a seed phrase with a valid BIP39 checksum, or a PEM private key.
// Pasted addresses and signatures pass, because only real keypairs verify.
// An RPC URL with an API key is let through with a note to Claude about
// where such URLs must never go.
import { runGuard, addContext } from './lib/io.mjs';
import { findSecrets } from './lib/keys.mjs';
import { findKeyedRpcUrls } from './lib/rpc.mjs';

const listOf = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0]);

runGuard('paste-guard', (ctx) => {
  const prompt = typeof ctx.input.prompt === 'string' ? ctx.input.prompt : '';
  if (!prompt) return 0;
  const kinds = findSecrets(prompt);
  if (kinds.length) {
    return ctx.block(
      `It contains ${listOf(kinds)}. Claude never needs your private keys or seed phrases, and chat messages are stored, so keys must never go in them. ` +
        'If this key or phrase holds real funds, treat it as exposed and move the funds to a new wallet you create yourself. ' +
        '(Claude Code may still keep a local copy of what you typed in its history files.) ' +
        'Game keys live in files: run `npm run keys -- new` in the game folder, and only ever share the file path.',
    );
  }
  const keyed = findKeyedRpcUrls(prompt);
  if (keyed.length) {
    return addContext(
      'UserPromptSubmit',
      `solana-games: the user's message contains an RPC URL with an API key (${keyed[0].host}). Never put it in client code, in public env vars (VITE_, NEXT_PUBLIC_, EXPO_PUBLIC_, PUBLIC_) or in a commit. Suggest the human stores it with \`node scripts/secret-set.mjs\` (a hidden prompt) and that it stays on a server or RPC proxy.`,
    );
  }
  return 0;
});
