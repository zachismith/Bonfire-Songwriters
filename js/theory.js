// Music theory helpers: chord tones, chords that belong to a key, chords used in a chart.

import { noteIndex, parseChord, keyUsesFlats, parseChart } from './chords.js';

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const spell = (pc, flats) => (flats ? FLATS : SHARPS)[((pc % 12) + 12) % 12];

/** Normalize the many ways people write chord qualities to one spelling. */
export function normalizeSuffix(suffix) {
  const s = String(suffix || '');
  const aliases = {
    '': '', maj: '', M: '', min: 'm', '-': 'm', mi: 'm',
    M7: 'maj7', Maj7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', ma7: 'maj7',
    min7: 'm7', '-7': 'm7', mi7: 'm7',
    sus: 'sus4', 2: 'sus2', 4: 'sus4',
    o: 'dim', '°': 'dim', o7: 'dim7', '°7': 'dim7',
    'ø': 'm7b5', 'ø7': 'm7b5', 'm7(b5)': 'm7b5', '-7b5': 'm7b5',
    '+': 'aug', '#5': 'aug',
    add2: 'add9', '(add9)': 'add9', '2(no3)': 'sus2',
    madd2: 'madd9', 'm(add9)': 'madd9',
    M9: 'maj9', '7sus': '7sus4',
  };
  return s in aliases ? aliases[s] : s;
}

/** Semitone intervals for each chord quality we know. */
export const QUALITY_INTERVALS = {
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7],
  7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], mmaj7: [0, 3, 7, 11],
  6: [0, 4, 7, 9], m6: [0, 3, 7, 9],
  sus2: [0, 2, 7], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10],
  add9: [0, 2, 4, 7], madd9: [0, 2, 3, 7],
  9: [0, 2, 4, 7, 10], maj9: [0, 2, 4, 7, 11], m9: [0, 2, 3, 7, 10],
  11: [0, 2, 4, 5, 7, 10], 13: [0, 4, 7, 9, 10],
  dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8],
};

/**
 * Pitch classes of a chord symbol: { root, tones: Set, bass, quality } or null.
 * Unknown qualities fall back to their basic triad (major, or minor when the suffix starts with "m").
 */
export function chordTones(symbol) {
  const c = parseChord(symbol);
  if (!c) return null;
  const root = noteIndex(c.root);
  let quality = normalizeSuffix(c.suffix);
  if (!(quality in QUALITY_INTERVALS)) quality = /^m(?!aj)/.test(quality) ? 'm' : '';
  const tones = new Set(QUALITY_INTERVALS[quality].map((i) => (root + i) % 12));
  const bass = c.bass ? noteIndex(c.bass) : null;
  return { root, tones, bass, quality };
}

const MAJOR_DEGREES = [
  [0, '', '1'], [2, 'm', '2m'], [4, 'm', '3m'], [5, '', '4'], [7, '', '5'], [9, 'm', '6m'], [11, 'dim', '7°'],
];
const MINOR_DEGREES = [
  [0, 'm', '1m'], [2, 'dim', '2°'], [3, '', '♭3'], [5, 'm', '4m'], [7, 'm', '5m'], [8, '', '♭6'], [10, '', '♭7'],
];

function parseKey(key) {
  const m = /^([A-G][#b]?)(m(?!aj))?/.exec(key || '');
  if (!m || noteIndex(m[1]) < 0) return null;
  return { tonic: noteIndex(m[1]), minor: !!m[2], flats: keyUsesFlats(key) };
}

/** Chords that belong to the key, with Nashville-style labels. [{ chord, label }] */
export function diatonicChords(key) {
  const k = parseKey(key);
  if (!k) return [];
  return (k.minor ? MINOR_DEGREES : MAJOR_DEGREES).map(([iv, q, label]) => ({
    chord: spell(k.tonic + iv, k.flats) + q,
    label,
  }));
}

/** Common chords outside the plain triads: borrowed chords, sus chords and walking-bass slash chords. */
export function commonExtras(key) {
  const k = parseKey(key);
  if (!k) return [];
  const n = (iv) => spell(k.tonic + iv, k.flats);
  // In major keys, borrowed chords (♭VII, iv) read better with flats.
  const nf = (iv) => spell(k.tonic + iv, true);
  if (k.minor) {
    return [
      { chord: n(7), label: '5' },
      { chord: n(7) + '7', label: '57' },
      { chord: n(5), label: '4' },
      { chord: n(0) + 'm7', label: '1m7' },
      { chord: n(8) + 'maj7', label: '♭6maj7' },
      { chord: n(0) + 'm/' + n(3), label: '1m/♭3' },
      { chord: n(7) + 'sus4', label: '5sus' },
      { chord: n(3) + '/' + n(7), label: '♭3/5' },
    ];
  }
  return [
    { chord: n(0) + '/' + n(4), label: '1/3' },
    { chord: n(5) + '/' + n(9), label: '4/6' },
    { chord: n(7) + '/' + n(11), label: '5/7' },
    { chord: n(9) + 'm/' + n(7), label: '6m/5' },
    { chord: n(0) + 'sus2', label: '1sus2' },
    { chord: n(7) + 'sus4', label: '5sus' },
    { chord: n(5) + 'maj7', label: '4maj7' },
    { chord: n(2) + 'm7', label: '2m7' },
    { chord: nf(10), label: '♭7' },
    { chord: nf(5) + 'm', label: '4m' },
  ];
}

/** Unique chords used in chart source, in order of first appearance. */
export function usedChords(source) {
  const seen = new Set();
  const out = [];
  for (const s of parseChart(source).sections) {
    for (const l of s.lines) {
      if (l.type !== 'lyric') continue;
      for (const sg of l.segments) {
        if (sg.chord && parseChord(sg.chord) && !seen.has(sg.chord)) {
          seen.add(sg.chord);
          out.push(sg.chord);
        }
      }
    }
  }
  return out;
}
