// Guitar chord shapes (standard tuning) and SVG chord diagrams.
// Frets are listed low E → high e; null = muted string, 0 = open string.

import { parseChord, noteIndex } from './chords.js';
import { chordTones, normalizeSuffix } from './theory.js';

export const TUNING = [4, 9, 2, 7, 11, 4]; // E A D G B E (pitch classes)

const x = null;
// Hand-picked open-position shapes (the ones guitarists actually play).
const OPEN = {
  C: [x, 3, 2, 0, 1, 0], Cmaj7: [x, 3, 2, 0, 0, 0], C7: [x, 3, 2, 3, 1, 0], Cadd9: [x, 3, 2, 0, 3, 0],
  Csus2: [x, 3, 0, 0, 1, 3], Csus4: [x, 3, 3, 0, 1, 1], 'C/E': [0, 3, 2, 0, 1, 0], 'C/G': [3, 3, 2, 0, 1, 0],
  D: [x, x, 0, 2, 3, 2], Dm: [x, x, 0, 2, 3, 1], D7: [x, x, 0, 2, 1, 2], Dmaj7: [x, x, 0, 2, 2, 2],
  Dm7: [x, x, 0, 2, 1, 1], Dsus2: [x, x, 0, 2, 3, 0], Dsus4: [x, x, 0, 2, 3, 3], 'D/F#': [2, x, 0, 2, 3, 2],
  'D/A': [x, 0, 0, 2, 3, 2], Dadd9: [x, x, 0, 2, 3, 0],
  E: [0, 2, 2, 1, 0, 0], Em: [0, 2, 2, 0, 0, 0], E7: [0, 2, 0, 1, 0, 0], Em7: [0, 2, 0, 0, 0, 0],
  Emaj7: [0, 2, 1, 1, 0, 0], Esus4: [0, 2, 2, 2, 0, 0], 'Em/D': [x, x, 0, 0, 0, 0], 'E/G#': [4, x, 2, 1, 0, 0],
  Em9: [0, 2, 0, 0, 0, 2], Eadd9: [0, 2, 2, 1, 0, 2],
  F: [1, 3, 3, 2, 1, 1], Fmaj7: [x, x, 3, 2, 1, 0], 'F/A': [x, 0, 3, 2, 1, 1], 'F/C': [x, 3, 3, 2, 1, 1],
  G: [3, 2, 0, 0, 0, 3], G7: [3, 2, 0, 0, 0, 1], Gmaj7: [3, 2, 0, 0, 0, 2], Gsus4: [3, x, 0, 0, 1, 3],
  Gsus2: [3, 0, 0, 0, 3, 3], 'G/B': [x, 2, 0, 0, 0, 3], 'G/D': [x, x, 0, 0, 0, 3], G6: [3, 2, 0, 0, 0, 0],
  A: [x, 0, 2, 2, 2, 0], Am: [x, 0, 2, 2, 1, 0], A7: [x, 0, 2, 0, 2, 0], Am7: [x, 0, 2, 0, 1, 0],
  Amaj7: [x, 0, 2, 1, 2, 0], Asus2: [x, 0, 2, 2, 0, 0], Asus4: [x, 0, 2, 2, 3, 0], 'A/C#': [x, 4, 2, 2, 2, x],
  'Am/G': [3, 0, 2, 2, 1, 0], 'Am/C': [x, 3, 2, 2, 1, 0], Aadd9: [x, 0, 2, 4, 2, 0], 'A/E': [0, 0, 2, 2, 2, 0],
  B7: [x, 2, 1, 2, 0, 2],
};

// Movable barre shapes as offsets from the root's fret. Root on the low E string ("E shape")
// or on the A string ("A shape").
const E_SHAPES = {
  '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0],
  maj7: [0, x, 1, 1, 0, x], sus4: [0, 2, 2, 2, 0, 0], '7sus4': [0, 2, 0, 2, 0, 0], 5: [0, 2, 2, x, x, x],
  6: [0, x, -1, 1, 0, x], m6: [0, x, -1, 0, 0, x], 9: [0, x, 0, 1, 0, 2], dim7: [0, x, -1, 0, -1, x],
  m7b5: [0, x, 0, 0, -1, x], 13: [0, x, 0, 1, 2, x],
};
const A_SHAPES = {
  '': [x, 0, 2, 2, 2, 0], m: [x, 0, 2, 2, 1, 0], 7: [x, 0, 2, 0, 2, 0], m7: [x, 0, 2, 0, 1, 0],
  maj7: [x, 0, 2, 1, 2, 0], sus2: [x, 0, 2, 2, 0, 0], sus4: [x, 0, 2, 2, 3, 0], '7sus4': [x, 0, 2, 0, 3, 0],
  add9: [x, 0, 2, 4, 2, 0], 6: [x, 0, 2, 2, 2, 2], m6: [x, 0, 2, -1, 1, 0], 9: [x, 0, -1, 0, 0, x],
  maj9: [x, 0, -1, 1, 0, x], m9: [x, 0, -2, 0, 0, x], dim: [x, 0, 1, 2, 1, x], dim7: [x, 0, 1, -1, 1, x],
  m7b5: [x, 0, 1, 0, 1, x], aug: [x, 0, 3, 2, 2, x], madd9: [x, 0, 2, 4, 1, 0], 5: [x, 0, 2, 2, x, x],
  mmaj7: [x, 0, 2, 1, 1, 0], 11: [x, 0, 0, 0, 0, 0], 13: [x, 0, x, 0, 2, 2],
};

// Qualities we can't voice directly fall back to something close.
const FALLBACK = { 11: '7sus4', 13: '7', maj9: 'maj7', m9: 'm7', madd9: 'm', add9: '', sus2: '', aug: '', dim: 'm7b5' };

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function openLookup(rootPc, quality, bassPc) {
  for (const names of [SHARP_NAMES, FLAT_NAMES]) {
    const name = names[rootPc] + quality + (bassPc != null ? '/' + names[bassPc] : '');
    if (OPEN[name]) return OPEN[name].slice();
  }
  return null;
}

function movable(rootPc, quality) {
  const options = [];
  for (const [shapes, stringPc] of [[E_SHAPES, TUNING[0]], [A_SHAPES, TUNING[1]]]) {
    const offsets = shapes[quality];
    if (!offsets) continue;
    let fret = (rootPc - stringPc + 12) % 12;
    const minOffset = Math.min(...offsets.filter((o) => o != null));
    if (fret + minOffset < 0) fret += 12;
    options.push({ frets: offsets.map((o) => (o == null ? null : fret + o)), rootFret: fret });
  }
  if (!options.length) return null;
  // Prefer the lower position on the neck.
  options.sort((a, b) => a.rootFret - b.rootFret);
  return options[0].frets;
}

/** Try to put a slash chord's bass note on the low E or A string. */
function placeBass(frets, bassPc) {
  const used = frets.filter((f) => f != null && f > 0);
  const lo = used.length ? Math.min(...used) : 0;
  const hi = used.length ? Math.max(...used) : 0;
  const near = (f) => f === 0 || (f >= lo - 1 && f <= Math.max(hi, lo + 3));
  const lowest = frets.findIndex((f) => f != null);
  for (const s of [0, 1]) {
    if (s > lowest && frets[s] == null && s !== 0 && frets[0] != null) continue;
    const f = (bassPc - TUNING[s] + 12) % 12;
    const candidates = [f, f + 12].filter(near);
    if (!candidates.length) continue;
    const out = frets.slice();
    out[s] = candidates[0];
    for (let i = 0; i < s; i++) out[i] = null; // nothing lower than the bass
    return out;
  }
  return null;
}

/**
 * Guitar shape for a chord symbol.
 * Returns { frets, bassNote } where bassNote is set when a slash chord's bass couldn't be placed
 * (play the shape and let the bass player cover it), or null for things that aren't chords.
 */
export function guitarShape(symbol) {
  const info = chordTones(symbol);
  if (!info) return null;
  const c = parseChord(symbol);
  let quality = normalizeSuffix(c.suffix);
  if (!(quality in E_SHAPES) && !(quality in A_SHAPES) && !openLookup(info.root, quality, null)) quality = info.quality;

  // 1. Open shape including the bass note.
  if (info.bass != null && info.bass !== info.root) {
    const exact = openLookup(info.root, quality, info.bass);
    if (exact) return { frets: exact, bassNote: null };
  }
  // 2. Open shape or movable shape for the chord itself.
  let frets = openLookup(info.root, quality, null) || movable(info.root, quality);
  while (!frets && quality in FALLBACK) {
    quality = FALLBACK[quality];
    frets = openLookup(info.root, quality, null) || movable(info.root, quality);
  }
  if (!frets) frets = openLookup(info.root, '', null) || movable(info.root, '');

  // 3. Slash chords: move the bass onto a low string if it fits under the hand.
  if (info.bass != null && info.bass !== info.root) {
    const candidates = [placeBass(frets, info.bass), findVoicing(info)].filter(Boolean);
    if (candidates.length) {
      candidates.sort((a, b) => playability(a) - playability(b));
      return { frets: candidates[0], bassNote: null };
    }
    return { frets, bassNote: c.bass };
  }
  return { frets, bassNote: null };
}

/** Lower is easier: compact shapes low on the neck, more strings, no open strings mixed with high frets. */
function playability(fs) {
  const fretted = fs.filter((f) => f != null && f > 0);
  const sounding = fs.filter((f) => f != null).length;
  const min = fretted.length ? Math.min(...fretted) : 0;
  const span = fretted.length ? Math.max(...fretted) - min : 0;
  // Open strings above the bass don't sit well under a fretted shape from the 2nd fret up.
  const lowest = fs.findIndex((f) => f != null);
  const openHigh = min >= 2 ? fs.filter((f, i) => f === 0 && i > lowest).length : 0;
  return min + span * span * 1.5 - sounding * 2 + fretted.length + openHigh * 4;
}

/**
 * Search for a playable voicing with a given bass note: sounding strings are next to each other,
 * frets fit in a 4-fret window (plus open strings), and the essential chord tones are present.
 */
function findVoicing({ root, tones, bass, quality }) {
  const intervals = [...tones].map((t) => (t - root + 12) % 12);
  // Essential tones: everything except the fifth (and the 9th in big chords).
  const essential = [...tones].filter((t) => {
    const iv = (t - root + 12) % 12;
    return iv !== 7 || intervals.length <= 2;
  });
  let best = null;
  for (let pos = 0; pos <= 11; pos++) {
    const options = TUNING.map((open) => {
      const o = [null];
      for (let f = pos === 0 ? 0 : pos; f <= pos + 3; f++) if (tones.has((open + f) % 12) || (open + f) % 12 === bass) o.push(f);
      if (pos > 0 && (tones.has(open) || open === bass)) o.push(0);
      return o;
    });
    const frets = new Array(6);
    const walk = (s) => {
      if (s === 6) return consider(frets.slice(), pos);
      for (const f of options[s]) {
        frets[s] = f;
        walk(s + 1);
      }
    };
    const consider = (fs, p) => {
      const sounding = fs.map((f, i) => (f == null ? -1 : i)).filter((i) => i >= 0);
      if (sounding.length < 4) return;
      const first = sounding[0];
      const last = sounding[sounding.length - 1];
      if (last - first + 1 !== sounding.length) return; // no muted string in the middle
      const notes = sounding.map((i) => (TUNING[i] + fs[i]) % 12);
      if (notes[0] !== bass) return;
      if (notes.slice(1).some((n) => !tones.has(n))) return;
      if (!essential.every((t) => notes.includes(t) || t === bass)) return;
      const fretted = fs.filter((f) => f != null && f > 0);
      if (fretted.length > 4) {
        const min = Math.min(...fretted);
        if (fs.filter((f) => f === min).length < 2) return; // needs a barre
      }
      const score = playability(fs);
      if (!best || score < best.score) best = { frets: fs, score };
    };
    walk(0);
  }
  return best?.frets ?? null;
}

/** Pitch classes sounded by a fret pattern. */
export const soundedNotes = (frets) =>
  frets.map((f, s) => (f == null ? null : (TUNING[s] + f) % 12));

// ---------------------------------------------------------------- SVG diagram

/**
 * Draw a chord diagram. Options: { leftHanded }.
 * Shows five frets; when the shape sits above the 4th fret, the starting fret number is printed instead of the nut.
 */
export function chordDiagramSVG(name, shape, { leftHanded = false } = {}) {
  if (!shape) return '';
  const { frets, bassNote } = shape;
  const fretted = frets.filter((f) => f != null && f > 0);
  const maxF = fretted.length ? Math.max(...fretted) : 0;
  const minF = fretted.length ? Math.min(...fretted) : 0;
  const base = maxF <= 5 ? 1 : minF;
  const W = 84;
  const H = 104;
  const left = 16;
  const top = 26;
  const gap = 12;
  const fretH = 14;
  const strings = leftHanded ? [...frets].reverse() : frets;
  const sx = (i) => left + i * gap;
  const fy = (f) => top + (f - base + 0.5) * fretH;

  let out = `<svg class="chord-diagram" viewBox="0 0 ${W} ${H}" role="img" aria-label="${name} guitar chord: ${frets.map((f) => (f == null ? 'x' : f)).join(' ')}">`;
  // nut or base fret
  if (base === 1) out += `<rect x="${left - 1}" y="${top - 3}" width="${gap * 5 + 2}" height="3" class="nut"/>`;
  else out += `<text x="${left - 7}" y="${top + fretH * 0.5 + 3}" class="fret-num">${base}</text>`;
  // frets and strings
  for (let f = 0; f <= 5; f++) out += `<line x1="${left}" x2="${left + gap * 5}" y1="${top + f * fretH}" y2="${top + f * fretH}" class="grid"/>`;
  for (let s = 0; s < 6; s++) out += `<line x1="${sx(s)}" x2="${sx(s)}" y1="${top}" y2="${top + 5 * fretH}" class="grid"/>`;

  // barre: lowest fretted note on 2+ strings, with no open/muted string between
  const barreFret = minF;
  const onBarre = strings.map((f, i) => (f === barreFret ? i : -1)).filter((i) => i >= 0);
  let barre = null;
  if (barreFret > 0 && onBarre.length >= 2) {
    const [a, b] = [onBarre[0], onBarre[onBarre.length - 1]];
    // A barre runs from its lowest string through the high E and covers at least three strings.
    // Smaller groups on one fret (Em, A) are separate fingers.
    const highE = leftHanded ? 0 : 5;
    const reaches = leftHanded ? a === highE : b === highE;
    if (reaches && b - a >= 2 && strings.slice(a, b + 1).every((f) => f != null && f >= barreFret)) barre = [a, b];
  }
  if (barre) {
    out += `<rect x="${sx(barre[0]) - 4}" y="${fy(barreFret) - 4.5}" width="${sx(barre[1]) - sx(barre[0]) + 8}" height="9" rx="4.5" class="fdot"/>`;
  }
  strings.forEach((f, i) => {
    if (f == null) out += `<text x="${sx(i)}" y="${top - 8}" class="mark">×</text>`;
    else if (f === 0) out += `<circle cx="${sx(i)}" cy="${top - 11}" r="3" class="open"/>`;
    else if (!(barre && f === barreFret && i >= barre[0] && i <= barre[1])) out += `<circle cx="${sx(i)}" cy="${fy(f)}" r="4.5" class="fdot"/>`;
  });
  out += `</svg>`;
  return `<figure class="chord-figure"><figcaption>${name}</figcaption>${out}${bassNote ? `<span class="bass-note">bass: ${bassNote}</span>` : ''}</figure>`;
}
