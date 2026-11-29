import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { classify, driftTargets, renderMarkdown, SOLANA_REPO } from '../drift-report.mjs';
import { realStack } from './helpers.mjs';

const NOW = Date.parse('2026-11-29T12:00:00Z');

describe('drift-report', () => {
  it('lists the tools, npm packages and crates that stack.json pins', () => {
    const stack = realStack();
    const targets = driftTargets(stack);
    assert.equal(targets[0].source.repo, SOLANA_REPO);
    assert.equal(targets.find((t) => t.name === 'Anchor CLI').source.repo, 'otter-sec/anchor');
    assert.equal(targets.filter((t) => t.kind === 'npm').length, Object.keys(stack.npm).length);
    assert.equal(targets.filter((t) => t.kind === 'crate').length, Object.keys(stack.crates).length);
  });

  it('classifies drift against the 14-day rule', () => {
    const t = { kind: 'npm', name: 'vite', pinned: '8.3.8' };
    assert.equal(classify(t, { version: '8.3.8' }, { now: NOW }).status, 'current');
    const fresh = classify(t, { version: '8.4.0', published: '2026-11-26T00:00:00Z' }, { now: NOW });
    assert.equal(fresh.status, 'newer');
    assert.match(fresh.note, /3 days old: too new/);
    const ripe = classify(t, { version: '8.4.0', published: '2026-11-01T00:00:00Z' }, { now: NOW });
    assert.match(ripe.note, /old enough/);
    assert.equal(classify(t, { version: '8.3.0' }, { now: NOW }).status, 'pin is ahead');
    assert.equal(classify(t, { error: '503 Service Unavailable' }, { now: NOW }).status, 'unknown');
    assert.equal(classify({ kind: 'crate', name: 'solana-message', pinned: '4' }, { version: '4.3.0' }, { now: NOW }).status, 'within pin');
    assert.equal(classify({ kind: 'crate', name: 'solana-message', pinned: '4' }, { version: '6.0.0' }, { now: NOW }).status, 'newer line');
  });

  it('renders an informational Markdown table', () => {
    const stack = realStack();
    const rows = [classify({ kind: 'tool', name: 'Solana CLI (Agave)', pinned: '4.2.2' }, { version: '4.4.2', published: '2026-11-27T19:04:56Z' }, { now: NOW })];
    const md = renderMarkdown(stack, rows, { date: '2026-11-29' });
    assert.match(md, /Informational only/);
    assert.match(md, /\| tool \| Solana CLI \(Agave\) \| 4\.2\.2 \| 4\.4\.2 \| 2026-11-27 \| newer \|/);
    assert.match(md, /1 pin has a newer release/);
  });
});
