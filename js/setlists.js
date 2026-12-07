// Setlists: home-page strip and the setlist editor (#/s/:id).

import * as db from './db.js';
import { KEYS, semitonesBetween } from './chords.js';
import { openExportDialog } from './export-ui.js';
import { parseLength, formatLength, setLength, moveItem, setDateLabel, sortSetlists } from './setlist-model.js';
import { $, $$, view, esc, toast, icon } from './ui.js';

const itemId = () => Math.random().toString(36).slice(2, 10);

/** Semitones from the song's key to the setlist key (kept within -6..+5). */
export function itemSteps(project, item) {
  if (!item?.key || !project) return 0;
  const n = semitonesBetween(project.key, item.key);
  return ((((n + 6) % 12) + 12) % 12) - 6;
}

const keyChoices = (project) => KEYS.map((k) => (/m$/.test(project.key || '') ? k + 'm' : k));

function lengthSummary(set, byId) {
  const { total, missing } = setLength(set.items, byId);
  if (!set.items.length) return 'No songs yet';
  const n = `${set.items.length} song${set.items.length === 1 ? '' : 's'}`;
  if (!total) return n;
  return `${n} · ${formatLength(total)}${missing ? `+ <span class="muted">(${missing} without a length)</span>` : ''}`;
}

/** HTML for the setlists strip on the home page. */
export function setlistStripHTML(setlists, projects) {
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  const sorted = sortSetlists(setlists);
  return `
    <section class="setlists-strip" aria-label="Setlists">
      <div class="section-head"><h2>Setlists</h2></div>
      <div class="setlist-row">
        ${sorted.map((s) => `
          <a class="setlist-card" href="#/s/${esc(s.id)}">
            <span class="setlist-date">${s.date ? esc(setDateLabel(s.date)) : 'No date'}</span>
            <strong>${esc(s.name)}</strong>
            <span class="muted small">${lengthSummary(s, byId)}</span>
          </a>`).join('')}
        <button class="setlist-card setlist-new" data-action="new-setlist">${icon('plus')} New setlist</button>
      </div>
    </section>`;
}

export async function createSetlist() {
  const set = await db.saveSetlist({ name: 'New setlist' });
  sessionStorage.setItem('bonfire.focusTitle', set.id);
  location.hash = `#/s/${set.id}`;
}

/**
 * The setlist editor. `pickSongs(projects, selectedIds, title)` is the shared song picker from app.js.
 * Returns nothing; sets view.onclick.
 */
export async function renderSetlist(id, { pickSongs, renderNotFound }) {
  const set = await db.getSetlist(id);
  if (!set) return renderNotFound();
  const projects = await db.listProjects();
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  // Drop items whose song was deleted elsewhere.
  set.items = set.items.filter((it) => byId[it.projectId]);
  document.title = `${set.name} · Bonfire Songwriters`;

  let saveTimer = null;
  const save = (delay = 400) => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => db.saveSetlist(set).catch(console.error), delay);
  };

  view.innerHTML = `
    <div class="project-head">
      <a class="back" href="#/">${icon('back')} All songs</a>
      <div class="title-row">
        <span class="setlist-icon">${icon('list')}</span>
        <input id="s-name" class="title-input" value="${esc(set.name)}" aria-label="Setlist name" placeholder="Setlist name">
        <div class="title-actions">
          <button class="btn" data-act="add">${icon('plus')} Add songs</button>
          <button class="btn btn-primary" data-act="stage">${icon('play')} Stage mode</button>
          <details class="menu">
            <summary class="btn btn-icon" aria-label="More actions">${icon('more')}</summary>
            <div class="menu-list">
              <button data-act="export">${icon('download')} Export set packet (PDF / Word)…</button>
              <button data-act="duplicate">${icon('copy')} Duplicate setlist</button>
              <button data-act="delete" class="danger">${icon('trash')} Delete setlist</button>
            </div>
          </details>
        </div>
      </div>
      <div class="meta-row">
        <label>Date<input id="s-date" type="date" value="${esc(set.date || '')}"></label>
        <label class="grow">Set notes<input id="s-notes" value="${esc(set.notes || '')}" placeholder="Venue, call time, who's on keys…"></label>
        <div class="meta-field"><span class="meta-label">Running time</span><span id="s-length" class="set-length"></span></div>
      </div>
    </div>
    <ol id="set-items" class="set-items"></ol>`;

  const nameInput = $('#s-name');
  if (sessionStorage.getItem('bonfire.focusTitle') === set.id) {
    sessionStorage.removeItem('bonfire.focusTitle');
    nameInput.focus();
    nameInput.select();
  }
  nameInput.addEventListener('input', () => {
    set.name = nameInput.value.trim() || 'Untitled setlist';
    document.title = `${set.name} · Bonfire Songwriters`;
    save();
  });
  $('#s-date').addEventListener('change', (e) => {
    set.date = e.target.value;
    save(0);
  });
  $('#s-notes').addEventListener('input', (e) => {
    set.notes = e.target.value;
    save();
  });

  const list = $('#set-items');
  const drawLength = () => ($('#s-length').innerHTML = lengthSummary(set, byId));
  const draw = () => {
    drawLength();
    if (!set.items.length) {
      list.innerHTML = `<li class="empty empty-wide"><div class="empty-art">${icon('list')}</div><h3>No songs in this set yet</h3>
        <p>Add songs, put them in order, pick a key for each, then open stage mode when it's time to play.</p>
        <button class="btn btn-primary" data-act="add">${icon('plus')} Add songs</button></li>`;
      return;
    }
    list.innerHTML = set.items.map((it, i) => {
      const p = byId[it.projectId];
      const steps = itemSteps(p, it);
      const last = i === set.items.length - 1;
      return `
      <li class="set-item" draggable="true" data-index="${i}">
        <div class="set-row">
          <span class="grip" title="Drag to reorder" aria-hidden="true">${icon('grip')}</span>
          <span class="set-num">${i + 1}</span>
          <div class="set-song">
            <a href="#/p/${esc(p.id)}/view" class="set-title">${esc(p.title)}</a>
            ${p.artist ? `<span class="muted small">${esc(p.artist)}</span>` : ''}
          </div>
          <label class="set-key">Key
            <select data-field="key" data-index="${i}" aria-label="Key for ${esc(p.title)}">
              <option value="">${esc(p.key)} (original)</option>
              ${keyChoices(p).filter((k) => semitonesBetween(k, p.key) !== 0).map((k) => `<option ${it.key && semitonesBetween(k, it.key) === 0 ? 'selected' : ''}>${k}</option>`).join('')}
            </select>
            ${steps ? `<span class="steps-badge">${steps > 0 ? '+' : ''}${steps}</span>` : ''}
          </label>
          <label class="set-len">Length<input data-field="length" data-index="${i}" value="${esc(p.length || '')}" placeholder="4:30" class="w-sm" inputmode="numeric"></label>
          <div class="set-move">
            <button class="btn btn-icon btn-sm" data-move="-1" data-index="${i}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
            <button class="btn btn-icon btn-sm" data-move="1" data-index="${i}" aria-label="Move down" ${last ? 'disabled' : ''}>${icon('down')}</button>
            <button class="btn btn-icon btn-sm btn-ghost" data-remove="${i}" aria-label="Remove ${esc(p.title)} from the set">${icon('close')}</button>
          </div>
        </div>
        ${last ? '' : `<label class="set-transition"><span>${icon('next')}</span><input data-field="note" data-index="${i}" value="${esc(it.note || '')}" placeholder="Transition into the next song (e.g. “keys pad in E, count in 4”)"></label>`}
      </li>`;
    }).join('');
  };
  draw();

  // Inline edits: key override, length (saved on the song), transition note.
  list.addEventListener('change', async (e) => {
    const f = e.target.dataset.field;
    const it = set.items[Number(e.target.dataset.index)];
    if (!f || !it) return;
    if (f === 'key') {
      it.key = e.target.value || null;
      save(0);
      draw();
    } else if (f === 'length') {
      const p = byId[it.projectId];
      const secs = parseLength(e.target.value);
      if (e.target.value.trim() && secs == null) {
        toast('Use minutes:seconds, like 4:30', { error: true });
        e.target.value = p.length || '';
        return;
      }
      p.length = secs == null ? '' : formatLength(secs);
      e.target.value = p.length;
      await db.saveProject(p, { touch: false });
      drawLength();
    }
  });
  list.addEventListener('input', (e) => {
    if (e.target.dataset.field !== 'note') return;
    set.items[Number(e.target.dataset.index)].note = e.target.value;
    save();
  });

  // Drag and drop reordering.
  let dragFrom = null;
  list.addEventListener('dragstart', (e) => {
    const li = e.target.closest?.('.set-item');
    if (!li || e.target.matches?.('input, select')) return;
    dragFrom = Number(li.dataset.index);
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragFrom));
  });
  list.addEventListener('dragover', (e) => {
    if (dragFrom == null) return;
    e.preventDefault();
    const li = e.target.closest('.set-item');
    $$('.set-item', list).forEach((el) => el.classList.toggle('drop-target', el === li && Number(li.dataset.index) !== dragFrom));
  });
  list.addEventListener('drop', (e) => {
    const li = e.target.closest('.set-item');
    if (dragFrom == null || !li) return;
    e.preventDefault();
    const to = Number(li.dataset.index);
    if (to !== dragFrom) {
      set.items = moveItem(set.items, dragFrom, to);
      save(0);
    }
    dragFrom = null;
    draw();
  });
  list.addEventListener('dragend', () => {
    dragFrom = null;
    $$('.set-item', list).forEach((el) => el.classList.remove('dragging', 'drop-target'));
  });

  view.onclick = async (e) => {
    const mv = e.target.closest('[data-move]');
    if (mv) {
      const i = Number(mv.dataset.index);
      set.items = moveItem(set.items, i, i + Number(mv.dataset.move));
      save(0);
      draw();
      $(`[data-move="${mv.dataset.move}"][data-index="${i + Number(mv.dataset.move)}"]`)?.focus();
      return;
    }
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      set.items.splice(Number(rm.dataset.remove), 1);
      save(0);
      return draw();
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    e.target.closest('details')?.removeAttribute('open');
    if (act === 'add') {
      const current = set.items.map((it) => it.projectId);
      const chosen = await pickSongs(projects, current, `Songs in “${set.name}”`);
      if (!chosen) return;
      // Keep the existing order; new songs go to the end in the order they appear in the list.
      set.items = set.items.filter((it) => chosen.includes(it.projectId));
      for (const pid of chosen) {
        if (!set.items.some((it) => it.projectId === pid)) set.items.push({ id: itemId(), projectId: pid, key: null, note: '' });
      }
      save(0);
      draw();
    } else if (act === 'stage') {
      if (!set.items.length) return toast('Add some songs first');
      clearTimeout(saveTimer);
      await db.saveSetlist(set);
      location.hash = `#/stage/s/${set.id}/0`;
    } else if (act === 'export') {
      if (!set.items.length) return toast('This setlist is empty');
      const songs = set.items.map((it) => byId[it.projectId]);
      const subtitle = [set.date ? setDateLabel(set.date) : '', `${songs.length} song${songs.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
      openExportDialog(songs, { bookTitle: set.name, bookSubtitle: subtitle, stepsFor: (_p, i) => itemSteps(songs[i], set.items[i]) });
    } else if (act === 'duplicate') {
      clearTimeout(saveTimer);
      await db.saveSetlist(set);
      const { id: _old, createdAt: _c, ...rest } = set;
      const copy = await db.saveSetlist({ ...rest, name: `${set.name} (copy)`, items: set.items.map((it) => ({ ...it, id: itemId() })) });
      toast('Setlist duplicated');
      location.hash = `#/s/${copy.id}`;
    } else if (act === 'delete') {
      if (!confirm(`Delete the setlist “${set.name}”? The songs themselves are kept.`)) return;
      clearTimeout(saveTimer);
      await db.deleteSetlist(set.id);
      toast('Setlist deleted');
      location.hash = '#/';
    }
  };

  // Flush pending edits when leaving the page.
  return async () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      if (await db.getSetlist(set.id)) await db.saveSetlist(set);
    }
  };
}
