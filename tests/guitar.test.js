import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guitarShape, soundedNotes, chordDiagramSVG } from '../js/guitar.js';
import { chordTones, diatonicChords, commonExtras, usedChords } from '../js/theory.js';

const ROOTS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const QUALITIES = ['', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'add9', '6', 'm6', '9', 'dim', 'dim7', 'm7b5', 'aug', '7sus4', '2', '5', 'maj9', 'm9', 'madd9', '13'];

function checkShape(symbol) {
  const shape = guitarShape(symbol);
  assert.ok(shape, `${symbol}: no shape`);
  const { frets } = shape;
  assert.equal(frets.length, 6, symbol);
  const sounding = frets.filter((f) => f != null);
  assert.ok(sounding.length >= 3, `${symbol}: only ${sounding.length} strings`);
  for (const f of sounding) assert.ok(Number.isInteger(f) && f >= 0 && f <= 17, `${symbol}: bad fret ${f}`);
  const fretted = sounding.filter((f) => f > 0);
  if (fretted.length) assert.ok(Math.max(...fretted) - Math.min(...fretted) <= 4, `${symbol}: stretch too wide ${frets}`);
  const info = chordTones(symbol);
  const allowed = new Set([...info.tones, ...(info.bass != null ? [info.bass] : [])]);
  const notes = soundedNotes(frets).filter((n) => n != null);
  for (const n of notes) assert.ok(allowed.has(n), `${symbol}: wrong note ${n} in ${JSON.stringify(frets)}`);
  assert.ok(notes.includes(info.root) || info.bass != null, `${symbol}: root missing in ${JSON.stringify(frets)}`);
  if (info.bass != null && !shape.bassNote) assert.equal(notes[0], info.bass, `${symbol}: bass not lowest in ${JSON.stringify(frets)}`);
  return shape;
}

test('every root × quality gets a playable shape with only chord tones', () => {
  for (const r of ROOTS) for (const q of QUALITIES) checkShape(r + q);
});

test('slash chords put the bass on the lowest string where possible', () => {
  for (const s of ['G/B', 'D/F#', 'C/E', 'Em/D', 'Am/G', 'F/A', 'A/C#', 'E/G#', 'Bb/D', 'Eb/G', 'F#m/E', 'Ab/C', 'B/D#', 'C#m/B']) {
    const shape = checkShape(s);
    assert.equal(shape.bassNote, null, `${s} should place its bass (got ${JSON.stringify(shape.frets)})`);
  }
});

test('open chords use the familiar open shapes', () => {
  assert.deepEqual(guitarShape('G').frets, [3, 2, 0, 0, 0, 3]);
  assert.deepEqual(guitarShape('Cmaj').frets, [null, 3, 2, 0, 1, 0]);
  assert.deepEqual(guitarShape('D/F#').frets, [2, null, 0, 2, 3, 2]);
  assert.deepEqual(guitarShape('Bm').frets, [null, 2, 4, 4, 3, 2]);
  assert.deepEqual(guitarShape('F#m').frets, [2, 4, 4, 2, 2, 2]);
});

test('diagrams render SVG and handle non-chords', () => {
  const svg = chordDiagramSVG('F', guitarShape('F'));
  assert.match(svg, /<svg/);
  assert.match(svg, /class="nut"/);
  assert.match(chordDiagramSVG('Bb7', guitarShape('Bb7')), /<svg/);
  assert.equal(guitarShape('N.C.'), null);
  // high shapes show a fret number instead of the nut
  assert.match(chordDiagramSVG('Ebm7', guitarShape('Ebm7')), /class="fret-num">6</);
});

test('diatonic chords and extras', () => {
  assert.deepEqual(diatonicChords('G').map((c) => c.chord), ['G', 'Am', 'Bm', 'C', 'D', 'Em', 'F#dim']);
  assert.deepEqual(diatonicChords('F').map((c) => c.chord), ['F', 'Gm', 'Am', 'Bb', 'C', 'Dm', 'Edim']);
  assert.deepEqual(diatonicChords('Em').map((c) => c.chord), ['Em', 'F#dim', 'G', 'Am', 'Bm', 'C', 'D']);
  const extras = commonExtras('G').map((c) => c.chord);
  for (const c of ['G/B', 'D/F#', 'C/E', 'Em/D', 'F', 'Cm']) assert.ok(extras.includes(c), c);
  assert.deepEqual(diatonicChords('bogus'), []);
});

test('usedChords lists chart chords once, in order', () => {
  assert.deepEqual(usedChords('[G]a [D]b [G]c\nEm  C\nwords here'), ['G', 'D', 'Em', 'C']);
});
