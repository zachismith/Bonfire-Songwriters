// Alternate lyric lines.
// Stored on the project as: alternates: [{ id, field: 'chart' | 'lyrics', line, options: [string] }]
// `line` is the current text of the main line; it's how an alternate finds its line again after edits.

import { isChord } from './chords.js';

const stripChords = (s) => String(s).replace(/\[[^\]]*\]/g, '').trim().toLowerCase();
const words = (s) => new Set(stripChords(s).split(/[^\p{L}\p{N}']+/u).filter(Boolean));

/** Word overlap between two lines (0..1), ignoring chords and case. */
export function similarity(a, b) {
  const A = words(a);
  const B = words(b);
  if (!A.size && !B.size) return 1;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / new Set([...A, ...B]).size;
}

/** Is this a line you can attach alternates to (not blank, a heading or a directive)? */
export function isLyricLine(line) {
  const t = String(line || '').trim();
  if (!t) return false;
  if (/^\{.*\}$/.test(t) || /^#{1,3}\s/.test(t)) return false;
  const bracket = /^\[([^\]]+)\]$/.exec(t);
  if (bracket && !isChord(bracket[1])) return false; // [Chorus]
  if (/^[^:]{1,30}:$/.test(t)) return false; // Verse 1:
  return true;
}

/**
 * Work out which line each alternate belongs to.
 * Exact text matches win; otherwise the most similar unclaimed line (≥ 50% word overlap) is used
 * and the alternate's `line` is updated to follow the edit.
 * Returns { byLine: Map<lineIndex, alt>, unattached: alt[], changed: boolean }.
 */
export function resolveAlternates(text, alternates = [], field = 'chart') {
  const lines = String(text || '').split('\n');
  const byLine = new Map();
  const unattached = [];
  let changed = false;
  const mine = alternates.filter((a) => a.field === field);

  // Pass 1: exact matches.
  const pending = [];
  for (const alt of mine) {
    const idx = lines.findIndex((l, i) => !byLine.has(i) && l.trim() === alt.line.trim());
    if (idx >= 0) byLine.set(idx, alt);
    else pending.push(alt);
  }
  // Pass 2: fuzzy matches for lines that were edited.
  for (const alt of pending) {
    let best = -1;
    let bestScore = 0.5;
    lines.forEach((l, i) => {
      if (byLine.has(i) || !isLyricLine(l)) return;
      const score = similarity(l, alt.line);
      if (score >= bestScore) {
        best = i;
        bestScore = score;
      }
    });
    if (best >= 0) {
      byLine.set(best, alt);
      alt.line = lines[best];
      changed = true;
    } else {
      unattached.push(alt);
    }
  }
  return { byLine, unattached, changed };
}

/**
 * Swap option `optionIndex` into the text at `lineIndex`.
 * The old main line takes the option's place in the list. Returns the new text.
 */
export function swapAlternate(text, alt, lineIndex, optionIndex) {
  const lines = String(text).split('\n');
  const current = lines[lineIndex];
  const chosen = alt.options[optionIndex];
  // Keep the original indentation.
  const indent = (current.match(/^\s*/) || [''])[0];
  lines[lineIndex] = indent + chosen.trim();
  alt.options[optionIndex] = current.trim();
  alt.line = lines[lineIndex];
  return lines.join('\n');
}
