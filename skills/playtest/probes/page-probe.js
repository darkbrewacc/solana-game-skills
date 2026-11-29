/*
 * page-probe.js: quick page checks for the browser check.
 * Part of the playtest skill in solana-game-skills (MIT, solana-game-skills contributors).
 *
 * Run it inside the game page with your browser tool's JavaScript action, once at phone width
 * (360 px) and once at desktop width. It only reads the page. It returns
 * { ok, width, failures, warnings, checks } and keeps a copy on window.__gamePageProbe.
 *
 * It looks for:
 *   - sideways scrolling;
 *   - buttons, links and inputs smaller than 44 x 44 px;
 *   - controls with no name a screen reader can read;
 *   - an aria-live move log, the network banner and the "never ask for your seed phrase" footer;
 *   - any field or text that asks for a seed phrase or a private key;
 *   - scripts loaded from other sites;
 *   - text below 4.5:1 contrast (3:1 for large text), where it can measure it.
 * Anything drawn inside a canvas can't be read this way: check canvas text by eye.
 */
(function pageProbe(win) {
  const doc = win.document;
  const failures = [];
  const warnings = [];
  const checks = {};
  const MAX_ELEMENTS = 4000;
  const LIST_LIMIT = 8;

  const tag = (el) => String((el && el.tagName) || '').toLowerCase();
  const attr = (el, name) => (el && el.getAttribute ? el.getAttribute(name) : null);
  const textOf = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
  const short = (s, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const describe = (el) => {
    let d = tag(el);
    const id = attr(el, 'id');
    if (id) d += '#' + id;
    const cls = String(attr(el, 'class') || '').trim().split(/\s+/).filter(Boolean);
    if (cls.length) d += '.' + cls.slice(0, 2).join('.');
    const text = textOf(el);
    return text ? `${d} "${short(text, 30)}"` : d;
  };
  const listOf = (items) => {
    const shown = items.slice(0, LIST_LIMIT).join('; ');
    return items.length > LIST_LIMIT ? `${shown}; and ${items.length - LIST_LIMIT} more` : shown;
  };
  const safely = (name, fn) => {
    try {
      fn();
    } catch (error) {
      warnings.push(`Couldn't run the ${name} check: ${error && error.message ? error.message : error}`);
    }
  };

  let all = [];
  safely('element list', () => {
    all = Array.prototype.slice.call(doc.querySelectorAll('*'), 0, MAX_ELEMENTS);
  });
  const isVisible = (el) => {
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!r || (r.width === 0 && r.height === 0)) return false;
    const cs = win.getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  };

  // 1. Sideways scrolling.
  safely('sideways scrolling', () => {
    const contentWidth = doc.documentElement.scrollWidth;
    checks.horizontalScroll = contentWidth > win.innerWidth + 1;
    if (checks.horizontalScroll) {
      failures.push(
        `The page scrolls sideways at ${win.innerWidth} px wide (its content is ${contentWidth} px). Nothing may scroll sideways from 360 px up.`,
      );
    }
  });

  // 2 and 3. Controls: size and name.
  const ROLES = new Set([
    'button',
    'link',
    'checkbox',
    'radio',
    'switch',
    'tab',
    'menuitem',
    'option',
    'slider',
    'spinbutton',
    'textbox',
    'combobox',
  ]);
  const isControl = (el) => {
    const t = tag(el);
    if (t === 'button' || t === 'select' || t === 'textarea' || t === 'summary') return true;
    if (t === 'a') return attr(el, 'href') !== null;
    if (t === 'input') return String(attr(el, 'type') || '').toLowerCase() !== 'hidden';
    if (ROLES.has(String(attr(el, 'role') || '').toLowerCase())) return true;
    const tabindex = attr(el, 'tabindex');
    return tabindex !== null && tabindex !== '-1';
  };
  const hasNamedImage = (el, depth = 0) => {
    if (depth > 4) return false;
    for (const child of Array.prototype.slice.call(el.children || [])) {
      const t = tag(child);
      const label = attr(child, 'alt') || attr(child, 'aria-label') || attr(child, 'title');
      if ((t === 'img' || t === 'svg') && label && label.trim()) return true;
      if (hasNamedImage(child, depth + 1)) return true;
    }
    return false;
  };
  const nameOf = (el) => {
    const label = attr(el, 'aria-label');
    if (label && label.trim()) return label.trim();
    const labelledBy = attr(el, 'aria-labelledby');
    if (labelledBy) {
      const text = labelledBy
        .split(/\s+/)
        .map((id) => doc.getElementById(id))
        .filter(Boolean)
        .map(textOf)
        .join(' ')
        .trim();
      if (text) return text;
    }
    const t = tag(el);
    const type = String(attr(el, 'type') || '').toLowerCase();
    if (t === 'input' && ['button', 'submit', 'reset'].includes(type) && attr(el, 'value')) return attr(el, 'value');
    if (t === 'input' && type === 'image' && attr(el, 'alt')) return attr(el, 'alt');
    if (el.labels && el.labels.length) {
      const text = Array.prototype.slice.call(el.labels).map(textOf).join(' ').trim();
      if (text) return text;
    }
    const text = textOf(el);
    if (text) return text;
    if (hasNamedImage(el)) return 'image';
    const title = attr(el, 'title');
    if (title && title.trim()) return title.trim();
    const placeholder = attr(el, 'placeholder');
    if ((t === 'input' || t === 'textarea') && placeholder && placeholder.trim()) return placeholder.trim();
    return '';
  };
  const isInlineTextLink = (el) => {
    const parent = el.parentElement;
    if (tag(el) !== 'a' || !parent) return false;
    if (!['p', 'li', 'td', 'dd', 'span', 'small', 'footer'].includes(tag(parent))) return false;
    return textOf(parent).length > textOf(el).length + 1;
  };

  safely('touch target', () => {
    const small = [];
    const smallInline = [];
    for (const el of all) {
      if (!isControl(el) || !isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width >= 44 && r.height >= 44) continue;
      const item = `${describe(el)} is ${Math.round(r.width)} x ${Math.round(r.height)} px`;
      if (isInlineTextLink(el)) smallInline.push(item);
      else small.push(item);
    }
    checks.smallTargets = small.length;
    if (small.length) failures.push(`Controls smaller than 44 x 44 px: ${listOf(small)}.`);
    if (smallInline.length) {
      warnings.push(`Small links inside text (allowed, but bigger is kinder on phones): ${listOf(smallInline)}.`);
    }
  });

  safely('control name', () => {
    const unnamed = [];
    for (const el of all) {
      if (!isControl(el) || !isVisible(el)) continue;
      if (!nameOf(el)) unnamed.push(describe(el));
    }
    checks.unnamedControls = unnamed.length;
    if (unnamed.length) {
      failures.push(
        `Controls with no name a screen reader can read (add visible text or aria-label): ${listOf(unnamed)}.`,
      );
    }
  });

  // 4. Live log, banner and footer.
  const bodyText = doc.body ? String(doc.body.innerText || doc.body.textContent || '') : '';
  safely('move log', () => {
    checks.liveRegion = all.some((el) => {
      const live = String(attr(el, 'aria-live') || '').toLowerCase();
      const role = String(attr(el, 'role') || '').toLowerCase();
      return live === 'polite' || live === 'assertive' || role === 'log' || role === 'status' || role === 'alert';
    });
    if (!checks.liveRegion) {
      failures.push('No aria-live move log found. Screen-reader players need the plain-English move log in a live region.');
    }
  });
  safely('network banner', () => {
    const match = bodyText.match(/(Practice|Local test chain|Devnet|Mainnet)\s*[—–-]\s*(no blockchain|fake money|test money|real money)/i);
    checks.banner = match ? match[0] : null;
    if (!match) {
      failures.push('No network banner found. The page must always show its mode, for example "Practice — no blockchain".');
    } else if (/^mainnet/i.test(match[1])) {
      failures.push('The banner says Mainnet. v0.1 has no mainnet mode: find out why the game thinks it is on mainnet.');
    }
  });
  safely('footer', () => {
    checks.seedPhraseFooter = /never[^.]{0,60}seed phrase/i.test(bodyText);
    if (!checks.seedPhraseFooter) {
      warnings.push('The footer line "We never DM you or ask for your seed phrase." was not found on this screen.');
    }
  });

  // 5. Seed-phrase and private-key fields or prompts.
  safely('seed phrase', () => {
    const SECRET =
      /seed[\s_-]*phrase|seed[\s_-]*words|mnemonic|recovery[\s_-]*phrase|secret[\s_-]*(recovery|phrase|key)|private[\s_-]*key|passphrase/i;
    const found = [];
    for (const el of all) {
      const t = tag(el);
      const editable = attr(el, 'contenteditable');
      if (!(t === 'input' || t === 'textarea' || editable === 'true' || editable === '')) continue;
      const parts = ['name', 'id', 'placeholder', 'aria-label', 'autocomplete', 'title'].map((n) => attr(el, n));
      if (el.labels) for (const l of Array.prototype.slice.call(el.labels)) parts.push(textOf(l));
      if (parts.some((p) => p && SECRET.test(p))) found.push(describe(el));
    }
    const asks = /(enter|type|paste|import|verify|confirm|restore)\s+(your\s+)?(wallet'?s?\s+)?(seed|recovery|secret)\s+(phrase|words)|(enter|paste|import)\s+(your\s+)?private\s+key/i.test(
      bodyText,
    );
    checks.secretFields = found.length + (asks ? 1 : 0);
    if (found.length) {
      failures.push(`A field asks for a seed phrase or private key: ${listOf(found)}. Remove it: a game never needs one.`);
    }
    if (asks) failures.push('The page text asks players to enter a seed phrase or private key. Remove it: a game never asks.');
  });

  // 6. Scripts from other sites.
  safely('third-party script', () => {
    const origin = win.location && win.location.origin;
    const base = doc.baseURI || (win.location && win.location.href);
    const foreign = new Set();
    for (const el of all) {
      if (tag(el) !== 'script' || !attr(el, 'src')) continue;
      let url;
      try {
        url = new win.URL(attr(el, 'src'), base);
      } catch (error) {
        continue;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      if (url.origin !== origin) foreign.add(url.origin);
    }
    checks.thirdPartyScripts = foreign.size;
    if (foreign.size) {
      failures.push(
        `Scripts load from another site: ${listOf(Array.from(foreign))}. A third-party script can read guest keys and the whole page: bundle what you need, or remove it.`,
      );
    }
    checks.cspMeta = all.some(
      (el) => tag(el) === 'meta' && String(attr(el, 'http-equiv') || '').toLowerCase() === 'content-security-policy',
    );
    if (!checks.cspMeta) {
      warnings.push(
        'No content security policy in the page itself. Fine on the dev server; a production build needs one in index.html or in the host headers (the ship skill checks the live link).',
      );
    }
  });

  // 7. Text contrast.
  safely('contrast', () => {
    const parse = (s) => {
      const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(String(s || '').trim());
      if (!m) return null;
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return { r: +m[1], g: +m[2], b: +m[3], a };
    };
    const blend = (top, bottom) => ({
      r: top.r * top.a + bottom.r * (1 - top.a),
      g: top.g * top.a + bottom.g * (1 - top.a),
      b: top.b * top.a + bottom.b * (1 - top.a),
      a: 1,
    });
    const channel = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    const luminance = (c) => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
    const contrast = (x, y) => {
      const a = luminance(x);
      const b = luminance(y);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const backgroundOf = (el) => {
      const layers = [];
      let node = el;
      while (node && node.nodeType === 1) {
        const cs = win.getComputedStyle(node);
        if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
        const raw = String(cs.backgroundColor || '');
        const c = parse(raw);
        if (!c && raw && raw !== 'transparent') return null;
        if (c && c.a > 0) {
          layers.push(c);
          if (c.a >= 1) break;
        }
        node = node.parentElement;
      }
      let base = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i -= 1) base = blend(layers[i], base);
      return base;
    };
    const SKIP = new Set(['script', 'style', 'noscript', 'template', 'title', 'head', 'html', 'svg', 'canvas', 'option']);
    const low = [];
    let unknown = 0;
    for (const el of all) {
      if (SKIP.has(tag(el))) continue;
      const ownText = Array.prototype.some.call(el.childNodes || [], (n) => n.nodeType === 3 && String(n.textContent || '').trim());
      if (!ownText || !isVisible(el)) continue;
      const cs = win.getComputedStyle(el);
      const fg = parse(cs.color);
      const bg = backgroundOf(el);
      if (!fg || !bg) {
        unknown += 1;
        continue;
      }
      const ratio = contrast(fg.a < 1 ? blend(fg, bg) : fg, bg);
      const px = parseFloat(cs.fontSize) || 16;
      const weight = cs.fontWeight === 'bold' ? 700 : parseInt(cs.fontWeight, 10) || 400;
      const need = px >= 24 || (px >= 18.66 && weight >= 700) ? 3 : 4.5;
      if (ratio + 1e-9 < need) low.push(`${describe(el)} is ${ratio.toFixed(2)}:1 (needs ${need}:1)`);
    }
    checks.lowContrast = low.length;
    checks.contrastUnknown = unknown;
    if (low.length) failures.push(`Text below the contrast minimum: ${listOf(low)}.`);
    if (unknown) {
      warnings.push(`${unknown} text element(s) sit on images, gradients or unusual colour formats; check those by eye.`);
    }
  });

  const result = { ok: failures.length === 0, width: win.innerWidth, failures, warnings, checks };
  win.__gamePageProbe = result;
  return result;
})(typeof window !== 'undefined' ? window : globalThis);
