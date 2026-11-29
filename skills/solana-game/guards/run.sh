#!/bin/sh
# solana-games guard runner. Usage: sh run.sh <guard>
#
# Claude Code pipes the hook's JSON into this script. It finds Node.js 22.20
# or newer and runs <guard>.mjs from this folder with the same input.
#
# If Node cannot run (missing, too old, or the guard crashed), it fails
# closed: input that looks sensitive (Solana CLI commands, key paths, mainnet,
# MCP write tools, key-shaped text, guard files) is blocked with exit code 2,
# and everything else goes through with exit code 0. For paste-guard, only
# key-shaped text and seed-phrase-like messages count as sensitive, so a
# missing Node never stops ordinary chat. done-guard and session-status are
# never blocking.
#
# Where it looks for node, in order:
#   1. PATH
#   2. common install folders: Volta, nvm, fnm, asdf, mise, nodenv, n,
#      Homebrew, /usr/local, /usr, MacPorts and snap
#   3. the path recorded in ~/.config/solana-games/node-path (one line)
#
# For tests only: SOLANA_GAMES_GUARD_NODE=none behaves as if no node exists.
# Guards make no network calls and need no packages.

# If someone runs this with zsh, make it behave like POSIX sh.
[ -n "${ZSH_VERSION:-}" ] && emulate sh 2>/dev/null

guard=${1:-}
case $guard in
  paste-guard|key-guard|mainnet-guard|rpc-key-guard|commit-guard|faucet-guard|guard-integrity|test-tamper-guard|supply-chain-guard) protective=1 ;;
  done-guard|session-status) protective=0 ;;
  *) protective=1 ;;
esac

# The fallback below needs grep and sed even when the hook's PATH is bare.
# Append the system folders (never prepend, never an empty entry).
for d in /usr/bin /bin; do
  case ":${PATH:-}:" in *":$d:"*) ;; *) PATH="${PATH:+$PATH:}$d" ;; esac
done
export PATH

input=$(cat)
# This script's folder, using shell builtins only.
case $0 in */*) here=${0%/*} ;; *) here=. ;; esac
dir=$(CDPATH='' cd -- "$here" 2>/dev/null && pwd -P)

node_ok() {
  [ -n "$1" ] || return 1
  [ -f "$1" ] && [ -x "$1" ] || return 1
  v=$("$1" --version 2>/dev/null) || return 1
  v=${v#v}
  major=${v%%.*}
  rest=${v#*.}
  minor=${rest%%.*}
  case $major in ''|*[!0-9]*) return 1 ;; esac
  case $minor in ''|*[!0-9]*) return 1 ;; esac
  [ "$major" -gt 22 ] && return 0
  [ "$major" -eq 22 ] && [ "$minor" -ge 20 ] && return 0
  return 1
}

find_node() {
  [ "${SOLANA_GAMES_GUARD_NODE:-}" = "none" ] && return 1
  c=$(command -v node 2>/dev/null)
  if node_ok "$c"; then printf '%s\n' "$c"; return 0; fi
  h=${HOME:-/nonexistent}
  for c in \
    "$h/.volta/bin/node" \
    "${NVM_DIR:-$h/.nvm}"/versions/node/*/bin/node \
    "$h/.nvm/versions/node"/*/bin/node \
    "${FNM_DIR:-$h/.local/share/fnm}/aliases/default/bin/node" \
    "${FNM_DIR:-$h/.local/share/fnm}"/node-versions/*/installation/bin/node \
    "$h/Library/Application Support/fnm/aliases/default/bin/node" \
    "$h/Library/Application Support/fnm/node-versions"/*/installation/bin/node \
    "$h/.fnm/aliases/default/bin/node" \
    "$h/.fnm/node-versions"/*/installation/bin/node \
    "$h/.asdf/shims/node" \
    "$h/.local/share/mise/shims/node" \
    "$h/.local/share/mise/installs/node"/*/bin/node \
    "$h/.nodenv/shims/node" \
    "${N_PREFIX:-$h/n}/bin/node" \
    "$h/.local/bin/node" \
    "$h/bin/node" \
    /opt/homebrew/bin/node \
    /opt/homebrew/opt/node/bin/node \
    /opt/homebrew/opt/node@24/bin/node \
    /opt/homebrew/opt/node@22/bin/node \
    /home/linuxbrew/.linuxbrew/bin/node \
    /usr/local/bin/node \
    /usr/bin/node \
    /opt/local/bin/node \
    /snap/bin/node
  do
    if node_ok "$c"; then printf '%s\n' "$c"; return 0; fi
  done
  f="$h/.config/solana-games/node-path"
  if [ -f "$f" ]; then
    c=''
    IFS= read -r c < "$f" || [ -n "$c" ]
    c=${c%"$(printf '\r')"}
    if node_ok "$c"; then printf '%s\n' "$c"; return 0; fi
  fi
  return 1
}

# The same patterns as lib/sensitive.mjs (the tests check they agree).
NOISE='"(transcript_path|cwd|session_id|permission_mode|hook_event_name|prompt_id|scratchpad_dir|agent_id|agent_type|effort|session_title|model|tool_use_id|source|stop_hook_active|_feedback|_feedbackTool|_model)"[[:space:]]*:[[:space:]]*("([^"\\]|\\.)*"|true|false|null)'
SHELL_TOOL='"tool_name"[[:space:]]*:[[:space:]]*"(Bash|Monitor|PowerShell)"'
SHELL_NOISE='"(title|description)"[[:space:]]*:[[:space:]]*("([^"\\]|\\.)*"|true|false|null)'
CLI_RE='(^|[^A-Za-z0-9_./@-])(solana|solana-keygen|spl-token|anchor|sugar|metaboss|mplx)([[:space:]"'"'"';|&)]|\\[nrt]|$)'
TOOL_RE='\.keys/|id\.json|keypair|\.config/solana|\.env\.production|mainnet|sendtransaction|sendbundle|heliuswrite|faucet\.solana\.com|private key|seed phrase|recovery phrase|secret key|mnemonic|\.claude/settings|\.claude/(skills|commands|agents)|\.githooks|scripts/guard|scripts/mainnet|scripts/(check|scan)\.mjs|tests/security|security\.rs|\.security\.(test|spec)\.|security\.(test|spec)\.|\.solana-game/(lock|last-check)|solana-games/node-path|@solana/web3\.js|@coral-xyz/anchor|@anchor-lang/core|solana-bankrun|kit-plugin-(payer|airdrop)|@solana/kit-plugins|@solana/(client|react-hooks)|bolt-(lang|cli|sdk)|gum-react-sdk|ephemeral-rollups-sdk|create-solana-dapp|brew[[:space:]]+install[[:space:]]+solana|api[-_]?key='
SECRETS_RE='private key|seed phrase|recovery phrase|secret key|mnemonic'
KEYSHAPE_RE='\[([[:space:]]|\\[nrt])*[0-9]{1,3}(([[:space:]]|\\[nrt])*,([[:space:]]|\\[nrt])*[0-9]{1,3}){31,}|[1-9A-HJ-NP-Za-km-z]{80,}|[0-9a-fA-F]{128}|([0-9]{1,3}([[:space:]]|\\[nrt])+){31,}[0-9]{1,3}|((0x)?[0-9a-fA-F]{2}[,: ]+){31,}(0x)?[0-9a-fA-F]{2}|(\\+x[0-9a-fA-F]{2}){32,}'
TWELVE_RE='([a-z]{3,8}[[:space:],]+){11,}[a-z]{3,8}'

looks_sensitive() {
  # Without grep there is no way to tell, so count everything as sensitive.
  command -v grep >/dev/null 2>&1 || return 0
  if command -v sed >/dev/null 2>&1; then
    text=$(printf '%s' "$input" | sed -E "s/$NOISE//g")
    if printf '%s' "$input" | grep -Eq "$SHELL_TOOL"; then text=$(printf '%s' "$text" | sed -E "s/$SHELL_NOISE//g"); fi
  else
    text=$input
  fi
  if [ "$guard" = "paste-guard" ]; then
    printf '%s' "$text" | grep -Eq "$KEYSHAPE_RE" && return 0
    printf '%s' "$text" | grep -Eiq "$SECRETS_RE" && return 0
    printf '%s' "$text" | grep -Eq "$TWELVE_RE" && return 0
    return 1
  fi
  printf '%s' "$text" | grep -Eiq "$TOOL_RE" && return 0
  printf '%s' "$text" | grep -Eiq "$CLI_RE" && return 0
  printf '%s' "$text" | grep -Eq "$KEYSHAPE_RE" && return 0
  return 1
}

why=nonode
case $guard in ''|*[!a-z-]*) name_ok=0 ;; *) name_ok=1 ;; esac
node_bin=$(find_node)
if [ "$name_ok" = 1 ] && [ -n "$node_bin" ] && [ -n "$dir" ] && [ -f "$dir/$guard.mjs" ]; then
  printf '%s' "$input" | "$node_bin" "$dir/$guard.mjs"
  rc=$?
  case $rc in 0|2) exit "$rc" ;; esac
  why=crashed
fi

if [ "$protective" = 1 ] && looks_sensitive; then
  if [ "$why" = nonode ]; then
    problem="needs Node.js 22.20 or newer and could not find it"
    fix="Install Node.js 22.20 or newer from nodejs.org. If it is already installed, run the solana-games doctor once in your own terminal so the guards can find it."
  else
    problem="could not run (it stopped with an error)"
    fix="Ask the human to run the doctor script, or to report the problem."
  fi
  if [ "$guard" = "paste-guard" ]; then
    printf '%s\n' "Your message was held back by solana-games (paste-guard): it may contain a private key or seed phrase, and the check that would confirm this $problem. Never paste keys or seed phrases into chat. If this was a false alarm: $fix" >&2
  else
    printf '%s\n' "Blocked by solana-games ($guard): this safety check $problem, so anything touching Solana keys, wallets, mainnet or the game's safety files is blocked until it can run. $fix" >&2
  fi
  exit 2
fi
exit 0
