// Loaded into every guard process during the tests (NODE_OPTIONS=--import).
// Any attempt to open a network connection is written to
// $SOLANA_GAMES_NET_TRAP_LOG and refused, so the suite can prove the guards
// never touch the network. It does nothing else.
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { appendFileSync } from 'node:fs';

const log = process.env.SOLANA_GAMES_NET_TRAP_LOG;

function trip(what) {
  if (log) {
    try { appendFileSync(log, `${process.argv[1] || 'node'}: ${what}\n`); } catch { /* ignore */ }
  }
  throw new Error(`network call refused during guard tests: ${what}`);
}

const patches = [
  [net, ['connect', 'createConnection']],
  [tls, ['connect']],
  [http, ['request', 'get']],
  [https, ['request', 'get']],
  [dgram, ['createSocket']],
  [dns, ['lookup', 'resolve', 'resolve4', 'resolve6', 'resolveAny']],
];
for (const [mod, names] of patches) {
  for (const n of names) {
    try { mod[n] = () => trip(n); } catch { /* read-only in some versions */ }
  }
}
try { net.Socket.prototype.connect = function connect() { return trip('Socket.connect'); }; } catch { /* ignore */ }
globalThis.fetch = () => trip('fetch');
if (globalThis.WebSocket) globalThis.WebSocket = class { constructor() { trip('WebSocket'); } };
