import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, diffStats } from '../js/diff.js';
import { shouldAutoSnapshot, versionsToPrune, snapshotData, AUTO_INTERVAL } from '../js/versions.js';
import { resolveAlternates, swapAlternate, similarity, isLyricLine } from '../js/alternates.js';

test('diffLines finds added and removed lines', () => {
  const d = diffLines('a\nb\nc', 'a\nB\nc\nd');
  assert.deepEqual(d, [
    { type: 'same', text: 'a' },
    { type: 'del', text: 'b' },
    { type: 'add', text: 'B' },
    { type: 'same', text: 'c' },
    { type: 'add', text: 'd' },
  ]);
  assert.deepEqual(diffStats(d), { added: 2, removed: 1 });
  assert.deepEqual(diffLines('same', 'same'), [{ type: 'same', text: 'same' }]);
  assert.deepEqual(diffLines('', 'new'), [{ type: 'add', text: 'new' }]);
  assert.deepEqual(diffLines('old', ''), [{ type: 'del', text: 'old' }]);
});

test('shouldAutoSnapshot skips unchanged data and rate-limits automatic snapshots', () => {
  const now = 10 * AUTO_INTERVAL;
  const data = { chart: 'x' };
  assert.ok(shouldAutoSnapshot(null, data, now));
  assert.ok(!shouldAutoSnapshot({ data: { chart: 'x' }, auto: true, createdAt: 0 }, data, now));
  assert.ok(!shouldAutoSnapshot({ data: { chart: 'y' }, auto: true, createdAt: now - 1000 }, data, now));
  assert.ok(shouldAutoSnapshot({ data: { chart: 'y' }, auto: true, createdAt: now - AUTO_INTERVAL }, data, now));
  // A recent *named* version doesn't block an automatic one.
  assert.ok(shouldAutoSnapshot({ data: { chart: 'y' }, auto: false, createdAt: now - 1000 }, data, now));
});

test('versionsToPrune keeps named versions, the newest 30 autos, then one per day', () => {
  const day = 86400000;
  const base = new Date(2026, 0, 1, 12).getTime();
  const versions = [];
  // 30 recent autos (all kept)
  for (let i = 0; i < 30; i++) versions.push({ id: `r${i}`, auto: true, createdAt: base + 100 * day + i });
  // 3 older autos on the same day -> keep newest only
  versions.push({ id: 'o1', auto: true, createdAt: base + 1000 });
  versions.push({ id: 'o2', auto: true, createdAt: base + 2000 });
  versions.push({ id: 'o3', auto: true, createdAt: base + 3000 });
  // older auto on another day -> kept
  versions.push({ id: 'o4', auto: true, createdAt: base - day });
  // named, very old -> kept
  versions.push({ id: 'n1', auto: false, label: 'Keeper', createdAt: base - 5 * day });
  assert.deepEqual(versionsToPrune(versions).sort(), ['o1', 'o2']);
});

test('snapshotData copies only snapshot fields, deeply', () => {
  const p = { id: 'x', title: 'T', chart: 'c', alternates: [{ options: ['a'] }], status: 'done' };
  const d = snapshotData(p);
  assert.equal(d.title, 'T');
  assert.equal(d.status, undefined);
  p.alternates[0].options.push('b');
  assert.deepEqual(d.alternates[0].options, ['a']);
});

test('similarity ignores chords and case', () => {
  assert.equal(similarity('[G]Embers in the dark', 'embers in the DARK'), 1);
  assert.ok(similarity('Embers in the dark tonight', 'Embers in the dark') > 0.5);
  assert.ok(similarity('Embers in the dark', 'Something else entirely') < 0.2);
});

test('isLyricLine', () => {
  assert.ok(isLyricLine('[G]Embers in the dark'));
  assert.ok(isLyricLine('Plain lyric'));
  for (const l of ['', '# Verse', '[Chorus]', '{soc}', 'Verse 1:']) assert.ok(!isLyricLine(l), l);
});

test('resolveAlternates matches exactly, then follows edited lines', () => {
  const alts = [
    { id: '1', field: 'chart', line: '[G]Embers in the dark', options: ['Sparks in the night'] },
    { id: '2', field: 'chart', line: 'Totally removed line here', options: ['x'] },
    { id: '3', field: 'lyrics', line: 'other field', options: ['y'] },
  ];
  const text = '# Verse\n[G]Embers in the [D]dark tonight\nSecond line';
  const r = resolveAlternates(text, alts, 'chart');
  assert.equal(r.byLine.get(1).id, '1');
  assert.equal(alts[0].line, '[G]Embers in the [D]dark tonight'); // followed the edit
  assert.deepEqual(r.unattached.map((a) => a.id), ['2']);
  assert.ok(r.changed);
});

test('swapAlternate swaps the chosen option into the text', () => {
  const alt = { field: 'chart', line: '  [G]Embers in the dark', options: ['[G]Sparks against the sky', 'other'] };
  const out = swapAlternate('# V\n  [G]Embers in the dark\nend', alt, 1, 0);
  assert.equal(out, '# V\n  [G]Sparks against the sky\nend');
  assert.deepEqual(alt.options, ['[G]Embers in the dark', 'other']);
  assert.equal(alt.line, '  [G]Sparks against the sky');
});
