// Chord diagram UI: popover for a single chord, a strip of every chord in a song, and the editor's chord palette.

import { esc, settings } from './ui.js';
import { guitarShape, chordDiagramSVG } from './guitar.js';
import { transposeChord, transposeKey, keyUsesFlats } from './chords.js';
import { diatonicChords, commonExtras, usedChords } from './theory.js';

export const diagramsEnabled = () => settings.instrument !== 'off';

/** The shape to show for a chord, given a capo (shapes are played capo-relative). */
export function shapeName(chord, capo = 0, key = '') {
  if (!capo) return chord;
  return transposeChord(chord, -capo, keyUsesFlats(transposeKey(key, -capo)));
}

export function diagramHTML(chord) {
  return chordDiagramSVG(esc(chord), guitarShape(chord), { leftHanded: settings.leftHanded });
}

/** Strip of diagrams for every chord in (already transposed) chart source. */
export function diagramStripHTML(source, { capo = 0, key = '' } = {}) {
  if (!diagramsEnabled()) return '';
  const chords = usedChords(source);
  if (!chords.length) return '';
  const shapes = [...new Set(chords.map((c) => shapeName(c, capo, key)))].filter((c) => guitarShape(c));
  return `
    <div class="diagram-strip" aria-label="Chord diagrams">
      ${capo ? `<p class="muted small strip-note">Capo ${capo} — shapes shown as you play them</p>` : ''}
      <div class="diagram-row">${shapes.map(diagramHTML).join('')}</div>
    </div>`;
}

// ---------------------------------------------------------------- popover

let pop;
function closePopover() {
  pop?.remove();
  pop = null;
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onEsc);
  window.removeEventListener('scroll', closePopover, true);
}
const onOutside = (e) => pop && !pop.contains(e.target) && !e.target.closest('[data-diagram]') && closePopover();
const onEsc = (e) => e.key === 'Escape' && closePopover();

/** Show a chord diagram next to `anchor`. Optional `note` is shown under the diagram. */
export function showDiagramPopover(anchor, chord, { note = '' } = {}) {
  closePopover();
  if (!diagramsEnabled() || !guitarShape(chord)) return;
  pop = document.createElement('div');
  pop.className = 'diagram-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `${chord} chord diagram`);
  pop.innerHTML = diagramHTML(chord) + (note ? `<p class="muted small">${esc(note)}</p>` : '');
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = r.bottom + 8;
  if (top + h > innerHeight - 8) top = r.top - h - 8;
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.max(8, top)}px`;
  setTimeout(() => {
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('scroll', closePopover, true);
  });
}
export { closePopover };

// ---------------------------------------------------------------- editor chord palette

/** Chord palette HTML for the editor: chords in the key, common extras, and chords already in the song. */
export function paletteHTML(key, source) {
  const chip = ({ chord, label }) =>
    `<button type="button" class="chord-chip" data-insert="${esc(chord)}" data-diagram="${esc(chord)}" title="Insert [${esc(chord)}]"><b>${esc(chord)}</b>${label ? `<small>${esc(label)}</small>` : ''}</button>`;
  const inSong = usedChords(source);
  return `
    <div class="palette-row"><span class="palette-label">In ${esc(key)}</span>${diatonicChords(key).map(chip).join('')}</div>
    <div class="palette-row"><span class="palette-label">Also common</span>${commonExtras(key).map(chip).join('')}</div>
    ${inSong.length ? `<div class="palette-row"><span class="palette-label">In this song</span>${inSong.map((c) => chip({ chord: c })).join('')}</div>` : ''}`;
}
