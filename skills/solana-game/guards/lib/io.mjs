// Hook input and output. Formats follow the Claude Code hooks reference
// (code.claude.com/docs/en/hooks, checked 2026-11-30):
//   PreToolUse deny     exit 2 + reason on stderr, plus JSON
//                       hookSpecificOutput.permissionDecision "deny" (its reason wins)
//   PreSkillShellCommand the same input shape and the same deny format as
//                       PreToolUse (tool_name Bash or PowerShell, tool_input.command)
//   UserPromptSubmit    exit 2 + stderr, plus JSON decision "block" + reason and
//                       hookSpecificOutput.suppressOriginalPrompt (keeps the pasted
//                       text out of the block message)
//   Stop                JSON decision "block" + reason, exit 0
//   SessionStart        JSON hookSpecificOutput.additionalContext, exit 0
// These guards never use "ask": anything that must hold is a deny.
import { readSync } from 'node:fs';
import { isatty } from 'node:tty';
import { homeDir } from './fsutil.mjs';
import { looksSensitive } from './sensitive.mjs';

const MAX_INPUT_BYTES = 64 * 1024 * 1024;
const STALL_MS = 5000;

// Reads all of standard input (fd 0) synchronously, however large it is.
// It never touches process.stdin: creating that stream switches a pipe to
// non-blocking mode, and a plain readFileSync(0) then fails with EAGAIN as
// soon as the pipe holds more than one buffer (about 64 KB). That failure
// used to be swallowed, so a big enough tool call reached the guards as
// empty input and was let through. Any problem here throws instead.
export function readStdinBytes(fd = 0, { maxBytes = MAX_INPUT_BYTES, stallMs = STALL_MS } = {}) {
  const chunks = [];
  const buf = Buffer.allocUnsafe(64 * 1024);
  const nap = new Int32Array(new SharedArrayBuffer(4));
  let total = 0;
  let idle = 0;
  for (;;) {
    let n;
    try {
      n = readSync(fd, buf, 0, buf.length, null);
    } catch (err) {
      const code = err && err.code;
      if (code === 'EAGAIN' || code === 'EWOULDBLOCK' || code === 'EINTR') {
        if (idle >= stallMs) throw new Error('the hook input stopped arriving before it was complete');
        Atomics.wait(nap, 0, 0, 2);
        idle += 2;
        continue;
      }
      if (code === 'EOF') break;
      throw err;
    }
    if (n === 0) break;
    idle = 0;
    total += n;
    if (total > maxBytes) throw new Error(`the hook input is larger than ${maxBytes / (1024 * 1024)} MB`);
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks, total);
}

export function readStdinText() {
  return readStdinBytes(0).toString('utf8');
}

export function parseHookInput(raw) {
  if (!raw || !raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

function out(stream, text) {
  try { stream.write(text); } catch { /* ignore */ }
}

export function denyTool(guard, reason) {
  const msg = `Blocked by solana-games (${guard}): ${reason}`;
  out(process.stdout, `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: msg } })}\n`);
  out(process.stderr, `${msg}\n`);
  return 2;
}

export function blockPrompt(guard, reason) {
  const msg = `Your message was not sent (solana-games ${guard}). ${reason}`;
  out(process.stdout, `${JSON.stringify({ decision: 'block', reason: msg, hookSpecificOutput: { hookEventName: 'UserPromptSubmit', suppressOriginalPrompt: true } })}\n`);
  out(process.stderr, `${msg}\n`);
  return 2;
}

export function blockStop(guard, reason) {
  out(process.stdout, `${JSON.stringify({ decision: 'block', reason: `solana-games (${guard}): ${reason}` })}\n`);
  return 0;
}

export function addContext(event, text) {
  out(process.stdout, `${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } })}\n`);
  return 0;
}

export function debug(...args) {
  if (process.env.SOLANA_GAMES_GUARD_DEBUG) out(process.stderr, `[solana-games debug] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`);
}

const TOOL_EVENTS = new Set(['PreToolUse', 'PreSkillShellCommand']);

// What run.sh says it passed on (its byte count), or null when the guard was
// started some other way.
function expectedBytes() {
  const v = process.env.SOLANA_GAMES_HOOK_INPUT_BYTES;
  return typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null;
}

// Runs one guard: reads the hook JSON from stdin, calls `handler(ctx)`, and
// turns an internal error into a fail-closed deny when the input looks
// sensitive (and a quiet allow otherwise). A protective guard that cannot
// read its input at all denies outright, because it cannot tell what the
// request was.
export async function runGuard(guard, handler, { protective = true } = {}) {
  // Hooks always pipe JSON in (run.sh says so with SOLANA_GAMES_RUN_SH). A
  // terminal (a person running the file) or the Node test runner (which picks
  // up test-tamper-guard.mjs by its name) has no hook input, so there is
  // nothing to check and no reason to wait.
  if (!process.env.SOLANA_GAMES_RUN_SH && (process.env.NODE_TEST_CONTEXT || isatty(0))) {
    if (isatty(0)) out(process.stderr, `${guard} is a Claude Code hook: it reads the hook's JSON on stdin (see run.sh).\n`);
    process.exitCode = 0;
    return;
  }
  let raw = '';
  let readProblem = null;
  try {
    const bytes = readStdinBytes(0);
    raw = bytes.toString('utf8');
    const want = expectedBytes();
    if (want !== null && want !== bytes.length) readProblem = `only ${bytes.length} of ${want} bytes arrived`;
  } catch (err) {
    readProblem = String((err && err.message) || err);
  }
  if (!readProblem && !raw.trim()) readProblem = 'the hook input was empty';
  if (readProblem) {
    debug(readProblem);
    if (!protective) { process.exitCode = 0; return; }
    const why = `This safety check could not read the request from Claude Code (${readProblem}), so it was blocked to be safe. Try again; if it keeps happening, ask the human to report it (set SOLANA_GAMES_GUARD_DEBUG=1 to see more).`;
    process.exitCode = guard === 'paste-guard' ? blockPrompt(guard, why) : denyTool(guard, why);
    return;
  }
  const input = parseHookInput(raw);
  let code = 0;
  try {
    if (input === null) throw new Error('hook input was not a JSON object');
    const event = typeof input.hook_event_name === 'string' ? input.hook_event_name : '';
    if (protective && TOOL_EVENTS.has(event) && (typeof input.tool_name !== 'string' || !input.tool_name)) throw new Error(`${event} input without a tool_name`);
    if (protective && event === 'UserPromptSubmit' && typeof input.prompt !== 'string') throw new Error('UserPromptSubmit input without a prompt');
    const ctx = {
      guard,
      raw,
      input,
      event,
      toolName: typeof input.tool_name === 'string' ? input.tool_name : '',
      toolInput: input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {},
      cwd: typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd(),
      home: homeDir(),
      deny: (reason) => denyTool(guard, reason),
      block: (reason) => blockPrompt(guard, reason),
    };
    code = (await handler(ctx)) ?? 0;
  } catch (err) {
    debug(String((err && err.stack) || err));
    if (!protective) code = 0;
    else if (looksSensitive(raw, guard)) {
      const why = 'The safety check hit an internal error, so this was blocked to be safe: it mentions Solana keys, wallets, mainnet or the game\'s safety files. Try again with a simpler command, or ask the human to report it (set SOLANA_GAMES_GUARD_DEBUG=1 to see the error).';
      code = input && input.hook_event_name === 'UserPromptSubmit' ? blockPrompt(guard, why) : denyTool(guard, why);
    } else code = 0;
  }
  process.exitCode = code;
}
