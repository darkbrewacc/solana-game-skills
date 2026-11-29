// A forgiving POSIX-ish shell lexer and parser for the guards. It never runs
// anything and never throws on odd input: it turns a command string into
// lists, pipelines and simple commands, keeping quoting so the analyzer can
// expand variables and command substitutions without guessing.

const CONTROL_OPS = [';;&', ';;', ';&', '&&', '||', '|&', ';', '&', '|', '(', ')'];
const REDIR_OPS = ['<<<', '<<-', '&>>', '<<', '<>', '<&', '>>', '>&', '>|', '&>', '<', '>'];
const ALL_OPS = [...CONTROL_OPS, ...REDIR_OPS].sort((a, b) => b.length - a.length);
const REDIR_SET = new Set(REDIR_OPS);

function matchOp(src, i) {
  for (const op of ALL_OPS) if (src.startsWith(op, i)) return op;
  return null;
}

function skipDouble(src, i) {
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '"') return i + 1;
    if (c === '$' && src[i + 1] === '(') { i = matchParen(src, i + 2) + 1; continue; }
    if (c === '`') { i = findBacktickEnd(src, i + 1) + 1; continue; }
    i++;
  }
  return n;
}

function findBacktickEnd(src, i) {
  const n = src.length;
  while (i < n) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === '`') return i;
    i++;
  }
  return n;
}

// Index of the ')' that closes a '(' just before `start`.
export function matchParen(src, start) {
  let depth = 1;
  let i = start;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === "'") { const j = src.indexOf("'", i + 1); i = j === -1 ? n : j + 1; continue; }
    if (c === '"') { i = skipDouble(src, i + 1); continue; }
    if (c === '`') { i = findBacktickEnd(src, i + 1) + 1; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
    i++;
  }
  return n;
}

function matchDoubleParen(src, start) {
  let depth = 2;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') { depth--; if (depth === 0) return i - 1; }
  }
  return src.length;
}

function matchBrace(src, start) {
  let depth = 1;
  let i = start;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === "'") { const j = src.indexOf("'", i + 1); i = j === -1 ? n : j + 1; continue; }
    if (c === '"') { i = skipDouble(src, i + 1); continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return i; }
    i++;
  }
  return n;
}

function decodeAnsi(src, start) {
  // $'...' quoting: returns [text, index after the closing quote]
  let out = '';
  let i = start;
  const n = src.length;
  while (i < n && src[i] !== "'") {
    const c = src[i];
    if (c !== '\\' || i + 1 >= n) { out += c; i++; continue; }
    const e = src[i + 1];
    i += 2;
    const simple = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
    if (e in simple) { out += simple[e]; continue; }
    if (/[0-7]/.test(e)) {
      let digits = e;
      while (digits.length < 3 && /[0-7]/.test(src[i] || '')) digits += src[i++];
      out += String.fromCharCode(parseInt(digits, 8) & 0xff);
      continue;
    }
    if (e === 'x') {
      let hex = '';
      while (hex.length < 2 && /[0-9a-fA-F]/.test(src[i] || '')) hex += src[i++];
      out += hex ? String.fromCharCode(parseInt(hex, 16)) : '\\x';
      continue;
    }
    if (e === 'u' || e === 'U') {
      const max = e === 'u' ? 4 : 8;
      let hex = '';
      while (hex.length < max && /[0-9a-fA-F]/.test(src[i] || '')) hex += src[i++];
      try { out += hex ? String.fromCodePoint(parseInt(hex, 16)) : `\\${e}`; } catch { out += ''; }
      continue;
    }
    if (e === 'c' && i < n) { out += String.fromCharCode(src[i++].charCodeAt(0) & 0x1f); continue; }
    out += `\\${e}`;
  }
  return [out, i + 1];
}

function parseBraceVar(s, q) {
  if (s.length > 1 && s.startsWith('#')) return { k: 'var', name: s.slice(1), mod: 'len', q };
  if (s.startsWith('!')) return { k: 'var', name: s.slice(1), mod: 'indirect', q };
  const m = s.match(/^([A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!-])([\s\S]*)$/);
  if (!m) return { k: 'var', name: s, mod: 'bad', q };
  const name = m[1];
  const rest = m[2];
  if (!rest) return { k: 'var', name, q };
  let mm;
  if ((mm = rest.match(/^(:?[-=+?])([\s\S]*)$/))) return { k: 'var', name, mod: mm[1], arg: mm[2], q };
  if ((mm = rest.match(/^(##?|%%?)([\s\S]*)$/))) return { k: 'var', name, mod: mm[1], arg: mm[2], q };
  if ((mm = rest.match(/^\/(\/|#|%)?([^/]*)(?:\/([\s\S]*))?$/))) return { k: 'var', name, mod: `/${mm[1] || ''}`, arg: mm[2], rep: mm[3] ?? '', q };
  if ((mm = rest.match(/^:\s*(-?\d+)(?::\s*(-?\d+))?$/))) return { k: 'var', name, mod: 'slice', off: Number(mm[1]), len: mm[2] === undefined ? undefined : Number(mm[2]), q };
  if ((mm = rest.match(/^(\^\^|,,|\^|,)$/))) return { k: 'var', name, mod: mm[1], q };
  return { k: 'var', name, mod: 'bad', q };
}

// Lex a command string into tokens:
//   { t: 'word', parts }            parts: lit/var/sub/arith/proc
//   { t: 'op', v }                  control operators
//   { t: 'redir', v, fd, target, heredoc }
//   { t: 'nl' }
export function lex(input) {
  const src = String(input ?? '');
  const n = src.length;
  const toks = [];
  const heredocQueue = [];
  let parts = null;
  let pendingTarget = null;
  let i = 0;

  const lit = (v, q) => {
    if (!parts) parts = [];
    const last = parts[parts.length - 1];
    if (last && last.k === 'lit' && last.q === q) last.v += v;
    else parts.push({ k: 'lit', v, q });
  };
  const push = (part) => {
    if (!parts) parts = [];
    parts.push(part);
  };
  const endWord = () => {
    if (!parts) return;
    const tok = { t: 'word', parts };
    parts = null;
    if (pendingTarget) {
      const r = pendingTarget;
      pendingTarget = null;
      r.target = tok;
      if (r.v === '<<' || r.v === '<<-') {
        const quoted = tok.parts.some((p) => p.q > 0);
        const delim = tok.parts.map((p) => (p.k === 'lit' ? p.v : '')).join('');
        heredocQueue.push({ r, delim, strip: r.v === '<<-', expand: !quoted });
      }
      return;
    }
    toks.push(tok);
  };
  const readHeredocs = (pos) => {
    while (heredocQueue.length) {
      const h = heredocQueue.shift();
      const body = [];
      while (pos < n) {
        let end = src.indexOf('\n', pos);
        if (end === -1) end = n;
        const line = src.slice(pos, end).replace(/\r$/, '');
        pos = end + 1;
        const cmp = h.strip ? line.replace(/^\t+/, '') : line;
        if (cmp === h.delim) break;
        body.push(cmp);
      }
      h.r.heredoc = { body: body.length ? `${body.join('\n')}\n` : '', expand: h.expand };
    }
    return Math.min(pos, n);
  };

  const readDollar = (j, q) => {
    const nx = src[j + 1];
    if (nx === '(' && src[j + 2] === '(') {
      const end = matchDoubleParen(src, j + 3);
      push({ k: 'arith', src: src.slice(j + 3, end), q });
      return end + 2;
    }
    if (nx === '(') {
      const end = matchParen(src, j + 2);
      push({ k: 'sub', src: src.slice(j + 2, end), q });
      return end + 1;
    }
    if (nx === '{') {
      const end = matchBrace(src, j + 2);
      push(parseBraceVar(src.slice(j + 2, end), q));
      return end + 1;
    }
    if (nx && /[A-Za-z_]/.test(nx)) {
      let k = j + 1;
      while (k < n && /[A-Za-z0-9_]/.test(src[k])) k++;
      push({ k: 'var', name: src.slice(j + 1, k), q });
      return k;
    }
    if (nx && /[0-9@*#?$!-]/.test(nx)) {
      push({ k: 'var', name: nx, q });
      return j + 2;
    }
    lit('$', q);
    return j + 1;
  };
  const readBacktick = (j, q) => {
    const end = findBacktickEnd(src, j + 1);
    const inner = src.slice(j + 1, end).replace(/\\([`$\\])/g, '$1');
    push({ k: 'sub', src: inner, q });
    return end + 1;
  };
  // Inside "...": returns the index after the closing quote.
  const readDouble = (j) => {
    let buf = '';
    const flush = () => { if (buf) { lit(buf, 2); buf = ''; } };
    if (!parts) parts = [];
    let sawAny = false;
    while (j < n && src[j] !== '"') {
      const d = src[j];
      if (d === '\\' && j + 1 < n) {
        const e = src[j + 1];
        if (e === '\n') { j += 2; continue; }
        if ('$`"\\'.includes(e)) { buf += e; j += 2; continue; }
        buf += '\\'; j++; continue;
      }
      if (d === '$') { flush(); sawAny = true; j = readDollar(j, 2); continue; }
      if (d === '`') { flush(); sawAny = true; j = readBacktick(j, 2); continue; }
      buf += d; j++;
    }
    if (buf || !sawAny) lit(buf, 2);
    return j + 1;
  };

  while (i < n) {
    const c = src[i];
    if (c === '\\') {
      if (src[i + 1] === '\n') { i += 2; continue; }
      if (i + 1 < n) { lit(src[i + 1], 1); i += 2; continue; }
      lit('\\', 0); i++; continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { endWord(); i++; continue; }
    if (c === '\n') {
      endWord();
      pendingTarget = null;
      toks.push({ t: 'nl' });
      i++;
      if (heredocQueue.length) i = readHeredocs(i);
      continue;
    }
    if (c === '#' && !parts) { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === "'") {
      const j = src.indexOf("'", i + 1);
      const end = j === -1 ? n : j;
      lit(src.slice(i + 1, end), 1);
      i = end + 1;
      continue;
    }
    if (c === '"') { i = readDouble(i + 1); continue; }
    if (c === '$' && src[i + 1] === "'") { const [txt, j] = decodeAnsi(src, i + 2); lit(txt, 1); i = j; continue; }
    if (c === '$' && src[i + 1] === '"') { i = readDouble(i + 2); continue; }
    if (c === '$') { i = readDollar(i, 0); continue; }
    if (c === '`') { i = readBacktick(i, 0); continue; }
    if ((c === '<' || c === '>') && src[i + 1] === '(' && !parts) {
      const end = matchParen(src, i + 2);
      push({ k: 'proc', src: src.slice(i + 2, end), dir: c, q: 0 });
      i = end + 1;
      continue;
    }
    const op = matchOp(src, i);
    if (op) {
      let fd = null;
      if ((op[0] === '<' || op[0] === '>') && parts && parts.length === 1 && parts[0].k === 'lit' && parts[0].q === 0 && /^\d{1,3}$/.test(parts[0].v)) {
        fd = Number(parts[0].v);
        parts = null;
      }
      endWord();
      if (REDIR_SET.has(op)) {
        const r = { t: 'redir', v: op, fd, target: null, heredoc: null };
        toks.push(r);
        pendingTarget = r;
      } else {
        pendingTarget = null;
        toks.push({ t: 'op', v: op });
      }
      i += op.length;
      continue;
    }
    lit(c, 0);
    i++;
  }
  endWord();
  for (const h of heredocQueue) h.r.heredoc = { body: '', expand: h.expand };
  return toks;
}

// Lex text as if it were inside double quotes (heredoc bodies, ${x:-default}),
// except that '"' is an ordinary character.
export function lexDoubleQuoted(text) {
  return lexDq(String(text ?? ''));
}

function lexDq(src) {
  const n = src.length;
  const parts = [];
  let buf = '';
  const flush = () => { if (buf) { parts.push({ k: 'lit', v: buf, q: 2 }); buf = ''; } };
  let j = 0;
  while (j < n) {
    const d = src[j];
    if (d === '\\' && j + 1 < n) {
      const e = src[j + 1];
      if (e === '\n') { j += 2; continue; }
      if ('$`\\'.includes(e)) { buf += e; j += 2; continue; }
      buf += '\\'; j++; continue;
    }
    if (d === '$' || d === '`') {
      flush();
      // Reuse the main lexer on a tiny quoted snippet to read one expansion.
      let end;
      if (d === '`') end = findBacktickEnd(src, j + 1) + 1;
      else if (src[j + 1] === '(' && src[j + 2] === '(') end = matchDoubleParen(src, j + 3) + 2;
      else if (src[j + 1] === '(') end = matchParen(src, j + 2) + 1;
      else if (src[j + 1] === '{') end = matchBrace(src, j + 2) + 1;
      else if (/[A-Za-z_]/.test(src[j + 1] || '')) { end = j + 1; while (end < n && /[A-Za-z0-9_]/.test(src[end])) end++; }
      else if (/[0-9@*#?$!-]/.test(src[j + 1] || '')) end = j + 2;
      else { buf += d; j++; continue; }
      const snippet = src.slice(j, end);
      const toks = lex(`"${snippet}"`);
      const w = toks.find((t) => t.t === 'word');
      if (w) for (const p of w.parts) if (!(p.k === 'lit' && p.v === '')) parts.push(p);
      j = end;
      continue;
    }
    buf += d;
    j++;
  }
  flush();
  if (!parts.length) parts.push({ k: 'lit', v: '', q: 2 });
  return parts;
}

// ---- parser ----------------------------------------------------------------

export function parse(input) {
  const toks = lex(input);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (t, v) => !!t && t.t === 'op' && t.v === v;
  const wordLit = (t) => (t && t.t === 'word' && t.parts.every((x) => x.k === 'lit' && x.q === 0) ? t.parts.map((x) => x.v).join('') : null);
  const skipNl = () => { while (p < toks.length && toks[p].t === 'nl') p++; };
  const atStop = (stops) => {
    const t = peek();
    if (!t) return true;
    if (t.t === 'op' && stops.has(t.v)) return true;
    if (t.t === 'word') { const w = wordLit(t); if (w !== null && stops.has(w)) return true; }
    return false;
  };

  function parseRedirs() {
    const out = [];
    while (p < toks.length && toks[p].t === 'redir') out.push(toks[p++]);
    return out;
  }

  function asAssignment(tok) {
    const first = tok.parts[0];
    if (!first || first.k !== 'lit' || first.q !== 0) return null;
    const m = first.v.match(/^([A-Za-z_][A-Za-z0-9_]*)(\[[^\]]*\])?(\+?)=/);
    if (!m) return null;
    const restLit = first.v.slice(m[0].length);
    const valueParts = (restLit ? [{ k: 'lit', v: restLit, q: 0 }] : []).concat(tok.parts.slice(1));
    return { name: m[1], append: m[3] === '+', value: { t: 'word', parts: valueParts.length ? valueParts : [{ k: 'lit', v: '', q: 1 }] }, arrayPending: valueParts.length === 0 };
  }

  function parseSimple(stops) {
    const assigns = [];
    const words = [];
    const redirs = [];
    while (p < toks.length) {
      const t = peek();
      if (t.t === 'nl' || t.t === 'op') {
        const last = assigns[assigns.length - 1];
        if (isOp(t, '(') && words.length === 0 && last && last.arrayPending) {
          p++;
          const items = [];
          while (p < toks.length && !isOp(peek(), ')')) { if (toks[p].t === 'word') items.push(toks[p]); p++; }
          if (isOp(peek(), ')')) p++;
          last.array = items;
          last.arrayPending = false;
          continue;
        }
        break;
      }
      if (t.t === 'redir') { redirs.push(t); p++; continue; }
      if (words.length === 0) {
        const a = asAssignment(t);
        if (a) { assigns.push(a); p++; continue; }
        if (atStop(stops)) break;
      }
      words.push(t);
      p++;
    }
    return { type: 'simple', assigns, words, redirs };
  }

  function parseIf() {
    const lists = [];
    lists.push(parseList(new Set(['then'])));
    if (wordLit(peek()) === 'then') p++;
    lists.push(parseList(new Set(['elif', 'else', 'fi'])));
    for (let guard = 0; guard < 1000; guard++) {
      const w = wordLit(peek());
      if (w === 'elif') {
        p++;
        lists.push(parseList(new Set(['then'])));
        if (wordLit(peek()) === 'then') p++;
        lists.push(parseList(new Set(['elif', 'else', 'fi'])));
        continue;
      }
      if (w === 'else') { p++; lists.push(parseList(new Set(['fi']))); continue; }
      if (w === 'fi') p++;
      break;
    }
    return { type: 'compound', lists, redirs: parseRedirs() };
  }

  function parseLoop() {
    const cond = parseList(new Set(['do']));
    if (wordLit(peek()) === 'do') p++;
    const body = parseList(new Set(['done']));
    if (wordLit(peek()) === 'done') p++;
    return { type: 'compound', lists: [cond, body], redirs: parseRedirs() };
  }

  function parseFor() {
    let varName = null;
    const words = [];
    if (!isOp(peek(), '(')) {
      varName = wordLit(peek());
      p++;
      skipNl();
      if (wordLit(peek()) === 'in') {
        p++;
        while (p < toks.length && toks[p].t === 'word' && wordLit(toks[p]) !== 'do') words.push(toks[p++]);
      }
    }
    while (p < toks.length && wordLit(peek()) !== 'do') p++;
    if (wordLit(peek()) === 'do') p++;
    const body = parseList(new Set(['done']));
    if (wordLit(peek()) === 'done') p++;
    return { type: 'for', varName, words, body, redirs: parseRedirs() };
  }

  function parseCase() {
    const subject = toks[p] && toks[p].t === 'word' ? toks[p++] : null;
    skipNl();
    if (wordLit(peek()) === 'in') p++;
    const lists = [];
    for (let guard = 0; guard < 10000 && p < toks.length; guard++) {
      while (p < toks.length && (toks[p].t === 'nl' || isOp(toks[p], ';'))) p++;
      if (wordLit(peek()) === 'esac') { p++; break; }
      if (isOp(peek(), '(')) p++;
      while (p < toks.length && !isOp(peek(), ')') && wordLit(peek()) !== 'esac') p++;
      if (isOp(peek(), ')')) p++;
      lists.push(parseList(new Set([';;', ';&', ';;&', 'esac'])));
      if (isOp(peek(), ';;') || isOp(peek(), ';&') || isOp(peek(), ';;&')) p++;
    }
    return { type: 'compound', lists, subject, redirs: parseRedirs() };
  }

  function parseCommand(stops) {
    const t = peek();
    if (!t || atStop(stops)) return null;
    if (isOp(t, '(')) {
      p++;
      const body = parseList(new Set([')']));
      if (isOp(peek(), ')')) p++;
      return { type: 'subshell', body, redirs: parseRedirs() };
    }
    const w = wordLit(t);
    if (w === '{') {
      p++;
      const body = parseList(new Set(['}']));
      if (wordLit(peek()) === '}') p++;
      return { type: 'group', body, redirs: parseRedirs() };
    }
    if (w === 'if') { p++; return parseIf(); }
    if (w === 'while' || w === 'until') { p++; return parseLoop(); }
    if (w === 'for' || w === 'select') { p++; return parseFor(); }
    if (w === 'case') { p++; return parseCase(); }
    if (w === 'function') {
      p++;
      const name = wordLit(peek());
      if (peek() && peek().t === 'word') p++;
      if (isOp(peek(), '(') && isOp(toks[p + 1], ')')) p += 2;
      skipNl();
      const body = parseCommand(new Set());
      return { type: 'func', name, body };
    }
    if (w !== null && /^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(w) && isOp(toks[p + 1], '(') && isOp(toks[p + 2], ')')) {
      p += 3;
      skipNl();
      const body = parseCommand(new Set());
      return { type: 'func', name: w, body };
    }
    return parseSimple(stops);
  }

  function parsePipeline(stops) {
    let negate = false;
    while (wordLit(peek()) === '!') { negate = true; p++; }
    if (wordLit(peek()) === 'time') {
      p++;
      while (/^-[a-z]+$/.test(wordLit(peek()) || '')) p++;
    }
    const first = parseCommand(stops);
    if (!first) return null;
    const cmds = [first];
    while (isOp(peek(), '|') || isOp(peek(), '|&')) {
      p++;
      skipNl();
      const next = parseCommand(stops);
      if (!next) break;
      cmds.push(next);
    }
    return { type: 'pipeline', cmds, negate };
  }

  function parseAndOr(stops) {
    const first = parsePipeline(stops);
    if (!first) return null;
    const rest = [];
    while (isOp(peek(), '&&') || isOp(peek(), '||')) {
      const op = toks[p++].v;
      skipNl();
      const next = parsePipeline(stops);
      if (!next) break;
      rest.push({ op, pipeline: next });
    }
    return { type: 'andor', first, rest };
  }

  function parseList(stops) {
    const items = [];
    for (let guard = 0; guard < 200000 && p < toks.length; guard++) {
      while (p < toks.length && (toks[p].t === 'nl' || isOp(toks[p], ';') || isOp(toks[p], '&'))) p++;
      if (p >= toks.length || atStop(stops)) break;
      const start = p;
      const ao = parseAndOr(stops);
      if (ao) items.push(ao);
      if (p === start) p++; // always make progress
    }
    return { type: 'list', items };
  }

  const top = parseList(new Set());
  // Anything left over (stray ')' or '}') is parsed as more commands.
  while (p < toks.length) {
    p++;
    const more = parseList(new Set());
    top.items.push(...more.items);
  }
  return top;
}

// Literal text of a word if it has no expansions (quotes allowed), else null.
export function staticWordText(tok) {
  if (!tok || tok.t !== 'word') return null;
  let s = '';
  for (const part of tok.parts) {
    if (part.k !== 'lit') return null;
    s += part.v;
  }
  return s;
}
