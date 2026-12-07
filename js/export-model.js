// Turns a song into a format-neutral model for the PDF and Word exporters. No DOM access (unit tested in Node).

import { parseChart, transposeSource, transposeKey, keyUsesFlats, toNashville, transposeChord } from './chords.js';
import { usedChords } from './theory.js';
import { guitarShape } from './guitar.js';

/**
 * options: { steps = 0, spelling = 'auto', content: 'chords' | 'lyrics' | 'nashville', diagrams = false }
 * Returns { title, artist, key, meta: [string], copyright, sections, diagrams: [{ name, frets }] }
 * where sections = [{ name, lines: [{ type: 'lyric', segments: [{ chord, text }] } | { type: 'comment', text }] }].
 */
export function buildSongModel(project, { steps = 0, spelling = 'auto', content = 'chords', diagrams = false } = {}) {
  const key = transposeKey(project.key, steps);
  const useFlats = spelling === 'flats' || (spelling === 'auto' && keyUsesFlats(key));
  const source = transposeSource(project.chart || '', steps, useFlats);
  const { sections } = parseChart(source);
  const lyricsOnly = content === 'lyrics';

  const out = sections.map((s) => ({
    name: s.name,
    lines: s.lines
      .filter((l) => l.type !== 'blank')
      .map((l) => {
        if (l.type === 'comment') return { type: 'comment', text: l.text };
        const segments = l.segments.map((sg) => ({
          chord: lyricsOnly || !sg.chord ? null : content === 'nashville' ? toNashville(sg.chord, key) : sg.chord,
          text: sg.text,
        }));
        return { type: 'lyric', segments: lyricsOnly ? [{ chord: null, text: segments.map((s) => s.text).join('') }] : segments };
      })
      // In lyrics-only mode, chord-only lines (intros, turnarounds) disappear.
      .filter((l) => l.type !== 'lyric' || l.segments.some((sg) => sg.chord || sg.text.trim())),
  })).filter((s) => s.name || s.lines.length);

  const capo = Number(project.capo) || 0;
  const meta = [`Key of ${key}`];
  if (capo) meta.push(`Capo ${capo} (play ${transposeKey(key, -capo)} shapes)`);
  if (project.tempo) meta.push(`${project.tempo} BPM`);
  if (project.timeSignature) meta.push(project.timeSignature);

  let diagramList = [];
  if (diagrams && !lyricsOnly) {
    const capoFlats = keyUsesFlats(transposeKey(key, -capo));
    const names = usedChords(source).map((c) => (capo ? transposeChord(c, -capo, capoFlats) : c));
    diagramList = [...new Set(names)]
      .map((name) => ({ name, shape: guitarShape(name) }))
      .filter((d) => d.shape)
      .map((d) => ({ name: d.name, frets: d.shape.frets }));
  }

  return {
    title: project.title || 'Untitled Song',
    artist: project.artist || '',
    key,
    meta,
    copyright: project.copyright || '',
    sections: out,
    diagrams: diagramList,
    capo,
  };
}

/**
 * Lay out one chord/lyric line in fixed-width columns (for monospaced output such as Word),
 * wrapping at `maxCols`. Returns rows: [{ chords: string, lyrics: string }].
 */
export function monoRows(segments, maxCols = 80) {
  // Break into word tokens; a chord stays with the first word of its segment.
  const tokens = [];
  for (const sg of segments) {
    const words = sg.text.match(/\S+\s*|\s+/g) || [''];
    words.forEach((w, i) => tokens.push({ chord: i === 0 ? sg.chord : null, text: w }));
  }
  const rows = [];
  let chords = '';
  let lyrics = '';
  const flush = () => {
    if (chords.trim() || lyrics.trim()) rows.push({ chords: chords.replace(/\s+$/, ''), lyrics: lyrics.replace(/\s+$/, '') });
    chords = '';
    lyrics = '';
  };
  tokens.forEach((t, i) => {
    // Chord-only tokens (turnarounds like "G  D/F#  Em") get extra space between chords.
    const chord = t.chord ? t.chord + (t.text.trim() ? ' ' : '   ') : '';
    // A chord longer than its word pushes the next word along; mid-word, fill with a hyphen so it still reads as one word.
    const next = tokens[i + 1];
    const midWord = !/\s$/.test(t.text) && next && /^\S/.test(next.text);
    let text = t.text;
    if (chord.length > text.length) text = text.padEnd(chord.length, midWord ? '-' : ' ');
    const width = text.length;
    if (lyrics.length && lyrics.length + width > maxCols) flush();
    const col = lyrics.length;
    chords = chords.padEnd(col, ' ') + chord;
    lyrics += text;
  });
  flush();
  return rows.length ? rows : [{ chords: '', lyrics: '' }];
}

/** Characters the standard PDF fonts can't draw, replaced with close equivalents. */
export function pdfSafe(text) {
  return String(text ?? '')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}
