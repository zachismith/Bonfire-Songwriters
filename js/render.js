// Chart rendering shared by the editor preview, chart viewer and exporters.

import { parseChart, transposeSource, transposeKey, keyUsesFlats, toNashville } from './chords.js';
import { esc } from './ui.js';

export const SAMPLE_CHART = `# Verse 1
[G]Embers in the [D/F#]dark, a [Em]spark between us
[C]Singing till the [G]morning [D]light

# Chorus
[C]Gather round the [G]fire
[D]Lift your voices [Em]higher
[C]Every song a [G]prayer we [D]bring`;

/**
 * Render chart source to HTML.
 * altLines: optional Map of source line number -> number of alternates, shown as a badge in the editor preview.
 */
export function chartHTML(source, { steps = 0, key, spelling = 'auto', nashville = false, lyricsOnly = false, altLines = null } = {}) {
  const targetKey = transposeKey(key, steps);
  const useFlats = spelling === 'flats' || (spelling === 'auto' && keyUsesFlats(targetKey));
  const transposed = transposeSource(source, steps, useFlats);
  const { sections } = parseChart(transposed);
  if (!sections.length) return '<p class="muted chart-empty">Nothing here yet — start typing in the editor.</p>';

  const chordLabel = (c) => (nashville ? toNashville(c, targetKey) : c);
  return sections
    .map(
      (s) => `
      <section class="chart-section">
        ${s.name ? `<h4 class="section-name">${esc(s.name)}</h4>` : ''}
        ${s.lines
          .map((l) => {
            if (l.type === 'blank') return '<div class="chart-blank"></div>';
            if (l.type === 'comment') return `<div class="chart-comment">${esc(l.text)}</div>`;
            const altLine = altLines && l.sourceLines?.find((n) => altLines.has(n));
            const badge = altLine != null
              ? `<button class="alt-badge" data-alt-line="${altLine}" title="Alternate lines">⇄ ${altLines.get(altLine)}</button>`
              : '';
            const hasChords = !lyricsOnly && l.segments.some((sg) => sg.chord);
            if (!hasChords) {
              const text = l.segments.map((sg) => sg.text).join('');
              if (lyricsOnly && !text.trim()) return '';
              return `<div class="chart-line">${esc(text)}${badge}</div>`;
            }
            const onlyChords = l.segments.every((sg) => !sg.text.trim());
            return `<div class="chart-line has-chords${onlyChords ? ' chords-only' : ''}">${l.segments
              .map(
                (sg) =>
                  `<span class="seg"><span class="chord"${sg.chord ? ` data-chord="${esc(sg.chord)}"` : ''}>${sg.chord ? esc(chordLabel(sg.chord)) : ''}</span><span class="lyric">${esc(sg.text) || '&nbsp;'}</span></span>`,
              )
              .join('')}${badge}</div>`;
          })
          .join('')}
      </section>`,
    )
    .join('');
}
