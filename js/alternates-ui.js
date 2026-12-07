// "Add alternate" button, alternates dialog and the alternates panel under an editor.

import { $, esc, icon, toast } from './ui.js';
import { uid } from './db.js';
import { resolveAlternates, swapAlternate, isLyricLine } from './alternates.js';

const stripChords = (s) => String(s).replace(/\[[^\]]*\]/g, '').trim();

/**
 * Wire alternates to a textarea.
 * - textarea: the editor; `field` is the project field it edits ('chart' or 'lyrics')
 * - panel: element where the list of alternates is drawn
 * - onChange(): called when project.alternates changes (so the caller can save)
 * Returns { refresh, addAtCursor, openForLine, byLine }.
 */
export function mountAlternates({ textarea, project, field, panel, onChange }) {
  let state = { byLine: new Map(), unattached: [] };

  const lineAtCursor = () => textarea.value.slice(0, textarea.selectionStart).split('\n').length - 1;

  function refresh() {
    project.alternates ??= [];
    state = resolveAlternates(textarea.value, project.alternates, field);
    if (state.changed) onChange();
    drawPanel();
    return state.byLine;
  }

  function drawPanel() {
    const entries = [...state.byLine.entries()].sort((a, b) => a[0] - b[0]);
    const total = entries.length + state.unattached.length;
    if (!total) {
      panel.innerHTML = '';
      return;
    }
    const wasOpen = panel.querySelector('details')?.open ?? true;
    panel.innerHTML = `
      <details class="alt-panel" ${wasOpen ? 'open' : ''}>
        <summary>⇄ Alternate lines <span class="muted">(${total})</span></summary>
        <ul>
          ${entries.map(([line, alt]) => `
            <li>
              <button class="alt-open" data-open-line="${line}">
                <span class="alt-main">${esc(stripChords(alt.line) || alt.line)}</span>
                <span class="muted small">${alt.options.length} alternate${alt.options.length === 1 ? '' : 's'} · line ${line + 1}</span>
              </button>
            </li>`).join('')}
          ${state.unattached.map((alt) => `
            <li class="alt-lost">
              <div>
                <span class="alt-main">${esc(stripChords(alt.line) || alt.line)}</span>
                <span class="muted small">This line was deleted or rewritten. Its alternates: ${alt.options.map((o) => `“${esc(stripChords(o))}”`).join(', ')}</span>
              </div>
              <button class="btn btn-sm" data-insert-lost="${esc(alt.id)}">Insert at cursor</button>
              <button class="btn btn-sm btn-icon danger" data-delete-lost="${esc(alt.id)}" aria-label="Delete these alternates">${icon('trash')}</button>
            </li>`).join('')}
        </ul>
      </details>`;
  }

  panel.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-line]');
    if (open) return openForLine(Number(open.dataset.openLine));
    const lostId = e.target.closest('[data-insert-lost]')?.dataset.insertLost;
    if (lostId) {
      const alt = project.alternates.find((a) => a.id === lostId);
      const pos = textarea.selectionStart;
      const before = textarea.value.slice(0, pos);
      const text = (before && !before.endsWith('\n') ? '\n' : '') + alt.line.trim() + '\n';
      textarea.setRangeText(text, pos, textarea.selectionEnd, 'end');
      textarea.dispatchEvent(new Event('input'));
      return;
    }
    const delId = e.target.closest('[data-delete-lost]')?.dataset.deleteLost;
    if (delId) {
      project.alternates = project.alternates.filter((a) => a.id !== delId);
      onChange();
      refresh();
    }
  });

  function addAtCursor() {
    const idx = lineAtCursor();
    const line = textarea.value.split('\n')[idx];
    if (!isLyricLine(line)) {
      toast('Put your cursor on a lyric line first, then tap “Add alternate”.', { error: true });
      return;
    }
    openForLine(idx, { startAdding: true });
  }

  function openForLine(lineIndex, { startAdding = false } = {}) {
    const dlg = $('#alt-dialog');
    const lines = () => textarea.value.split('\n');
    let alt = state.byLine.get(lineIndex);

    const draw = () => {
      const main = lines()[lineIndex];
      $('#alt-main', dlg).textContent = main.trim();
      $('#alt-options', dlg).innerHTML = alt?.options.length
        ? alt.options.map((o, i) => `
            <li>
              <span class="alt-text">${esc(o)}</span>
              <button type="button" class="btn btn-sm btn-primary" data-use="${i}">Use this</button>
              <button type="button" class="btn btn-sm btn-icon danger" data-remove="${i}" aria-label="Remove alternate">${icon('trash')}</button>
            </li>`).join('')
        : '<li class="muted">No alternates yet.</li>';
    };

    const input = $('#alt-input', dlg);
    input.value = startAdding ? lines()[lineIndex].trim() : '';
    draw();

    $('#alt-options', dlg).onclick = (e) => {
      const use = e.target.closest('[data-use]');
      const remove = e.target.closest('[data-remove]');
      if (use) {
        textarea.value = swapAlternate(textarea.value, alt, lineIndex, Number(use.dataset.use));
        textarea.dispatchEvent(new Event('input'));
        onChange();
        toast('Swapped in the alternate line');
        draw();
      } else if (remove) {
        alt.options.splice(Number(remove.dataset.remove), 1);
        if (!alt.options.length) {
          project.alternates = project.alternates.filter((a) => a !== alt);
          alt = null;
        }
        onChange();
        refresh();
        draw();
      }
    };

    $('#alt-add-form', dlg).onsubmit = (e) => {
      e.preventDefault();
      const text = input.value.trim();
      const main = lines()[lineIndex];
      if (!text) return;
      if (text === main.trim()) {
        toast('Change the line a little first — this is the same as the current line.', { error: true });
        return;
      }
      if (!alt) {
        alt = { id: uid(), field, line: main, options: [] };
        project.alternates.push(alt);
      }
      alt.options.push(text);
      input.value = '';
      onChange();
      refresh();
      draw();
      input.focus();
    };

    dlg.onclose = () => textarea.focus();
    dlg.showModal();
    if (startAdding) {
      input.focus();
      input.select();
    }
  }

  return { refresh, addAtCursor, openForLine, get byLine() { return state.byLine; } };
}
