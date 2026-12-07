// Export dialog: PDF or Word, for one song or a songbook of several.

import { $, toast, download, safeName, settings, saveSettings } from './ui.js';
import { KEYS, transposeKey, semitonesBetween } from './chords.js';
import { buildSongModel } from './export-model.js';
import { songsToDocx } from './export-docx.js';
import { songsToPDF } from './export-pdf.js';

const defaultPaper = () => (/^(en-US|en-CA|es-MX|fil|en-PH)/i.test(navigator.language || '') ? 'letter' : 'a4');

/**
 * songs: project objects. options:
 * - steps: transposition already chosen in the viewer (single song)
 * - bookTitle: name used for a songbook (collection name, "Finished songs"…)
 * - bookSubtitle: cover subtitle (defaults to the song count and today's date)
 * - stepsFor(song, index): per-song transposition, e.g. setlist key overrides (hides "finished only")
 */
export function openExportDialog(songs, { steps = 0, bookTitle = '', bookSubtitle = '', stepsFor = null } = {}) {
  const dlg = $('#export-dialog');
  const single = songs.length === 1;
  const prefs = Object.assign(
    { format: 'pdf', content: 'chords', columns: 1, size: 'medium', paper: defaultPaper(), diagrams: false, cover: true, finishedOnly: false },
    settings.exportPrefs || {},
  );
  const song = songs[0];
  const minor = single && /m$/.test(song.key || '');
  const keyOptions = KEYS.map((k) => (minor ? k + 'm' : k));
  const startKey = single ? transposeKey(song.key, steps) : '';
  const isFinished = (p) => p.status === 'done' || p.status === 'released';
  const finishedCount = songs.filter(isFinished).length;
  const showFinished = !single && !stepsFor;

  $('#export-title', dlg).textContent = single ? `Export “${song.title}”` : `Export ${songs.length} songs`;
  $('#export-body', dlg).innerHTML = `
    <div class="seg-choice" role="radiogroup" aria-label="Format">
      <label><input type="radio" name="ex-format" value="pdf" ${prefs.format === 'pdf' ? 'checked' : ''}><span><strong>PDF</strong><small>Print-ready, keeps the chart layout</small></span></label>
      <label><input type="radio" name="ex-format" value="docx" ${prefs.format === 'docx' ? 'checked' : ''}><span><strong>Word</strong><small>Editable .docx</small></span></label>
    </div>
    <div class="ex-grid">
      ${single ? `<label>Key
        <select id="ex-key">${keyOptions.map((k) => `<option ${semitonesBetween(k, startKey) === 0 ? 'selected' : ''}>${k}</option>`).join('')}</select>
      </label>` : ''}
      <label>Show
        <select id="ex-content">
          <option value="chords">Chords & lyrics</option>
          <option value="nashville">Nashville numbers</option>
          <option value="lyrics">Lyrics only</option>
        </select>
      </label>
      <label>Columns
        <select id="ex-columns"><option value="1">One</option><option value="2">Two</option></select>
      </label>
      <label>Text size
        <select id="ex-size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select>
      </label>
      <label>Paper
        <select id="ex-paper"><option value="letter">US Letter</option><option value="a4">A4</option></select>
      </label>
    </div>
    <label class="check-inline ex-pdf-only" ${settings.instrument === 'off' ? 'hidden' : ''}><input type="checkbox" id="ex-diagrams" ${prefs.diagrams ? 'checked' : ''}> Include guitar chord diagrams</label>
    ${single ? '' : `
      <label class="check-inline"><input type="checkbox" id="ex-cover" ${prefs.cover ? 'checked' : ''}> Start with a cover page and contents</label>
      ${showFinished ? `<label class="check-inline"><input type="checkbox" id="ex-finished" ${prefs.finishedOnly ? 'checked' : ''} ${finishedCount ? '' : 'disabled'}> Only finished songs (✅ Done &amp; 🚀 Released) <span class="muted">— ${finishedCount} of ${songs.length}</span></label>` : ''}`}
    ${single && !song.copyright ? `<p class="muted small">Tip: add a copyright or CCLI line on the song page and it will be printed at the bottom.</p>` : ''}`;

  $('#ex-content', dlg).value = prefs.content;
  $('#ex-columns', dlg).value = String(prefs.columns);
  $('#ex-size', dlg).value = prefs.size;
  $('#ex-paper', dlg).value = prefs.paper;
  const syncFormat = () => {
    const pdf = dlg.querySelector('[name="ex-format"]:checked').value === 'pdf';
    dlg.querySelectorAll('.ex-pdf-only').forEach((el) => el.classList.toggle('disabled', !pdf));
    $('#ex-diagrams', dlg).disabled = !pdf;
  };
  dlg.querySelectorAll('[name="ex-format"]').forEach((r) => (r.onchange = syncFormat));
  syncFormat();

  const go = $('#export-go', dlg);
  go.disabled = false;
  go.textContent = 'Download';
  go.onclick = async () => {
    const opts = {
      format: dlg.querySelector('[name="ex-format"]:checked').value,
      content: $('#ex-content', dlg).value,
      columns: Number($('#ex-columns', dlg).value),
      size: $('#ex-size', dlg).value,
      paper: $('#ex-paper', dlg).value,
      diagrams: $('#ex-diagrams', dlg).checked,
      cover: single ? false : $('#ex-cover', dlg).checked,
      finishedOnly: showFinished ? $('#ex-finished', dlg).checked : false,
    };
    settings.exportPrefs = { ...prefs, ...opts, cover: single ? prefs.cover : opts.cover, finishedOnly: showFinished ? opts.finishedOnly : prefs.finishedOnly };
    saveSettings();

    const chosen = opts.finishedOnly ? songs.filter(isFinished) : songs;
    if (!chosen.length) return toast('No songs to export', { error: true });
    const models = chosen.map((p, i) =>
      buildSongModel(p, {
        steps: single ? semitonesBetween(p.key, $('#ex-key', dlg).value) : stepsFor ? stepsFor(p, i) : 0,
        spelling: settings.spelling,
        content: opts.content,
        diagrams: opts.format === 'pdf' && opts.diagrams && settings.instrument !== 'off',
      }),
    );
    const name = single ? safeName(song.title) + (models[0].key !== song.key ? `-${models[0].key}` : '') : safeName(bookTitle || 'Songbook');
    const cover = !single && opts.cover
      ? { title: bookTitle || 'Songbook', subtitle: bookSubtitle || `${chosen.length} song${chosen.length === 1 ? '' : 's'} · ${new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}` }
      : null;
    go.disabled = true;
    go.textContent = 'Preparing…';
    try {
      const layout = { columns: opts.columns, size: opts.size, paper: opts.paper, cover };
      const blob = opts.format === 'pdf' ? await songsToPDF(models, layout) : songsToDocx(models, layout);
      download(blob, `${name}.${opts.format}`);
      toast(`${opts.format === 'pdf' ? 'PDF' : 'Word document'} ready`);
      dlg.close();
    } catch (err) {
      console.error(err);
      toast(err.message || 'Export failed', { error: true });
    } finally {
      go.disabled = false;
      go.textContent = 'Download';
    }
  };
  dlg.showModal();
}
