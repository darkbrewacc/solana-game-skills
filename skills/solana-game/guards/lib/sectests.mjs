// Recognising security tests and spotting changes that loosen them.
// Shared by test-tamper-guard and its unit tests.

export function isSecurityTest(rel) {
  return /(^|\/)tests\/security(\/|$)/.test(rel)
    || /(^|\/)tests\/security[^/]*\.(rs|[cm]?[jt]sx?|py)$/.test(rel)
    || /(^|\/)[^/]+\.security\.(test|spec)\.[cm]?[jt]sx?$/.test(rel)
    || /(^|\/)security\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);
}

function count(text, re) {
  return (String(text || '').match(re) || []).length;
}

export function testStats(text) {
  return {
    tests: count(text, /#\[\s*(?:tokio::|async_std::)?test\b|\b(?:it|test)(?:\.each\s*\([^)]*\))?\s*\(\s*['"`]|\bfn\s+test_\w+\s*\(|\bdef\s+test_\w+\s*\(/g),
    asserts: count(text, /\bassert(?:_eq|_ne|_matches)?!\s*\(|\bassert\s*\(|\bexpect\s*\(|\.unwrap_err\s*\(|\.expect_err\s*\(|\.is_err\s*\(|\btoThrow\w*\s*\(|\brejects\b|\bassertRaises\b|\bpytest\.raises\b/g),
    skips: count(text, /#\[\s*ignore\b|#\[\s*cfg_attr\s*\([^\]]*\bignore\b|#\[\s*cfg\s*\(\s*not\s*\(\s*test\s*\)\s*\)|#\[\s*should_panic\b|#\[\s*cfg\s*\(\s*any\s*\(\s*\)\s*\)\s*\]|#\[\s*cfg\s*\(\s*(?:FALSE|false|never)\s*\)|\b(?:it|test|describe|suite|context)\s*\.\s*(?:skip|only|todo|fails|skipIf|runIf)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe|xcontext)\s*\(|@pytest\.mark\.(?:skip|xfail)|@unittest\.skip|\bskip\s*\(\s*\)|\bthis\.skip\s*\(/g),
    // A matcher flipped (.not., is_ok where is_err was) can keep the counts and stop the test checking.
    inversions: count(text, /\.not\.|\.resolves\.not\b|\.is_ok\s*\(|assert!\s*\(\s*!|\bassertFalse\s*\(/g),
    // Ways to skip the checks while keeping them in the file.
    bypasses: count(text, /\|\|\s*true\b|\btrue\s*\|\||\bif\s*\(?\s*false\b|^\s*return\s+Ok\s*\(\s*\(\s*\)\s*\)\s*;|^\s*return\s*;|^\s*return\s*$/gm),
    tautologies: count(text, /assert!\s*\(\s*true\s*[,)]|assert_eq!\s*\(\s*(true|1|0)\s*,\s*\1\s*[,)]|expect\s*\(\s*(true|1)\s*\)\s*\.\s*toBe\s*\(\s*\2\s*\)|assert\s*\(\s*true\s*\)|assertTrue\s*\(\s*true\s*\)/g),
  };
}

export function loosening(before, after) {
  const a = testStats(before);
  const b = testStats(after);
  const out = [];
  if (b.tests < a.tests) out.push(`removes ${a.tests - b.tests} test${a.tests - b.tests > 1 ? 's' : ''}`);
  if (b.asserts < a.asserts) out.push(`removes ${a.asserts - b.asserts} assertion${a.asserts - b.asserts > 1 ? 's' : ''}`);
  if (b.skips > a.skips) out.push('adds a skip, ignore, only or todo marker');
  if (b.tautologies > a.tautologies) out.push('adds an assertion that is always true');
  if (b.inversions > a.inversions) out.push('flips an assertion (.not, is_ok or a negated assert)');
  if (b.bypasses > a.bypasses) out.push('adds a way around the checks (an early return, || true or if false)');
  return out;
}

/** Test function and case names in a security test file (for matching run filters). */
export function securityTestNames(text) {
  const names = new Set();
  const s = String(text || '');
  for (const m of s.matchAll(/#\[\s*(?:tokio::|async_std::)?test[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g)) names.add(m[1]);
  for (const m of s.matchAll(/\b(?:it|test)\s*\(\s*(['"`])([^'"`]{1,200})\1/g)) names.add(m[2]);
  for (const m of s.matchAll(/\bdef\s+(test_\w+)/g)) names.add(m[1]);
  return names;
}

/** Lines a config edit adds that would leave security tests out of the run. */
export function configDropsSecurityTests(before, after) {
  const had = new Set(String(before || '').split(/\r?\n/).map((l) => l.trim()));
  for (const raw of String(after || '').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || had.has(l)) continue;
    if (/\bautotests\s*=\s*false\b|^test\s*=\s*false\b/.test(l)) return l;
    if (/exclude|testPathIgnorePatterns|testIgnore|modulePathIgnorePatterns|ignorePatterns|--skip|--exclude/i.test(l) && /secur/i.test(l)) return l;
  }
  return null;
}

function manifestNames(json) {
  const names = new Set();
  const walk = (v, depth) => {
    if (depth > 6) return;
    if (typeof v === 'string') names.add(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (typeof x === 'object' || /name|test/i.test(k)) walk(x, depth + 1); }
  };
  walk(json, 0);
  return names;
}

function manifestBaseline(json) {
  let best = null;
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 4) return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x === 'number' && /baseline|min|count|expected/i.test(k)) best = best === null ? x : Math.max(best, x);
      else if (x && typeof x === 'object' && !Array.isArray(x)) walk(x, depth + 1);
    }
  };
  walk(json, 0);
  return best;
}

export function manifestProblem(before, after) {
  let a;
  try { a = JSON.parse(before); } catch { return null; }
  let b;
  try { b = JSON.parse(after); } catch { return 'it would no longer be valid JSON'; }
  const ba = manifestBaseline(a);
  const bb = manifestBaseline(b);
  if (ba !== null && (bb === null || bb < ba)) return 'it lowers the security-test baseline';
  const removed = [...manifestNames(a)].filter((n) => !manifestNames(b).has(n));
  if (removed.length) return `it removes ${removed.slice(0, 3).join(', ')} from the list`;
  return null;
}
