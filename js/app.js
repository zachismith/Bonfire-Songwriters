import * as db from './db.js';
import {
  KEYS, parseChart, transposeSource, transposeKey, keyUsesFlats, toNashville, semitonesBetween,
} from './chords.js';
import { startRecording, recordingSupported, MAX_SECONDS, extensionFor } from './recorder.js';
import { STATUSES, SORTS, statusInfo, finishedInMonth, filterProjects } from './status.js';
import { chartHTML, SAMPLE_CHART } from './render.js';
import { mountAlternates } from './alternates-ui.js';
import { resolveAlternates } from './alternates.js';
import { snapshot, openHistory, saveNamedVersion } from './history-ui.js';
import { snapshotData } from './versions.js';
import { openExportDialog } from './export-ui.js';
import { setlistStripHTML, createSetlist, renderSetlist } from './setlists.js';
import { renderStage } from './stage.js';
import { parseLength, formatLength } from './setlist-model.js';
import { paletteHTML, diagramStripHTML, showDiagramPopover, closePopover, diagramsEnabled, shapeName } from './diagram-ui.js';
import {
  $, $$, view, esc, fmtTime, fmtSize, timeAgo, dateLabel, toast, download, safeName, blobUrl, releaseUrls,
  settings, saveSettings, icon,
} from './ui.js';

// ---------------------------------------------------------------- theme

const systemDark = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && systemDark.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#17110d' : '#fbf6ee');
  const btn = $('#theme-toggle');
  btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  btn.title = btn.getAttribute('aria-label');
}
systemDark.addEventListener('change', applyTheme);
$('#theme-toggle').addEventListener('click', () => {
  settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  saveSettings();
  applyTheme();
});
applyTheme();

// ---------------------------------------------------------------- routing

let cleanupView = null;

async function route() {
  if (cleanupView) await cleanupView();
  cleanupView = null;
  view.onclick = null;
  releaseUrls();
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  window.scrollTo(0, 0);
  try {
    if (parts[0] === 'c' && parts[1]) return renderCollection(decodeURIComponent(parts[1]));
    if (parts[0] === 's' && parts[1]) {
      cleanupView = (await renderSetlist(decodeURIComponent(parts[1]), { pickSongs, renderNotFound })) || null;
      return;
    }
    if (parts[0] === 'stage') return renderStageRoute(parts.slice(1).map(decodeURIComponent));
    if (parts[0] === 'p' && parts[1]) {
      const project = await db.getProject(decodeURIComponent(parts[1]));
      if (!project) return renderNotFound();
      if (parts[2] === 'view') return renderChartView(project);
      return renderProject(project, parts[2] || 'chart');
    }
    return renderHome();
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="empty"><h2>Something went wrong</h2><p>${esc(err.message)}</p><a class="btn" href="#/">Back home</a></div>`;
  }
}
window.addEventListener('hashchange', route);

async function renderStageRoute([kind, id, arg]) {
  if (kind === 's') {
    const set = await db.getSetlist(id);
    if (!set) return renderNotFound();
    const projects = Object.fromEntries((await db.listProjects()).map((p) => [p.id, p]));
    const songs = set.items.filter((it) => projects[it.projectId]).map((item) => ({ project: projects[item.projectId], item }));
    if (!songs.length) return renderNotFound();
    cleanupView = renderStage({
      songs,
      index: Number(arg) || 0,
      setName: set.name,
      exitHash: `#/s/${set.id}`,
      hashFor: (i) => `#/stage/s/${encodeURIComponent(set.id)}/${i}`,
    });
    return;
  }
  const project = kind === 'p' && (await db.getProject(id));
  if (!project) return renderNotFound();
  cleanupView = renderStage({ songs: [{ project, item: arg ? { key: arg } : null }], exitHash: `#/p/${project.id}/view` });
}

function renderNotFound() {
  view.innerHTML = `<div class="empty"><div class="empty-art">${icon('ember')}</div><h2>That project burned out</h2><p>We couldn't find it. It may have been deleted.</p><a class="btn btn-primary" href="#/">Back to the fire</a></div>`;
}

// ---------------------------------------------------------------- home

async function renderHome() {
  document.title = 'Bonfire Songwriters';
  const [projects, counts, collections, setlists] = await Promise.all([db.listProjects(), db.mediaCounts(), db.listCollections(), db.listSetlists()]);
  const filters = Object.assign(
    { query: '', status: 'all', collection: 'all', sort: 'recent' },
    JSON.parse(sessionStorage.getItem('bonfire.homeFilters') || '{}'),
  );
  if (filters.collection !== 'all' && !collections.some((c) => c.id === filters.collection)) filters.collection = 'all';
  const finished = finishedInMonth(projects);
  const statusCount = (id) => projects.filter((p) => p.status === id).length;

  view.innerHTML = `
    <section class="hero">
      <div class="hero-text">
        <p class="eyebrow">Gather round</p>
        <h1>What are we writing tonight?</h1>
        <p class="lede">Chord charts, lyrics, voice memos and recordings — every spark of a song in one place.</p>
      </div>
      <div class="hero-actions">
        <button class="btn btn-primary btn-lg" data-action="new">${icon('plus')} New project</button>
        <button class="btn btn-lg" data-action="quick-memo">${icon('mic')} Quick voice memo</button>
        <button class="btn btn-lg" data-action="upload">${icon('upload')} Upload files</button>
      </div>
    </section>

    ${projects.length ? `
    <section class="collections-strip" aria-label="Collections">
      <div class="section-head">
        <h2>Collections</h2>
        ${finished.length ? `<span class="streak" title="Songs marked Done or Released this month">🔥 ${finished.length} song${finished.length === 1 ? '' : 's'} finished this month</span>` : ''}
      </div>
      <div class="collection-row">
        ${collections.map((c) => {
          const n = projects.filter((p) => p.collectionIds.includes(c.id)).length;
          return `<a class="collection-chip" href="#/c/${esc(c.id)}" style="--c:${esc(c.color)}"><span class="dot"></span>${esc(c.name)}<span class="muted">${n}</span></a>`;
        }).join('')}
        <button class="collection-chip collection-new" data-action="new-collection">${icon('plus')} New collection</button>
      </div>
    </section>
    ${setlistStripHTML(setlists, projects)}` : ''}

    <section class="recent">
      <div class="section-head">
        <h2>Your songs</h2>
        ${projects.length ? `<label class="search">${icon('search')}<input type="search" id="search" placeholder="Search songs, keys, tags, lyrics…" aria-label="Search projects" value="${esc(filters.query)}"></label>` : ''}
      </div>
      ${projects.length ? `
      <div class="filter-bar">
        <div class="status-filters" role="group" aria-label="Filter by status">
          <button class="chip" data-status="all" aria-pressed="${filters.status === 'all'}">All <span>${projects.length}</span></button>
          ${STATUSES.map((st) => `<button class="chip status-${st.id}" data-status="${st.id}" aria-pressed="${filters.status === st.id}">${st.emoji} ${st.label} <span>${statusCount(st.id)}</span></button>`).join('')}
        </div>
        <div class="filter-selects">
          ${collections.length ? `<select id="f-collection" aria-label="Filter by collection">
            <option value="all">All collections</option>
            ${collections.map((c) => `<option value="${esc(c.id)}" ${filters.collection === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          </select>` : ''}
          <button class="btn btn-sm" data-action="export-list" title="Export the songs shown below as one PDF or Word file">${icon('download')} Export</button>
          <select id="f-sort" aria-label="Sort songs">
            ${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${filters.sort === k ? 'selected' : ''}>${v.label}</option>`).join('')}
          </select>
        </div>
      </div>` : ''}
      <div id="project-grid" class="project-grid"></div>
    </section>`;

  const grid = $('#project-grid');
  const draw = () => {
    sessionStorage.setItem('bonfire.homeFilters', JSON.stringify(filters));
    $$('[data-status]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.status === filters.status));
    if (!projects.length) {
      grid.innerHTML = `
        <div class="empty empty-wide">
          <div class="empty-art">${icon('flame')}</div>
          <h3>The fire's ready — no songs yet</h3>
          <p>Start a new project, capture a quick voice memo, or upload files you already have.</p>
        </div>`;
      return;
    }
    const list = filterProjects(projects, filters, collections);
    if (!list.length) {
      grid.innerHTML = `<p class="muted">No songs match these filters. <button class="link" data-action="clear-filters">Clear filters</button></p>`;
      return;
    }
    grid.innerHTML = list.map((p) => projectCard(p, counts[p.id], collections)).join('');
  };
  draw();
  $('#search')?.addEventListener('input', (e) => {
    filters.query = e.target.value;
    draw();
  });
  $('#f-collection')?.addEventListener('change', (e) => {
    filters.collection = e.target.value;
    draw();
  });
  $('#f-sort')?.addEventListener('change', (e) => {
    filters.sort = e.target.value;
    draw();
  });

  view.onclick = async (e) => {
    const statusBtn = e.target.closest('[data-status]');
    if (statusBtn) {
      filters.status = statusBtn.dataset.status;
      return draw();
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    switch (btn.dataset.action) {
      case 'new': {
        const p = await db.saveProject(db.newProject());
        location.hash = `#/p/${p.id}/chart`;
        sessionStorage.setItem('bonfire.focusTitle', p.id);
        break;
      }
      case 'quick-memo': {
        const p = await db.saveProject(db.newProject({ title: `Idea — ${dateLabel(Date.now())}` }));
        sessionStorage.setItem('bonfire.autoRecord', p.id);
        location.hash = `#/p/${p.id}/memos`;
        break;
      }
      case 'upload':
        openUploadDialog(projects, id);
        break;
      case 'new-setlist':
        await createSetlist();
        break;
      case 'new-collection': {
        const name = prompt('Name your collection (e.g. “EP 2027”, “Christmas set”)');
        if (!name?.trim()) return;
        const c = await db.saveCollection({ name: name.trim() });
        location.hash = `#/c/${c.id}`;
        break;
      }
      case 'export-list': {
        const list = filterProjects(projects, filters, collections);
        if (!list.length) return toast('No songs match these filters', { error: true });
        const st = filters.status !== 'all' ? statusInfo(filters.status).label : '';
        const col = collections.find((c) => c.id === filters.collection)?.name || '';
        const bookTitle = [col, st ? `${st} songs` : ''].filter(Boolean).join(' · ') || 'My songs';
        openExportDialog(list, { bookTitle });
        break;
      }
      case 'clear-filters':
        Object.assign(filters, { query: '', status: 'all', collection: 'all' });
        if ($('#search')) $('#search').value = '';
        if ($('#f-collection')) $('#f-collection').value = 'all';
        draw();
        break;
    }
  };
}

const statusPill = (id) => {
  const st = statusInfo(id);
  return `<span class="status-pill status-${st.id}">${st.emoji} ${st.label}</span>`;
};

function projectCard(p, c = {}, collections = []) {
  const preview = (p.lyrics || p.chart || '')
    .split('\n')
    .map((l) => l.replace(/\[[^\]]*\]|\{[^}]*\}/g, '').trim())
    .find((l) => l && !/^#/.test(l));
  const cols = collections.filter((col) => (p.collectionIds || []).includes(col.id));
  return `
    <article class="card project-card">
      <a class="card-main" href="#/p/${esc(p.id)}/chart" aria-label="Continue editing ${esc(p.title)}">
        <div class="card-top">
          <h3>${esc(p.title || 'Untitled Song')}</h3>
          ${p.key ? `<span class="key-badge" title="Key">${esc(p.key)}</span>` : ''}
        </div>
        <div class="card-sub">
          ${statusPill(p.status)}
          ${p.artist ? `<span class="muted small">${esc(p.artist)}</span>` : ''}
        </div>
        <p class="preview">${preview ? esc(preview) : '<span class="muted">No lyrics yet</span>'}</p>
        <div class="card-meta">
          <span title="Last edited">${icon('clock')} ${esc(timeAgo(p.updatedAt))}</span>
          ${c.memo ? `<span>${icon('mic')} ${c.memo}</span>` : ''}
          ${c.file ? `<span>${icon('file')} ${c.file}</span>` : ''}
          ${cols.map((col) => `<span class="tag col-tag" style="--c:${esc(col.color)}"><span class="dot"></span>${esc(col.name)}</span>`).join('')}
          ${(p.tags || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        </div>
      </a>
      <div class="card-actions">
        <a class="btn btn-sm" href="#/p/${esc(p.id)}/chart">${icon('edit')} Continue</a>
        <a class="btn btn-sm" href="#/p/${esc(p.id)}/view">${icon('music')} Chart</a>
        <button class="btn btn-sm" data-action="upload" data-id="${esc(p.id)}">${icon('upload')} Upload</button>
      </div>
    </article>`;
}

// ---------------------------------------------------------------- collection page

async function renderCollection(id) {
  const collection = await db.getCollection(id);
  if (!collection) return renderNotFound();
  const [all, counts, collections] = await Promise.all([db.listProjects(), db.mediaCounts(), db.listCollections()]);
  document.title = `${collection.name} · Bonfire Songwriters`;

  const draw = () => {
    const songs = all.filter((p) => p.collectionIds.includes(id));
    view.innerHTML = `
      <div class="project-head">
        <a class="back" href="#/">${icon('back')} All songs</a>
        <div class="title-row">
          <span class="collection-swatch" style="--c:${esc(collection.color)}"></span>
          <input id="c-name" class="title-input" value="${esc(collection.name)}" aria-label="Collection name">
          <div class="title-actions">
            <button class="btn btn-primary" data-act="add">${icon('plus')} Add songs</button>
            <details class="menu">
              <summary class="btn btn-icon" aria-label="More actions">${icon('more')}</summary>
              <div class="menu-list">
                <button data-act="songbook">${icon('music')} Export songbook (PDF / Word)…</button>
                <button data-act="export">${icon('download')} Export collection backup</button>
                <button data-act="delete" class="danger">${icon('trash')} Delete collection</button>
              </div>
            </details>
          </div>
        </div>
        <div class="swatches" role="group" aria-label="Collection color">
          ${db.COLLECTION_COLORS.map((c) => `<button class="swatch" style="--c:${c}" data-color="${c}" aria-pressed="${c === collection.color}" aria-label="Color ${c}"></button>`).join('')}
        </div>
        <p class="muted">${songs.length} song${songs.length === 1 ? '' : 's'} · ${STATUSES.map((st) => {
          const n = songs.filter((p) => p.status === st.id).length;
          return n ? `${st.emoji} ${n} ${st.label.toLowerCase()}` : '';
        }).filter(Boolean).join(' · ')}</p>
      </div>
      <div class="project-grid">
        ${songs.length
          ? songs.map((p) => projectCard(p, counts[p.id], collections)).join('')
          : `<div class="empty empty-wide"><div class="empty-art">${icon('music')}</div><h3>No songs in this collection yet</h3><button class="btn btn-primary" data-act="add">Add songs</button></div>`}
      </div>`;

    $('#c-name').addEventListener('change', async (e) => {
      collection.name = e.target.value.trim() || 'Untitled collection';
      await db.saveCollection(collection);
      document.title = `${collection.name} · Bonfire Songwriters`;
      toast('Renamed');
    });
  };
  draw();

  view.onclick = async (e) => {
    const sw = e.target.closest('[data-color]');
    if (sw) {
      collection.color = sw.dataset.color;
      await db.saveCollection(collection);
      $$('.swatch').forEach((b) => b.setAttribute('aria-pressed', b === sw));
      $('.collection-swatch').style.setProperty('--c', collection.color);
      return;
    }
    if (e.target.closest('[data-action="upload"]')) {
      return openUploadDialog(all, e.target.closest('[data-action]').dataset.id);
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    e.target.closest('details')?.removeAttribute('open');
    if (act === 'add') {
      const chosen = await pickSongs(all, all.filter((p) => p.collectionIds.includes(id)).map((p) => p.id), `Songs in “${collection.name}”`);
      if (!chosen) return;
      for (const p of all) {
        const has = p.collectionIds.includes(id);
        const want = chosen.includes(p.id);
        if (has !== want) {
          p.collectionIds = want ? [...p.collectionIds, id] : p.collectionIds.filter((c) => c !== id);
          await db.saveProject(p, { touch: false });
        }
      }
      draw();
    } else if (act === 'songbook') {
      const songs = all.filter((p) => p.collectionIds.includes(id));
      if (!songs.length) return toast('This collection is empty');
      openExportDialog(songs, { bookTitle: collection.name });
    } else if (act === 'export') {
      const ids = all.filter((p) => p.collectionIds.includes(id)).map((p) => p.id);
      if (!ids.length) return toast('This collection is empty');
      const data = await db.exportProjects(ids);
      download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${safeName(collection.name)}.bonfire.json`);
    } else if (act === 'delete') {
      if (!confirm(`Delete the collection “${collection.name}”? The songs themselves are kept.`)) return;
      await db.deleteCollection(id);
      toast('Collection deleted');
      location.hash = '#/';
    }
  };
}

/** Checklist dialog of songs. Resolves to the selected ids, or null if cancelled. */
function pickSongs(projects, selectedIds, title) {
  return new Promise((resolve) => {
    const dlg = $('#pick-dialog');
    $('h2', dlg).textContent = title;
    const list = $('#pick-list', dlg);
    const selected = new Set(selectedIds);
    const draw = (q = '') => {
      const needle = q.trim().toLowerCase();
      list.innerHTML = projects
        .filter((p) => !needle || `${p.title} ${p.artist}`.toLowerCase().includes(needle))
        .map((p) => `<li><label><input type="checkbox" value="${esc(p.id)}" ${selected.has(p.id) ? 'checked' : ''}>
          <span class="pick-title">${esc(p.title)}</span>${statusPill(p.status)}<span class="muted small">${esc(p.key || '')}</span></label></li>`)
        .join('') || '<li class="muted">No songs match.</li>';
    };
    const search = $('#pick-search', dlg);
    search.value = '';
    search.oninput = () => draw(search.value);
    list.onchange = (e) => (e.target.checked ? selected.add(e.target.value) : selected.delete(e.target.value));
    draw();
    let result = null;
    $('#pick-done', dlg).onclick = () => {
      result = [...selected];
      dlg.close();
    };
    dlg.onclose = () => resolve(result);
    dlg.showModal();
  });
}

// ---------------------------------------------------------------- upload dialog (home)

function openUploadDialog(projects, preselectId) {
  const dlg = $('#upload-dialog');
  const select = $('#upload-project', dlg);
  select.innerHTML =
    `<option value="__new">➕ New project</option>` +
    projects.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('');
  select.value = preselectId || (projects[0]?.id ?? '__new');
  const input = $('#upload-input', dlg);
  const list = $('#upload-list', dlg);
  input.value = '';
  list.innerHTML = '';
  let files = [];
  const show = () => {
    list.innerHTML = files.map((f) => `<li>${icon(fileIcon(f.type, f.name))} ${esc(f.name)} <span class="muted">${fmtSize(f.size)}</span></li>`).join('');
    $('#upload-go', dlg).disabled = !files.length;
  };
  input.onchange = () => {
    files = [...input.files];
    show();
  };
  bindDropZone($('.dropzone', dlg), (dropped) => {
    files = dropped;
    show();
  });
  $('#upload-go', dlg).disabled = true;
  $('#upload-go', dlg).onclick = async (e) => {
    e.preventDefault();
    let projectId = select.value;
    if (projectId === '__new') {
      const title = files[0].name.replace(/\.[^.]+$/, '');
      projectId = (await db.saveProject(db.newProject({ title }))).id;
    }
    await uploadFiles(projectId, files);
    dlg.close();
    const target = `#/p/${projectId}/files`;
    if (location.hash === target) route();
    else location.hash = target;
  };
  dlg.showModal();
}

function bindDropZone(zone, onFiles) {
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add('dragging');
  };
  zone.ondragleave = () => zone.classList.remove('dragging');
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove('dragging');
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) onFiles(files);
  };
}

const TEXT_CHART_RE = /\.(txt|cho|chopro|chordpro|crd|pro|chord)$/i;
const isTextChart = (name, type) => TEXT_CHART_RE.test(name) || type === 'text/plain';

async function uploadFiles(projectId, files) {
  let n = 0;
  for (const f of files) {
    await db.addMedia(projectId, { kind: 'file', name: f.name, blob: f });
    n++;
  }
  // If the project has no chart yet, a single uploaded chart file becomes the chart.
  const charts = files.filter((f) => isTextChart(f.name, f.type));
  if (charts.length === 1) {
    const p = await db.getProject(projectId);
    if (p && !p.chart.trim()) {
      p.chart = await charts[0].text();
      const meta = parseChart(p.chart).meta;
      if (meta.key) p.key = meta.key;
      if (meta.title && /^Untitled|^Idea —/.test(p.title)) p.title = meta.title;
      await db.saveProject(p);
      toast(`Loaded “${charts[0].name}” as the chord chart`);
    }
  }
  toast(`Uploaded ${n} file${n === 1 ? '' : 's'}`);
}

function fileIcon(type = '', name = '') {
  if (type.startsWith('audio/')) return 'audio';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (isTextChart(name, type)) return 'music';
  return 'file';
}

// ---------------------------------------------------------------- project editor

const TABS = [
  ['chart', 'Chord chart', 'music'],
  ['lyrics', 'Lyrics & notes', 'edit'],
  ['memos', 'Voice memos', 'mic'],
  ['files', 'Files', 'file'],
];

async function renderProject(project, tab) {
  if (!TABS.some(([t]) => t === tab)) tab = 'chart';
  document.title = `${project.title} · Bonfire Songwriters`;
  let collections = await db.listCollections();

  let saveTimer;
  let dirty = false;
  // Version history: the song as it was when opened is saved as a version on the first edit,
  // and the current state at most every 10 minutes while editing.
  const baseline = snapshotData(project);
  let baselineSaved = false;
  const statusEl = () => $('#save-status');
  const save = async () => {
    clearTimeout(saveTimer);
    if (!dirty) return;
    dirty = false;
    await db.saveProject(project);
    const s = statusEl();
    if (s) s.textContent = 'Saved';
    snapshot(project.id, snapshotData(project), { respectInterval: true }).catch(console.error);
  };
  const scheduleSave = () => {
    if (!baselineSaved) {
      baselineSaved = true;
      // Skip brand-new empty songs; rate-limit so switching tabs doesn't pile up versions.
      if ((baseline.chart || baseline.lyrics || baseline.notes || '').trim()) {
        snapshot(project.id, baseline, { respectInterval: true }).catch(console.error);
      }
    }
    dirty = true;
    const s = statusEl();
    if (s) s.textContent = 'Saving…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  };
  const flushOnHide = () => document.visibilityState === 'hidden' && save();
  document.addEventListener('visibilitychange', flushOnHide);
  window.addEventListener('beforeunload', save);

  let tabCleanup = null;
  cleanupView = async () => {
    document.removeEventListener('visibilitychange', flushOnHide);
    window.removeEventListener('beforeunload', save);
    if (tabCleanup) await tabCleanup();
    await save();
  };

  view.innerHTML = `
    <div class="project-head">
      <a class="back" href="#/">${icon('back')} All songs</a>
      <div class="title-row">
        <input id="p-title" class="title-input" value="${esc(project.title)}" aria-label="Song title" placeholder="Song title">
        <div class="title-actions">
          <span id="save-status" class="muted small" aria-live="polite">Saved</span>
          <a class="btn btn-primary" href="#/p/${esc(project.id)}/view">${icon('music')} View chart</a>
          <details class="menu">
            <summary class="btn btn-icon" aria-label="More actions">${icon('more')}</summary>
            <div class="menu-list">
              <button data-act="history">${icon('clock')} Version history</button>
              <button data-act="save-version">${icon('check')} Save version…</button>
              <button data-act="export">${icon('download')} Export project backup</button>
              <button data-act="export-doc">${icon('download')} Export chart (PDF / Word)…</button>
              <button data-act="export-chart">${icon('file')} Download chart (.chordpro)</button>
              <button data-act="duplicate">${icon('copy')} Duplicate</button>
              <button data-act="delete" class="danger">${icon('trash')} Delete project</button>
            </div>
          </details>
        </div>
      </div>
      <div class="meta-row">
        <label>Status<select id="p-status" class="status-select status-${esc(project.status)}">${STATUSES.map((st) => `<option value="${st.id}" ${st.id === project.status ? 'selected' : ''}>${st.emoji} ${st.label}</option>`).join('')}</select></label>
        <label>Writers / artist<input id="p-artist" value="${esc(project.artist)}" placeholder="Who wrote it?"></label>
        <label>Key<select id="p-key">${KEYS.flatMap((k) => [k, k + 'm']).map((k) => `<option ${k === project.key ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label>Tempo<input id="p-tempo" value="${esc(project.tempo)}" inputmode="numeric" placeholder="BPM" class="w-sm"></label>
        <label>Time<input id="p-time" value="${esc(project.timeSignature)}" placeholder="4/4" class="w-sm"></label>
        <label>Capo<input id="p-capo" type="number" min="0" max="11" value="${esc(project.capo || 0)}" class="w-sm"></label>
        <label title="Song length, used for setlist running times and stage-mode auto-scroll">Length<input id="p-length" value="${esc(project.length || '')}" placeholder="4:30" class="w-sm" inputmode="numeric"></label>
        <label class="grow">Tags<input id="p-tags" value="${esc((project.tags || []).join(', '))}" placeholder="worship, ballad, co-write"></label>
        <label class="grow">Copyright / CCLI<input id="p-copyright" value="${esc(project.copyright || '')}" placeholder="© 2026 Your Name. CCLI #…"></label>
        <div class="meta-field">
          <span class="meta-label">Collections</span>
          <details class="menu col-menu">
            <summary class="btn" id="col-summary"></summary>
            <div class="menu-list col-list"></div>
          </details>
        </div>
      </div>
      <nav class="tabs" role="tablist">
        ${TABS.map(([t, label, ic]) => `<a role="tab" class="tab ${t === tab ? 'active' : ''}" aria-selected="${t === tab}" href="#/p/${esc(project.id)}/${t}">${icon(ic)}<span>${label}</span></a>`).join('')}
      </nav>
    </div>
    <div id="tab-body" class="tab-body"></div>`;

  const titleInput = $('#p-title');
  if (sessionStorage.getItem('bonfire.focusTitle') === project.id) {
    sessionStorage.removeItem('bonfire.focusTitle');
    titleInput.focus();
    titleInput.select();
  }
  titleInput.addEventListener('input', () => {
    project.title = titleInput.value || 'Untitled Song';
    document.title = `${project.title} · Bonfire Songwriters`;
    scheduleSave();
  });
  const bind = (id, field, transform = (v) => v) =>
    $(id).addEventListener('input', (e) => {
      project[field] = transform(e.target.value);
      scheduleSave();
    });
  bind('#p-artist', 'artist');
  bind('#p-tempo', 'tempo');
  bind('#p-time', 'timeSignature');
  bind('#p-capo', 'capo', (v) => Math.max(0, Math.min(11, parseInt(v, 10) || 0)));
  bind('#p-tags', 'tags', (v) => v.split(',').map((t) => t.trim()).filter(Boolean));
  bind('#p-copyright', 'copyright');
  $('#p-length').addEventListener('change', (e) => {
    const secs = parseLength(e.target.value);
    if (e.target.value.trim() && secs == null) {
      toast('Use minutes:seconds, like 4:30', { error: true });
      e.target.value = project.length || '';
      return;
    }
    project.length = secs == null ? '' : formatLength(secs);
    e.target.value = project.length;
    scheduleSave();
  });
  $('#p-key').addEventListener('change', (e) => {
    project.key = e.target.value;
    scheduleSave();
    $('#tab-body').dispatchEvent(new CustomEvent('keychange'));
  });
  $('#p-status').addEventListener('change', (e) => {
    db.setStatus(project, e.target.value);
    e.target.className = `status-select status-${project.status}`;
    scheduleSave();
    if (project.status === 'done') toast('🔥 Nice — another song finished!');
  });

  // Collections dropdown: checkboxes plus an inline "new collection" field.
  const drawCollections = () => {
    const mine = collections.filter((c) => project.collectionIds.includes(c.id));
    $('#col-summary').innerHTML = mine.length
      ? mine.map((c) => `<span class="col-tag" style="--c:${esc(c.color)}"><span class="dot"></span>${esc(c.name)}</span>`).join('')
      : `<span class="muted">${icon('plus')} Add to collection</span>`;
    $('.col-list').innerHTML = `
      ${collections.map((c) => `<label class="check-row"><input type="checkbox" value="${esc(c.id)}" ${project.collectionIds.includes(c.id) ? 'checked' : ''}><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.name)}</label>`).join('')}
      <form class="col-new"><input placeholder="New collection…" aria-label="New collection name"><button class="btn btn-sm">Add</button></form>`;
  };
  drawCollections();
  $('.col-list').addEventListener('change', (e) => {
    if (e.target.type !== 'checkbox') return;
    const id = e.target.value;
    project.collectionIds = e.target.checked ? [...project.collectionIds, id] : project.collectionIds.filter((c) => c !== id);
    scheduleSave();
    const open = $('.col-menu').open;
    drawCollections();
    $('.col-menu').open = open;
  });
  $('.col-list').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('input', e.target).value.trim();
    if (!name) return;
    const c = await db.saveCollection({ name });
    collections = await db.listCollections();
    project.collectionIds = [...project.collectionIds, c.id];
    scheduleSave();
    drawCollections();
    $('.col-menu').open = true;
  });

  $('.title-actions .menu-list').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    e.target.closest('details').open = false;
    await save();
    if (act === 'history') {
      await openHistory(project, {
        onRestore: async (data) => {
          Object.assign(project, data, { alternates: data.alternates || [] });
          dirty = true;
          await save();
          route();
        },
      });
    } else if (act === 'save-version') {
      await saveNamedVersion(project);
    } else if (act === 'export-doc') {
      openExportDialog([project]);
    } else if (act === 'export') {
      const data = await db.exportProjects([project.id]);
      download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${safeName(project.title)}.bonfire.json`);
    } else if (act === 'export-chart') {
      const head = `{title: ${project.title}}\n${project.artist ? `{artist: ${project.artist}}\n` : ''}{key: ${project.key}}\n`;
      // Alternate lines are kept as ChordPro comments under their line.
      const { byLine } = resolveAlternates(project.chart, project.alternates, 'chart');
      const chart = project.chart
        .split('\n')
        .flatMap((l, i) => [l, ...(byLine.get(i)?.options || []).map((o) => `{comment: Alt: ${o}}`)])
        .join('\n');
      const body = /\{\s*title\s*:/i.test(chart) ? chart : head + '\n' + chart;
      download(new Blob([body], { type: 'text/plain' }), `${safeName(project.title)}.chordpro`);
    } else if (act === 'duplicate') {
      const copy = db.newProject({ ...project, id: undefined, createdAt: undefined, title: project.title + ' (copy)' });
      copy.id = db.uid();
      copy.createdAt = Date.now();
      await db.saveProject(copy);
      toast('Duplicated (text only — memos and files stay with the original)');
      location.hash = `#/p/${copy.id}/chart`;
    } else if (act === 'delete') {
      if (!confirm(`Delete “${project.title}” and all its memos and files? This can't be undone.`)) return;
      dirty = false;
      await db.deleteProject(project.id);
      toast('Project deleted');
      location.hash = '#/';
    }
  });

  const body = $('#tab-body');
  const ctx = { project, scheduleSave, save, body };
  if (tab === 'chart') tabCleanup = renderChartEditor(ctx);
  else if (tab === 'lyrics') tabCleanup = renderLyrics(ctx);
  else if (tab === 'memos') tabCleanup = await renderMemos(ctx);
  else if (tab === 'files') tabCleanup = await renderFiles(ctx);
}

// ---------------------------------------------------------------- tab: chart editor

function renderChartEditor({ project, scheduleSave, body }) {
  body.innerHTML = `
    <div class="editor-toolbar">
      <div class="btn-group" role="group" aria-label="Insert section">
        ${['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Tag', 'Outro'].map((s) => `<button class="btn btn-sm" data-section="${s}">+ ${s}</button>`).join('')}
      </div>
      <div class="btn-group" role="group" aria-label="Transpose chart text">
        <span class="muted small">Transpose text</span>
        <button class="btn btn-sm btn-icon" data-shift="-1" aria-label="Transpose down a half step">−</button>
        <button class="btn btn-sm btn-icon" data-shift="1" aria-label="Transpose up a half step">+</button>
      </div>
      <button class="btn btn-sm" id="add-alt" title="Write another version of the line your cursor is on">⇄ Add alternate</button>
      <button class="btn btn-sm btn-ghost" id="toggle-palette" aria-pressed="${settings.showPalette}">${icon('music')} Chord palette</button>
      <button class="btn btn-sm btn-ghost" id="toggle-help">${icon('help')} Format help</button>
      <button class="btn btn-sm btn-ghost only-mobile" id="toggle-preview">${icon('eye')} Preview</button>
    </div>
    <div id="chord-palette" class="chord-palette" ${settings.showPalette ? '' : 'hidden'}></div>
    <div id="format-help" class="format-help" hidden>
      <p><strong>Write chords in brackets right before the syllable:</strong> <code>[G]Amazing [C]grace</code></p>
      <p><strong>Start a section</strong> with <code># Verse 1</code>, <code>[Chorus]</code>, <code>Bridge:</code> or ChordPro <code>{soc}</code> / <code>{c: Chorus}</code>.</p>
      <p><strong>Pasting a chart with chords on their own line above the lyrics?</strong> That works too — it's converted automatically.</p>
      <p>ChordPro tags like <code>{title: }</code>, <code>{key: }</code> and <code>{comment: }</code> are supported.</p>
      <p><strong>Not sure about a line?</strong> Put your cursor on it and tap <em>⇄ Add alternate</em> to keep other options without cluttering the chart.</p>
    </div>
    <div class="editor-split">
      <textarea id="chart-src" class="chart-src" spellcheck="false" aria-label="Chord chart source" placeholder="${esc(SAMPLE_CHART)}"></textarea>
      <div class="chart-preview-wrap">
        <div class="preview-label muted small">Preview · Key of <span id="preview-key"></span></div>
        <div id="chart-preview" class="chart" style="--chart-size:${settings.fontSize - 2}px"></div>
      </div>
    </div>
    <div id="chart-alts"></div>
    ${project.chart ? '' : `<p class="muted small">New here? <button class="link" id="use-sample">Load an example chart</button> to see how it works.</p>`}`;

  const src = $('#chart-src');
  const preview = $('#chart-preview');
  src.value = project.chart;
  let raf;
  const redraw = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(draw);
  };
  const alts = mountAlternates({
    textarea: src, project, field: 'chart', panel: $('#chart-alts'),
    onChange: () => {
      scheduleSave();
      redraw();
    },
  });
  let paletteSig = '';
  const draw = () => {
    $('#preview-key').textContent = project.key;
    // Redraw the palette only when the key or the set of chords changes (keeps hover stable while typing).
    const sig = project.key + '|' + (src.value.match(/\[[^\]]*\]/g) || []).join('');
    if (sig !== paletteSig) {
      paletteSig = sig;
      $('#chord-palette').innerHTML = paletteHTML(project.key, src.value);
    }
    const byLine = alts.refresh();
    const altLines = new Map([...byLine].map(([line, alt]) => [line, alt.options.length]));
    preview.innerHTML = chartHTML(src.value, { key: project.key, spelling: settings.spelling, altLines });
  };
  draw();

  src.addEventListener('input', () => {
    project.chart = src.value;
    scheduleSave();
    redraw();
  });
  preview.addEventListener('click', (e) => {
    const b = e.target.closest('[data-alt-line]');
    if (b) alts.openForLine(Number(b.dataset.altLine));
  });
  // Hovering a palette chip shows its diagram (keeps the textarea's cursor where it is).
  const palette = $('#chord-palette');
  palette.addEventListener('mousedown', (e) => e.target.closest('[data-insert]') && e.preventDefault());
  palette.addEventListener('pointerover', (e) => {
    const chip = e.target.closest('[data-diagram]');
    if (chip && e.pointerType === 'mouse') showDiagramPopover(chip, chip.dataset.diagram);
  });
  palette.addEventListener('pointerleave', () => closePopover());
  body.addEventListener('keychange', draw);

  // Tab key inserts spaces instead of leaving the editor.
  src.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      src.setRangeText('  ', src.selectionStart, src.selectionEnd, 'end');
      src.dispatchEvent(new Event('input'));
    }
  });

  body.addEventListener('click', (e) => {
    const sec = e.target.closest('[data-section]')?.dataset.section;
    if (sec) {
      const before = src.value.slice(0, src.selectionStart);
      const prefix = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
      src.setRangeText(`${prefix}# ${sec}\n`, src.selectionStart, src.selectionEnd, 'end');
      src.focus();
      src.dispatchEvent(new Event('input'));
      return;
    }
    const shift = e.target.closest('[data-shift]')?.dataset.shift;
    if (shift) {
      snapshot(project.id, snapshotData(project), { label: 'Before transposing', respectInterval: true }).catch(console.error);
      const steps = Number(shift);
      const newKey = transposeKey(project.key, steps);
      const useFlats = settings.spelling === 'flats' || (settings.spelling === 'auto' && keyUsesFlats(newKey));
      src.value = transposeSource(src.value, steps, useFlats);
      // Alternates move with the chart.
      for (const a of project.alternates.filter((x) => x.field === 'chart')) {
        a.line = transposeSource(a.line, steps, useFlats);
        a.options = a.options.map((o) => transposeSource(o, steps, useFlats));
      }
      project.key = newKey;
      const keySel = $('#p-key');
      if (![...keySel.options].some((o) => o.value === newKey)) keySel.add(new Option(newKey));
      keySel.value = newKey;
      src.dispatchEvent(new Event('input'));
      toast(`Chart moved to ${newKey}`);
      return;
    }
    const insert = e.target.closest('[data-insert]')?.dataset.insert;
    if (insert) {
      closePopover();
      src.focus();
      src.setRangeText(`[${insert}]`, src.selectionStart, src.selectionEnd, 'end');
      src.dispatchEvent(new Event('input'));
      return;
    }
    if (e.target.closest('#toggle-palette')) {
      settings.showPalette = !settings.showPalette;
      saveSettings();
      $('#chord-palette').hidden = !settings.showPalette;
      e.target.closest('#toggle-palette').setAttribute('aria-pressed', settings.showPalette);
      return;
    }
    if (e.target.closest('#add-alt')) return alts.addAtCursor();
    if (e.target.closest('#toggle-help')) $('#format-help').hidden = !$('#format-help').hidden;
    if (e.target.closest('#toggle-preview')) body.querySelector('.editor-split').classList.toggle('show-preview');
    if (e.target.closest('#use-sample')) {
      src.value = SAMPLE_CHART;
      e.target.closest('p').remove();
      src.dispatchEvent(new Event('input'));
    }
  });

  return () => {
    cancelAnimationFrame(raf);
    closePopover();
  };
}

// ---------------------------------------------------------------- tab: lyrics & notes

function renderLyrics({ project, scheduleSave, body }) {
  body.innerHTML = `
    <div class="two-col">
      <div class="stack">
        <span class="label-row"><label class="label" for="lyrics">Lyric drafts</label><button type="button" class="btn btn-sm" id="add-lyric-alt">⇄ Add alternate</button></span>
        <span class="muted small">Scratch pad for lines, rhymes and alternate verses — no chords needed.</span>
        <textarea id="lyrics" class="writing" placeholder="Write freely…">${esc(project.lyrics)}</textarea>
        <div id="lyric-alts"></div>
      </div>
      <label class="stack">
        <span class="label">Notes</span>
        <span class="muted small">Song story, arrangement ideas, co-writer notes, to-dos.</span>
        <textarea id="notes" class="writing" placeholder="What's this song about?">${esc(project.notes)}</textarea>
      </label>
    </div>
    <p class="muted small" id="word-count"></p>`;
  const count = () => {
    const words = (project.lyrics.match(/\S+/g) || []).length;
    const lines = project.lyrics.split('\n').filter((l) => l.trim()).length;
    $('#word-count').textContent = `${words} words · ${lines} lines`;
  };
  count();
  const alts = mountAlternates({ textarea: $('#lyrics'), project, field: 'lyrics', panel: $('#lyric-alts'), onChange: scheduleSave });
  alts.refresh();
  $('#add-lyric-alt').addEventListener('click', (e) => {
    e.preventDefault();
    alts.addAtCursor();
  });
  $('#lyrics').addEventListener('input', (e) => {
    project.lyrics = e.target.value;
    count();
    scheduleSave();
    alts.refresh();
  });
  $('#notes').addEventListener('input', (e) => {
    project.notes = e.target.value;
    scheduleSave();
  });
  return null;
}

// ---------------------------------------------------------------- tab: voice memos

async function renderMemos({ project, body }) {
  const supported = recordingSupported();
  body.innerHTML = `
    <div class="recorder card" id="recorder">
      <div class="rec-visual">
        <div class="rec-flame" id="rec-flame" aria-hidden="true">${icon('flame')}</div>
      </div>
      <div class="rec-info">
        <div class="rec-time"><span id="rec-time">0:00</span><span class="muted"> / ${fmtTime(MAX_SECONDS)}</span></div>
        <div class="rec-progress" aria-hidden="true"><div id="rec-bar"></div></div>
        <p class="muted small" id="rec-hint">${supported ? 'Voice memos can be up to 5 minutes long.' : 'Recording is not supported in this browser. You can still upload audio files in the Files tab.'}</p>
      </div>
      <div class="rec-controls">
        <button class="btn btn-record" id="rec-start" ${supported ? '' : 'disabled'}>${icon('mic')} Record</button>
        <button class="btn" id="rec-pause" hidden>${icon('pause')} Pause</button>
        <button class="btn btn-primary" id="rec-stop" hidden>${icon('stop')} Stop & save</button>
        <button class="btn btn-ghost" id="rec-cancel" hidden>Discard</button>
      </div>
    </div>
    <h3 class="list-title">Memos</h3>
    <ul id="memo-list" class="media-list"></ul>`;

  const list = $('#memo-list');
  const drawList = async () => {
    releaseUrls();
    const memos = (await db.listMedia(project.id)).filter((m) => m.kind === 'memo');
    if (!memos.length) {
      list.innerHTML = `<li class="empty-row muted">No memos yet. Hum the melody before it slips away.</li>`;
      return;
    }
    list.innerHTML = memos
      .map(
        (m) => `
      <li class="media-item" data-id="${esc(m.id)}">
        <div class="media-icon">${icon('audio')}</div>
        <div class="media-body">
          <input class="media-name" value="${esc(m.name)}" aria-label="Memo name" data-rename>
          <div class="muted small">${esc(dateLabel(m.createdAt))} · ${fmtTime(m.duration)} · ${fmtSize(m.size)}</div>
          <audio controls preload="metadata" src="${blobUrl(m.blob)}"></audio>
        </div>
        <div class="media-actions">
          <button class="btn btn-sm btn-icon" data-dl aria-label="Download memo">${icon('download')}</button>
          <button class="btn btn-sm btn-icon danger" data-del aria-label="Delete memo">${icon('trash')}</button>
        </div>
      </li>`,
      )
      .join('');
  };
  await drawList();
  bindMediaList(list, project, drawList);

  let session = null;
  const ui = {
    start: $('#rec-start'), pause: $('#rec-pause'), stop: $('#rec-stop'), cancel: $('#rec-cancel'),
    time: $('#rec-time'), bar: $('#rec-bar'), flame: $('#rec-flame'), hint: $('#rec-hint'), box: $('#recorder'),
  };
  const setRecordingUI = (on) => {
    ui.start.hidden = on;
    ui.pause.hidden = ui.stop.hidden = ui.cancel.hidden = !on;
    ui.box.classList.toggle('recording', on);
    if (!on) {
      ui.time.textContent = '0:00';
      ui.bar.style.width = '0%';
      ui.flame.style.setProperty('--level', 0);
    }
  };

  const begin = async () => {
    try {
      session = await startRecording({
        onTick: (s) => {
          ui.time.textContent = fmtTime(s);
          ui.bar.style.width = `${(s / MAX_SECONDS) * 100}%`;
          const left = MAX_SECONDS - s;
          ui.hint.textContent = left <= 30 ? `${Math.ceil(left)} seconds left` : 'Recording… speak, sing or play.';
        },
        onLevel: (l) => ui.flame.style.setProperty('--level', l.toFixed(3)),
        onStop: async ({ blob, duration }) => {
          session = null;
          setRecordingUI(false);
          ui.hint.textContent = 'Voice memos can be up to 5 minutes long.';
          if (!blob.size) return toast('Nothing was recorded', { error: true });
          const ext = extensionFor(blob.type);
          await db.addMedia(project.id, {
            kind: 'memo',
            name: `Memo ${dateLabel(Date.now())}`,
            blob: new File([blob], `memo.${ext}`, { type: blob.type }),
            duration,
          });
          toast(duration >= MAX_SECONDS - 0.5 ? 'Reached 5 minutes — memo saved' : 'Memo saved');
          drawList();
        },
        onError: (err) => {
          session = null;
          setRecordingUI(false);
          toast(`Recording failed: ${err.message || err}`, { error: true });
        },
      });
      setRecordingUI(true);
    } catch (err) {
      const denied = err.name === 'NotAllowedError' || err.name === 'SecurityError';
      toast(denied ? 'Microphone access was blocked. Allow it in your browser settings to record.' : `Couldn't start recording: ${err.message}`, { error: true });
    }
  };

  ui.start.onclick = begin;
  ui.stop.onclick = () => session?.stop();
  ui.cancel.onclick = () => {
    session?.cancel();
    session = null;
    setRecordingUI(false);
    toast('Recording discarded');
  };
  ui.pause.onclick = () => {
    if (!session) return;
    if (session.state === 'recording') {
      session.pause();
      ui.pause.innerHTML = `${icon('mic')} Resume`;
      ui.box.classList.add('paused');
    } else {
      session.resume();
      ui.pause.innerHTML = `${icon('pause')} Pause`;
      ui.box.classList.remove('paused');
    }
  };

  if (supported && sessionStorage.getItem('bonfire.autoRecord') === project.id) {
    sessionStorage.removeItem('bonfire.autoRecord');
    begin();
  }

  // Leaving the tab mid-recording saves what was captured so far.
  return () =>
    new Promise((resolve) => {
      if (!session) return resolve();
      session.stop();
      setTimeout(resolve, 300);
    });
}

// ---------------------------------------------------------------- tab: files

async function renderFiles({ project, body }) {
  body.innerHTML = `
    <label class="dropzone card">
      <input type="file" id="file-input" multiple hidden>
      ${icon('upload')}
      <strong>Drop files here or click to upload</strong>
      <span class="muted small">Demos, recordings, lyric sheets, ChordPro charts, PDFs, photos of notebook pages…</span>
    </label>
    <h3 class="list-title">Files</h3>
    <ul id="file-list" class="media-list"></ul>`;

  const list = $('#file-list');
  const drawList = async () => {
    releaseUrls();
    const files = (await db.listMedia(project.id)).filter((m) => m.kind === 'file');
    if (!files.length) {
      list.innerHTML = `<li class="empty-row muted">No files yet.</li>`;
      return;
    }
    list.innerHTML = files
      .map((m) => {
        const url = blobUrl(m.blob);
        let previewHTML = '';
        if (m.type.startsWith('audio/')) previewHTML = `<audio controls preload="metadata" src="${url}"></audio>`;
        else if (m.type.startsWith('video/')) previewHTML = `<video controls preload="metadata" src="${url}" class="media-video"></video>`;
        else if (m.type.startsWith('image/')) previewHTML = `<a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${esc(m.name)}" class="media-thumb"></a>`;
        return `
        <li class="media-item" data-id="${esc(m.id)}">
          <div class="media-icon">${icon(fileIcon(m.type, m.name))}</div>
          <div class="media-body">
            <input class="media-name" value="${esc(m.name)}" aria-label="File name" data-rename>
            <div class="muted small">${esc(dateLabel(m.createdAt))} · ${fmtSize(m.size)}</div>
            ${previewHTML}
          </div>
          <div class="media-actions">
            ${isTextChart(m.name, m.type) ? `<button class="btn btn-sm" data-use-chart>${icon('music')} Use as chart</button>` : ''}
            ${m.type === 'application/pdf' ? `<a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">${icon('eye')} Open</a>` : ''}
            <button class="btn btn-sm btn-icon" data-dl aria-label="Download file">${icon('download')}</button>
            <button class="btn btn-sm btn-icon danger" data-del aria-label="Delete file">${icon('trash')}</button>
          </div>
        </li>`;
      })
      .join('');
  };
  await drawList();
  bindMediaList(list, project, drawList);

  const input = $('#file-input');
  input.onchange = async () => {
    if (!input.files.length) return;
    await uploadFiles(project.id, [...input.files]);
    input.value = '';
    Object.assign(project, await db.getProject(project.id));
    drawList();
  };
  bindDropZone($('.dropzone', body), async (files) => {
    await uploadFiles(project.id, files);
    Object.assign(project, await db.getProject(project.id));
    drawList();
  });

  list.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-use-chart]')) return;
    const id = e.target.closest('[data-id]').dataset.id;
    const rec = (await db.listMedia(project.id)).find((m) => m.id === id);
    if (project.chart.trim() && !confirm('Replace the current chord chart with this file? The current chart is saved in version history.')) return;
    await snapshot(project.id, snapshotData(project), { label: `Before using “${rec.name}” as the chart` });
    project.chart = await rec.blob.text();
    const meta = parseChart(project.chart).meta;
    if (meta.key) project.key = meta.key;
    await db.saveProject(project);
    toast('Chart updated');
    location.hash = `#/p/${project.id}/chart`;
  });
  return null;
}

function bindMediaList(list, project, redraw) {
  list.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-id]');
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.closest('[data-del]')) {
      const name = $('[data-rename]', item).value;
      if (!confirm(`Delete “${name}”?`)) return;
      await db.deleteMedia(id);
      toast('Deleted');
      redraw();
    } else if (e.target.closest('[data-dl]')) {
      const rec = (await db.listMedia(project.id)).find((m) => m.id === id);
      let name = rec.name;
      if (!/\.[a-z0-9]{2,5}$/i.test(name)) name += '.' + extensionFor(rec.type);
      download(rec.blob, `${safeName(project.title)} - ${name}`);
    }
  });
  list.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-rename]')) return;
    const id = e.target.closest('[data-id]').dataset.id;
    await db.updateMedia(id, { name: e.target.value.trim() || 'Untitled' });
    toast('Renamed');
  });
}

// ---------------------------------------------------------------- chart viewer (performance mode)

function renderChartView(project) {
  document.title = `${project.title} (chart) · Bonfire Songwriters`;
  const stateKey = `bonfire.transpose.${project.id}`;
  const state = Object.assign(
    { steps: 0, lyricsOnly: false, columns: false },
    JSON.parse(sessionStorage.getItem(stateKey) || '{}'),
  );
  const keyOptions = KEYS.map((k) => (/m$/.test(project.key) ? k + 'm' : k));

  view.innerHTML = `
    <div class="viewer-bar">
      <a class="back" href="#/p/${esc(project.id)}/chart">${icon('back')} Edit</a>
      <div class="viewer-controls">
        <div class="transpose" role="group" aria-label="Transpose">
          <button class="btn btn-icon" data-step="-1" aria-label="Transpose down a half step">−</button>
          <label class="key-pick"><span class="muted small">Key</span>
            <select id="to-key" aria-label="Transpose to key">${keyOptions.map((k) => `<option>${k}</option>`).join('')}</select>
          </label>
          <button class="btn btn-icon" data-step="1" aria-label="Transpose up a half step">+</button>
        </div>
        <button class="btn btn-sm" id="reset-key" hidden>Original (${esc(project.key)})</button>
        <div class="btn-group">
          <select id="spelling" class="btn btn-sm" aria-label="Accidentals">
            <option value="auto">♯/♭ auto</option><option value="sharps">Sharps ♯</option><option value="flats">Flats ♭</option>
          </select>
          <button class="btn btn-sm" id="nashville" aria-pressed="${settings.nashville}">1-4-5</button>
          <button class="btn btn-sm" id="lyrics-only" aria-pressed="${state.lyricsOnly}">Lyrics only</button>
          ${diagramsEnabled() ? `<button class="btn btn-sm" id="diagrams" aria-pressed="${settings.showDiagrams}">Diagrams</button>` : ''}
          <button class="btn btn-sm only-wide" id="columns" aria-pressed="${state.columns}">2 columns</button>
        </div>
        <div class="btn-group" aria-label="Text size">
          <button class="btn btn-sm btn-icon" data-size="-1" aria-label="Smaller text">A−</button>
          <button class="btn btn-sm btn-icon" data-size="1" aria-label="Larger text">A+</button>
        </div>
        <button class="btn btn-sm" id="save-key" hidden>${icon('check')} Save in this key</button>
        <button class="btn btn-sm" id="export">${icon('download')} PDF / Word</button>
        <button class="btn btn-sm btn-primary" id="stage" title="Full-screen chart with auto-scroll for playing live">${icon('stage')} Stage</button>
        <button class="btn btn-sm btn-icon" id="print" aria-label="Print chart">${icon('print')}</button>
      </div>
    </div>
    <article class="chart-sheet">
      <header class="sheet-head">
        <h1>${esc(project.title)}</h1>
        ${project.artist ? `<p class="muted">${esc(project.artist)}</p>` : ''}
        <p class="sheet-meta" id="sheet-meta"></p>
      </header>
      <div id="diagram-strip"></div>
      <div id="chart" class="chart"></div>
    </article>`;

  $('#spelling').value = settings.spelling;
  const draw = () => {
    sessionStorage.setItem(stateKey, JSON.stringify(state));
    const target = transposeKey(project.key, state.steps);
    $('#to-key').value = keyOptions.find((k) => semitonesBetween(k, target) === 0) || keyOptions[0];
    $('#reset-key').hidden = $('#save-key').hidden = state.steps === 0;
    const metaBits = [`Key of <strong>${esc(target)}</strong>${state.steps ? ` <span class="muted">(${state.steps > 0 ? '+' : ''}${state.steps})</span>` : ''}`];
    if (project.capo) metaBits.push(`Capo ${project.capo} — play ${esc(transposeKey(target, -project.capo))} shapes`);
    if (project.tempo) metaBits.push(`${esc(project.tempo)} BPM`);
    if (project.timeSignature) metaBits.push(esc(project.timeSignature));
    $('#sheet-meta').innerHTML = metaBits.join(' · ');
    const chart = $('#chart');
    chart.style.setProperty('--chart-size', `${settings.fontSize}px`);
    chart.classList.toggle('two-col', state.columns);
    chart.innerHTML = project.chart.trim()
      ? chartHTML(project.chart, { steps: state.steps, key: project.key, spelling: settings.spelling, nashville: settings.nashville, lyricsOnly: state.lyricsOnly })
      : `<div class="empty"><p>This song doesn't have a chord chart yet.</p><a class="btn btn-primary" href="#/p/${esc(project.id)}/chart">Write one</a></div>`;
    chart.classList.toggle('chords-clickable', diagramsEnabled() && !state.lyricsOnly);
    const useFlats = settings.spelling === 'flats' || (settings.spelling === 'auto' && keyUsesFlats(target));
    $('#diagram-strip').innerHTML = settings.showDiagrams && !state.lyricsOnly
      ? diagramStripHTML(transposeSource(project.chart, state.steps, useFlats), { capo: project.capo, key: target })
      : '';
  };
  draw();

  const normalize = (n) => ((((n + 6) % 12) + 12) % 12) - 6; // keep within -6..+5
  view.onclick = async (e) => {
    // Tap a chord in the chart to see how to play it.
    const chordEl = e.target.closest('#chart .chord[data-chord]');
    if (chordEl && diagramsEnabled()) {
      const target = transposeKey(project.key, state.steps);
      const chord = shapeName(chordEl.dataset.chord, project.capo, target);
      return showDiagramPopover(chordEl, chord, { note: project.capo ? `Capo ${project.capo} shape for ${chordEl.dataset.chord}` : '' });
    }
    const t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'diagrams') {
      settings.showDiagrams = !settings.showDiagrams;
      saveSettings();
      t.setAttribute('aria-pressed', settings.showDiagrams);
    } else if (t.dataset.step) state.steps = normalize(state.steps + Number(t.dataset.step));
    else if (t.dataset.size) {
      settings.fontSize = Math.max(12, Math.min(36, settings.fontSize + Number(t.dataset.size) * 2));
      saveSettings();
    } else if (t.id === 'reset-key') state.steps = 0;
    else if (t.id === 'nashville') {
      settings.nashville = !settings.nashville;
      saveSettings();
      t.setAttribute('aria-pressed', settings.nashville);
    } else if (t.id === 'lyrics-only') {
      state.lyricsOnly = !state.lyricsOnly;
      t.setAttribute('aria-pressed', state.lyricsOnly);
    } else if (t.id === 'columns') {
      state.columns = !state.columns;
      t.setAttribute('aria-pressed', state.columns);
    } else if (t.id === 'print') return window.print();
    else if (t.id === 'export') return openExportDialog([project], { steps: state.steps });
    else if (t.id === 'stage') {
      location.hash = `#/stage/p/${encodeURIComponent(project.id)}${state.steps ? `/${encodeURIComponent(transposeKey(project.key, state.steps))}` : ''}`;
      return;
    }
    else if (t.id === 'save-key') {
      const newKey = transposeKey(project.key, state.steps);
      if (!confirm(`Rewrite the chart in ${newKey}? (You can always transpose back.)`)) return;
      const useFlats = settings.spelling === 'flats' || (settings.spelling === 'auto' && keyUsesFlats(newKey));
      await snapshot(project.id, snapshotData(project), { label: `Before moving to ${newKey}` });
      project.chart = transposeSource(project.chart, state.steps, useFlats);
      for (const a of project.alternates.filter((x) => x.field === 'chart')) {
        a.line = transposeSource(a.line, state.steps, useFlats);
        a.options = a.options.map((o) => transposeSource(o, state.steps, useFlats));
      }
      project.key = newKey;
      state.steps = 0;
      await db.saveProject(project);
      toast(`Saved in ${newKey}`);
      $('#reset-key').textContent = `Original (${newKey})`;
    } else return;
    draw();
  };
  $('#to-key').onchange = (e) => {
    state.steps = normalize(semitonesBetween(project.key, e.target.value));
    draw();
  };
  $('#spelling').onchange = (e) => {
    settings.spelling = e.target.value;
    saveSettings();
    draw();
  };
  const onKey = (e) => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'ArrowUp' || e.key === ']') (state.steps = normalize(state.steps + 1)), draw();
    if (e.key === 'ArrowDown' || e.key === '[') (state.steps = normalize(state.steps - 1)), draw();
  };
  document.addEventListener('keydown', onKey);
  cleanupView = () => {
    document.removeEventListener('keydown', onKey);
    view.onclick = null;
    closePopover();
  };
}

// ---------------------------------------------------------------- settings dialog

$('#settings-btn').addEventListener('click', async () => {
  const dlg = $('#settings-dialog');
  $('#set-theme').value = settings.theme;
  $('#set-spelling').value = settings.spelling;
  $('#set-instrument').value = settings.instrument;
  $('#set-lefty').checked = settings.leftHanded;
  const info = await db.storageInfo();
  $('#storage-info').innerHTML = info.usage != null
    ? `Using <strong>${fmtSize(info.usage)}</strong> of about ${fmtSize(info.quota)} available in this browser. ${info.persisted ? '✅ Storage is protected from automatic cleanup.' : '⚠️ The browser may clear this data if space runs low.'}`
    : 'Storage details are not available in this browser.';
  $('#persist-btn').hidden = info.persisted;
  dlg.showModal();
});
$('#set-theme').addEventListener('change', (e) => {
  settings.theme = e.target.value;
  saveSettings();
  applyTheme();
});
$('#set-spelling').addEventListener('change', (e) => {
  settings.spelling = e.target.value;
  saveSettings();
});
$('#set-instrument').addEventListener('change', (e) => {
  settings.instrument = e.target.value;
  saveSettings();
  route();
});
$('#set-lefty').addEventListener('change', (e) => {
  settings.leftHanded = e.target.checked;
  saveSettings();
  route();
});
$('#persist-btn').addEventListener('click', async () => {
  const ok = await db.requestPersistence();
  toast(ok ? 'Storage protected' : 'The browser declined — keep regular backups', { error: !ok });
  $('#persist-btn').hidden = ok;
});
$('#export-all').addEventListener('click', async () => {
  const ids = (await db.listProjects()).map((p) => p.id);
  if (!ids.length) return toast('Nothing to back up yet');
  const data = await db.exportProjects(ids);
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `bonfire-backup-${new Date().toISOString().slice(0, 10)}.json`);
});
$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const n = await db.importBackup(JSON.parse(await file.text()));
    toast(`Imported ${n} project${n === 1 ? '' : 's'}`);
    $('#settings-dialog').close();
    route();
  } catch (err) {
    toast(err.message, { error: true });
  } finally {
    e.target.value = '';
  }
});
$$('dialog [data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// ---------------------------------------------------------------- boot

// Close open dropdown menus when clicking elsewhere.
document.addEventListener('click', (e) => {
  $$('details.menu[open]').forEach((d) => !d.contains(e.target) && d.removeAttribute('open'));
});

// Ask once for persistent storage so recordings aren't evicted.
db.requestPersistence().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
route();
