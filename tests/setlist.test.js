import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLength, formatLength, setLength, scrollSpeed, clampSpeed, moveItem, sortSetlists, DEFAULT_PX_PER_SEC,
} from '../js/setlist-model.js';

test('parseLength and formatLength', () => {
  assert.equal(parseLength('4:30'), 270);
  assert.equal(parseLength(' 3:05 '), 185);
  assert.equal(parseLength('245'), 245);
  assert.equal(parseLength(''), null);
  assert.equal(parseLength('4:75'), null);
  assert.equal(parseLength('abc'), null);
  assert.equal(formatLength(270), '4:30');
  assert.equal(formatLength(65), '1:05');
  assert.equal(formatLength(null), '');
});

test('setLength totals known lengths and counts missing ones', () => {
  const byId = { a: { length: '4:00' }, b: { length: '' }, c: { length: '3:30' } };
  assert.deepEqual(setLength([{ projectId: 'a' }, { projectId: 'b' }, { projectId: 'c' }, { projectId: 'gone' }], byId), { total: 450, missing: 2 });
});

test('scrollSpeed fits the chart to the song length, adjustable by multiplier', () => {
  // 1000px to scroll over a 4:10 song with an 8s lead-in → about 4.13 px/s
  const s = scrollSpeed({ scrollable: 1000, lengthSecs: 250 });
  assert.ok(Math.abs(s - 1000 / 242) < 1e-9);
  assert.ok(Math.abs(scrollSpeed({ scrollable: 1000, lengthSecs: 250, multiplier: 1.5 }) - s * 1.5) < 1e-9);
  assert.equal(scrollSpeed({ scrollable: 1000, lengthSecs: null }), DEFAULT_PX_PER_SEC);
  assert.equal(scrollSpeed({ scrollable: 0, lengthSecs: 200 }), 0);
});

test('clampSpeed keeps the multiplier in range', () => {
  assert.equal(clampSpeed(10), 3);
  assert.equal(clampSpeed(0), 0.25);
  assert.equal(clampSpeed(1.234), 1.23);
});

test('moveItem reorders', () => {
  assert.deepEqual(moveItem(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveItem(['a', 'b'], 5, 0), ['a', 'b']);
});

test('sortSetlists: upcoming soonest first, then undated, then past', () => {
  const today = new Date(2026, 11, 10);
  const sets = [
    { id: 'past', date: '2026-12-01', updatedAt: 1 },
    { id: 'soon', date: '2026-12-13', updatedAt: 1 },
    { id: 'later', date: '2026-12-20', updatedAt: 1 },
    { id: 'today', date: '2026-12-10', updatedAt: 1 },
    { id: 'undated', date: '', updatedAt: 5 },
  ];
  assert.deepEqual(sortSetlists(sets, today).map((s) => s.id), ['today', 'soon', 'later', 'undated', 'past']);
});
