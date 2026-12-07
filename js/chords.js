// Chord parsing, transposition and chart parsing.
// Pure functions with no DOM access so they can be unit tested in Node.

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_INDEX = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

// Major keys conventionally written with flats.
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1, 6]); // F Bb Eb Ab Db Gb
// Minor keys conventionally written with flats (by tonic index): Dm Gm Cm Fm Bbm Ebm.
const FLAT_MINOR = new Set([2, 7, 0, 5, 10, 3]);

export const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Root, accidental, quality/extensions, optional slash bass.
const CHORD_RE = /^([A-G])([#b]?)([^/\s]*)(?:\/([A-G])([#b]?))?$/;
// Suffixes we accept as chord qualities (keeps lyric words like "Am I" safe in chord-line detection).
const SUFFIX_RE = /^(?:maj|min|m|M|dim|aug|sus|add|o|ø|\+|-|°|\d|\(|\)|#|b|alt|no|omit|,)*$/;

export function noteIndex(name) {
  return name in NOTE_INDEX ? NOTE_INDEX[name] : -1;
}

export function parseChord(text) {
  const m = CHORD_RE.exec(text.trim());
  if (!m) return null;
  const [, root, acc, suffix, bassRoot, bassAcc] = m;
  if (!SUFFIX_RE.test(suffix)) return null;
  return {
    root: root + acc,
    suffix,
    bass: bassRoot ? bassRoot + bassAcc : null,
  };
}

export function isChord(text) {
  return parseChord(text) !== null;
}

/** Does this key prefer flat spellings? Accepts "F", "Bb", "Dm", "C#m" etc. */
export function keyUsesFlats(key) {
  if (!key) return false;
  const m = /^([A-G][#b]?)(m(?!aj))?/.exec(key.trim());
  if (!m) return false;
  const idx = noteIndex(m[1]);
  if (idx < 0) return false;
  if (m[1].endsWith('b')) return true;
  if (m[1].endsWith('#')) return false;
  return m[2] ? FLAT_MINOR.has(idx) : FLAT_MAJOR.has(idx);
}

function spell(idx, useFlats) {
  const i = ((idx % 12) + 12) % 12;
  return (useFlats ? FLATS : SHARPS)[i];
}

/**
 * Transpose a single chord symbol by `steps` semitones.
 * `useFlats` decides accidental spelling; unparseable text is returned unchanged.
 */
export function transposeChord(text, steps, useFlats = false) {
  const c = parseChord(text);
  if (!c) return text;
  const root = spell(noteIndex(c.root) + steps, useFlats);
  const bass = c.bass ? '/' + spell(noteIndex(c.bass) + steps, useFlats) : '';
  return root + c.suffix + bass;
}

/** Transpose a key name ("G", "Bbm") and return it spelled conventionally. */
export function transposeKey(key, steps) {
  if (!key) return key;
  const m = /^([A-G][#b]?)(.*)$/.exec(key.trim());
  if (!m || noteIndex(m[1]) < 0) return key;
  const minor = /^m(?!aj)/.test(m[2]);
  const idx = noteIndex(m[1]) + steps;
  // Pick the spelling whose resulting key is conventional.
  const flat = spell(idx, true) + m[2];
  const sharp = spell(idx, false) + m[2];
  if (flat === sharp) return flat;
  const i = ((idx % 12) + 12) % 12;
  // Minor: C#m, F#m, G#m but Ebm, Bbm. Major: Db, Eb, Ab, Bb but F#.
  if (minor) return i === 3 || i === 10 ? flat : sharp;
  return i === 6 ? sharp : flat;
}

/** Semitone distance from one key to another (0..11). */
export function semitonesBetween(fromKey, toKey) {
  const a = noteIndex((/^[A-G][#b]?/.exec(fromKey || '') || [''])[0]);
  const b = noteIndex((/^[A-G][#b]?/.exec(toKey || '') || [''])[0]);
  if (a < 0 || b < 0) return 0;
  return (((b - a) % 12) + 12) % 12;
}

/** A line made only of chord symbols (and bar/repeat marks) — the "chords over lyrics" style. */
export function isChordLine(line) {
  const tokens = line.trim().split(/\s+/).filter((t) => t && !/^[|:/\-x\d()]+$/i.test(t));
  if (!tokens.length) return false;
  return tokens.every(isChord);
}

/** Convert a chord line + lyric line pair into ChordPro-style inline chords. */
function mergeChordLine(chordLine, lyricLine) {
  const chords = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(chordLine))) chords.push({ pos: m.index, text: m[0] });
  let lyric = lyricLine;
  const maxPos = chords.length ? chords[chords.length - 1].pos : 0;
  if (lyric.length < maxPos) lyric = lyric.padEnd(maxPos, ' ');
  // Insert from the end so earlier positions stay valid.
  for (let i = chords.length - 1; i >= 0; i--) {
    const { pos, text } = chords[i];
    const token = isChord(text) ? `[${text}]` : text === '|' ? '' : `[${text}]`;
    lyric = lyric.slice(0, pos) + token + lyric.slice(pos);
  }
  return lyric.replace(/\s+$/, '');
}

const DIRECTIVE_RE = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/i;
const SECTION_NAMES = {
  start_of_verse: 'Verse', sov: 'Verse',
  start_of_chorus: 'Chorus', soc: 'Chorus',
  start_of_bridge: 'Bridge', sob: 'Bridge',
  start_of_tab: 'Tab', sot: 'Tab',
};

/**
 * Parse chart text into { meta, sections }.
 * Supports ChordPro ({title:}, {key:}, {c:}, {soc}, [G]inline chords),
 * "# Section" / "[Verse 1]" headings, and chords-over-lyrics plain text.
 * Each section: { name, lines: [ { type: 'lyric', segments: [{chord, text}], sourceLines: [lineNo] } | { type: 'comment', text } | { type: 'blank' } ] }
 */
export function parseChart(source) {
  const meta = {};
  const sections = [];
  let current = { name: '', lines: [] };
  const push = () => {
    if (current.name || current.lines.some((l) => l.type !== 'blank')) sections.push(current);
  };
  const startSection = (name) => {
    push();
    current = { name, lines: [] };
  };

  const raw = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    const trimmed = line.trim();

    if (!trimmed) {
      current.lines.push({ type: 'blank' });
      continue;
    }

    const d = DIRECTIVE_RE.exec(trimmed);
    if (d) {
      const name = d[1].toLowerCase();
      const value = d[2] || '';
      if (['title', 't', 'subtitle', 'st', 'artist', 'key', 'tempo', 'time', 'capo', 'composer', 'lyricist'].includes(name)) {
        const k = { t: 'title', st: 'subtitle' }[name] || name;
        meta[k] = value;
      } else if (name in SECTION_NAMES) {
        startSection(value || SECTION_NAMES[name]);
      } else if (/^end_of_|^eo[cvbt]$/.test(name)) {
        // Section end markers need no action.
      } else if (['c', 'comment', 'ci', 'comment_italic', 'cb', 'comment_box'].includes(name)) {
        // A comment on its own line that looks like a section label starts a section.
        if (/^(intro|verse|pre-?chorus|chorus|bridge|tag|outro|interlude|instrumental|turnaround|ending|refrain|vamp)\b/i.test(value)) {
          startSection(value);
        } else {
          current.lines.push({ type: 'comment', text: value });
        }
      }
      continue;
    }

    // "# Verse 1" or "[Verse 1]" (when the bracket text is not a chord) as a section heading.
    const heading = /^#{1,3}\s+(.+)$/.exec(trimmed) || /^\[([^\]]+)\]$/.exec(trimmed);
    if (heading && !isChord(heading[1])) {
      startSection(heading[1].trim());
      continue;
    }
    // "Verse 1:" style heading.
    const colonHeading = /^((?:intro|verse|pre-?chorus|chorus|bridge|tag|outro|interlude|instrumental|turnaround|ending|refrain|vamp)[^:]{0,20}):$/i.exec(trimmed);
    if (colonHeading) {
      startSection(colonHeading[1].trim());
      continue;
    }

    let text = line;
    // Source line numbers this rendered line came from (two when a chord line merges into a lyric line).
    const sourceLines = [i];
    if (isChordLine(line)) {
      const next = raw[i + 1];
      if (next !== undefined && next.trim() && !isChordLine(next) && !DIRECTIVE_RE.test(next.trim())) {
        text = mergeChordLine(line, next);
        i++;
        sourceLines.push(i);
      } else {
        text = line.trim().split(/\s+/).map((c) => (isChord(c) ? `[${c}]` : c)).join(' ');
      }
    }
    current.lines.push({ type: 'lyric', segments: splitInline(text), sourceLines });
  }
  push();

  // Trim leading/trailing blanks in each section.
  for (const s of sections) {
    while (s.lines.length && s.lines[0].type === 'blank') s.lines.shift();
    while (s.lines.length && s.lines[s.lines.length - 1].type === 'blank') s.lines.pop();
  }
  return { meta, sections };
}

/** Split "[G]Amazing [C]grace" into [{chord:'G', text:'Amazing '}, {chord:'C', text:'grace'}]. */
export function splitInline(text) {
  const segments = [];
  const re = /\[([^\]]*)\]/g;
  let last = 0;
  let chord = null;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(last, m.index);
    if (before || chord !== null) segments.push({ chord, text: before });
    chord = m[1];
    last = re.lastIndex;
  }
  const rest = text.slice(last);
  if (rest || chord !== null) segments.push({ chord, text: rest });
  // Drop an empty leading segment created by a chord at position 0.
  return segments.filter((s, idx) => !(idx === 0 && s.chord === null && s.text === ''));
}

/** Transpose every chord inside chart source text (inline [chords] and chord-only lines). */
export function transposeSource(source, steps, useFlats) {
  if (!steps) return source;
  return String(source)
    .split('\n')
    .map((line) => {
      if (/^\s*\{\s*key\s*:/i.test(line)) {
        return line.replace(/(:\s*)([^}]+?)(\s*\})/, (_, a, k, b) => a + transposeKey(k, steps) + b);
      }
      if (isChordLine(line)) {
        return line.replace(/\S+/g, (t) => transposeChord(t, steps, useFlats));
      }
      return line.replace(/\[([^\]]+)\]/g, (whole, c) => (isChord(c) ? `[${transposeChord(c, steps, useFlats)}]` : whole));
    })
    .join('\n');
}

/** Nashville number for a chord relative to a key, e.g. ("D", "G") -> "5". */
export function toNashville(chordText, key) {
  const c = parseChord(chordText);
  const k = /^([A-G][#b]?)/.exec(key || '');
  if (!c || !k) return chordText;
  const degreeNames = ['1', 'b2', '2', 'b3', '3', '4', '#4', '5', 'b6', '6', 'b7', '7'];
  const deg = (i) => degreeNames[(((noteIndex(i) - noteIndex(k[1])) % 12) + 12) % 12];
  return deg(c.root) + c.suffix + (c.bass ? '/' + deg(c.bass) : '');
}
