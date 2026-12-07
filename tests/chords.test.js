import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseChord, transposeChord, transposeKey, keyUsesFlats, isChordLine, parseChart, splitInline,
  transposeSource, toNashville, semitonesBetween,
} from '../js/chords.js';

test('parseChord handles qualities and slash chords', () => {
  assert.deepEqual(parseChord('F#m7b5'), { root: 'F#', suffix: 'm7b5', bass: null });
  assert.deepEqual(parseChord('D/F#'), { root: 'D', suffix: '', bass: 'F#' });
  assert.deepEqual(parseChord('Cmaj7'), { root: 'C', suffix: 'maj7', bass: null });
  assert.deepEqual(parseChord('Gsus4'), { root: 'G', suffix: 'sus4', bass: null });
  assert.equal(parseChord('Hello'), null);
  assert.equal(parseChord('Amazing'), null);
});

test('transposeChord moves roots and bass notes', () => {
  assert.equal(transposeChord('G', 2), 'A');
  assert.equal(transposeChord('D/F#', 2), 'E/G#');
  assert.equal(transposeChord('Em7', -2), 'Dm7');
  assert.equal(transposeChord('B', 1), 'C');
  assert.equal(transposeChord('C', -1, true), 'B');
  assert.equal(transposeChord('A', 1, true), 'Bb');
  assert.equal(transposeChord('A', 1, false), 'A#');
  assert.equal(transposeChord('N.C.', 3), 'N.C.');
});

test('transposeKey uses conventional spelling', () => {
  assert.equal(transposeKey('G', 1), 'Ab');
  assert.equal(transposeKey('G', -1), 'F#');
  assert.equal(transposeKey('C', 3), 'Eb');
  assert.equal(transposeKey('Em', 1), 'Fm');
  assert.equal(transposeKey('Am', 1), 'Bbm');
  assert.equal(transposeKey('Em', -1), 'Ebm');
  assert.equal(transposeKey('Cm', 1), 'C#m');
  assert.equal(transposeKey('Em', 2), 'F#m');
  assert.equal(transposeKey('E', 2), 'F#');
});

test('keyUsesFlats', () => {
  for (const k of ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm']) assert.ok(keyUsesFlats(k), k);
  for (const k of ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Em', 'Am']) assert.ok(!keyUsesFlats(k), k);
});

test('isChordLine distinguishes chord rows from lyrics', () => {
  assert.ok(isChordLine('G    D/F#   Em   C'));
  assert.ok(isChordLine('| G  | C  | x2'));
  assert.ok(!isChordLine('Amazing grace how sweet the sound'));
  assert.ok(!isChordLine('A mighty fortress'));
});

test('splitInline pairs chords with text', () => {
  assert.deepEqual(splitInline('[G]Amazing [C]grace'), [
    { chord: 'G', text: 'Amazing ' },
    { chord: 'C', text: 'grace' },
  ]);
  assert.deepEqual(splitInline('How [D]sweet'), [
    { chord: null, text: 'How ' },
    { chord: 'D', text: 'sweet' },
  ]);
});

test('parseChart reads ChordPro, headings and chords-over-lyrics', () => {
  const src = `{title: Test Song}
{key: G}
# Verse 1
[G]Line one
Chorus:
G       C
Sing it loud
{soc}
[D]Again
{eoc}`;
  const { meta, sections } = parseChart(src);
  assert.equal(meta.title, 'Test Song');
  assert.equal(meta.key, 'G');
  assert.deepEqual(sections.map((s) => s.name), ['Verse 1', 'Chorus', 'Chorus']);
  const merged = sections[1].lines[0].segments;
  assert.deepEqual(merged, [
    { chord: 'G', text: 'Sing it ' },
    { chord: 'C', text: 'loud' },
  ]);
});

test('transposeSource rewrites inline chords, chord lines and key directive', () => {
  const src = '{key: G}\n[G]Hello [D/F#]world\nG   C\nwords';
  assert.equal(transposeSource(src, 2, false), '{key: A}\n[A]Hello [E/G#]world\nA   D\nwords');
  // Section labels in brackets are not chords and stay put.
  assert.equal(transposeSource('[Chorus]', 2, false), '[Chorus]');
});

test('Nashville numbers', () => {
  assert.equal(toNashville('D', 'G'), '5');
  assert.equal(toNashville('Em7', 'G'), '6m7');
  assert.equal(toNashville('D/F#', 'G'), '5/7');
  assert.equal(toNashville('F', 'G'), 'b7');
});

test('semitonesBetween', () => {
  assert.equal(semitonesBetween('G', 'A'), 2);
  assert.equal(semitonesBetween('A', 'G'), 10);
  assert.equal(semitonesBetween('Em', 'F#m'), 2);
});
