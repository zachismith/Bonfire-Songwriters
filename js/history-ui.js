// Version history: taking snapshots and the history drawer (compare, preview, restore).

import * as db from './db.js';
import { $, esc, icon, toast, settings } from './ui.js';
import { snapshotData, shouldAutoSnapshot, sameData, versionsToPrune } from './versions.js';
import { diffLines, diffStats } from './diff.js';
import { chartHTML } from './render.js';

/**
 * Save a version of `data` (from snapshotData) for a project.
 * auto + respectInterval: skipped if an automatic version was taken in the last 10 minutes.
 * Always skipped if nothing changed since the newest version.
 */
export async function snapshot(projectId, data, { label = '', auto = true, respectInterval = false } = {}) {
  const versions = await db.listVersions(projectId);
  const latest = versions[0];
  if (latest && sameData(latest.data, data)) return null;
  if (respectInterval && !shouldAutoSnapshot(latest, data)) return null;
  const v = await db.addVersion(projectId, data, { label, auto });
  const prune = versionsToPrune([v, ...versions]);
  if (prune.length) await db.deleteVersions(prune);
  return v;
}

export async function saveNamedVersion(project) {
  const label = prompt('Name this version', `Version from ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
  if (label === null) return;
  const data = snapshotData(project);
  const versions = await db.listVersions(project.id);
  // If the newest version is identical, just name it instead of duplicating it.
  if (versions[0] && sameData(versions[0].data, data)) await db.renameVersion(versions[0].id, label.trim() || 'Named version');
  else await db.addVersion(project.id, data, { label: label.trim() || 'Named version', auto: false });
  toast('Version saved');
}

const when = (ts) =>
  new Date(ts).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const FIELD_LABELS = { chart: 'Chord chart', lyrics: 'Lyric drafts', notes: 'Notes' };
const META_LABELS = { title: 'Title', artist: 'Writers', key: 'Key', tempo: 'Tempo', timeSignature: 'Time', capo: 'Capo', copyright: 'Copyright' };

/** Open the history drawer. onRestore(data) is called with the chosen version's data. */
export async function openHistory(project, { onRestore }) {
  const dlg = $('#history-dialog');
  const list = $('#history-list', dlg);
  const detail = $('#history-detail', dlg);
  let versions = await db.listVersions(project.id);
  let selected = versions[0]?.id;
  let mode = 'compare';

  const drawList = () => {
    list.innerHTML = versions.length
      ? versions.map((v) => `
          <li>
            <button class="history-item ${v.id === selected ? 'active' : ''}" data-id="${esc(v.id)}">
              <span class="history-name">${v.label ? esc(v.label) : 'Auto-saved'}${v.auto ? '' : ' <span class="named" title="Named versions are kept forever">★</span>'}</span>
              <span class="muted small">${esc(when(v.createdAt))}</span>
            </button>
          </li>`).join('')
      : '<li class="muted small history-empty">No versions yet. The app saves one automatically when you come back to edit a song, and before big changes like transposing or restoring. You can also use “Save version” any time.</li>';
  };

  const drawDetail = () => {
    const v = versions.find((x) => x.id === selected);
    if (!v) {
      detail.innerHTML = '';
      return;
    }
    const current = snapshotData(project);
    let body = '';
    if (mode === 'compare') {
      const metaChanges = Object.entries(META_LABELS)
        .filter(([f]) => String(v.data[f] ?? '') !== String(current[f] ?? ''))
        .map(([f, label]) => `<li><strong>${label}:</strong> <del>${esc(v.data[f] ?? '—')}</del> → <ins>${esc(current[f] ?? '—')}</ins></li>`);
      const fieldDiffs = Object.entries(FIELD_LABELS)
        .map(([f, label]) => {
          const d = diffLines(v.data[f] || '', current[f] || '');
          const { added, removed } = diffStats(d);
          if (!added && !removed) return '';
          return `
            <h4>${label} <span class="muted small">+${added} −${removed}</span></h4>
            <pre class="diff">${d.map((l) => `<span class="diff-${l.type}" ${l.type === 'del' ? `data-copy="${esc(l.text)}" title="Click to copy this line"` : ''}>${l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '} ${esc(l.text) || ' '}</span>`).join('')}</pre>`;
        })
        .join('');
      body = metaChanges.length || fieldDiffs
        ? `<p class="muted small">Showing what changed from this version to now. <span class="diff-del-inline">Red lines</span> only exist in this version — click one to copy it.</p>
           ${metaChanges.length ? `<ul class="meta-changes">${metaChanges.join('')}</ul>` : ''}${fieldDiffs}`
        : '<p class="muted">This version is the same as the current song.</p>';
    } else {
      body = `
        <h3>${esc(v.data.title)} <span class="muted small">Key of ${esc(v.data.key)}</span></h3>
        <div class="chart" style="--chart-size:${settings.fontSize - 2}px">${chartHTML(v.data.chart || '', { key: v.data.key, spelling: settings.spelling })}</div>
        ${v.data.lyrics ? `<h4>Lyric drafts</h4><pre class="plain">${esc(v.data.lyrics)}</pre>` : ''}`;
    }
    detail.innerHTML = `
      <div class="history-actions">
        <div class="segmented" role="group">
          <button class="btn btn-sm" data-mode="compare" aria-pressed="${mode === 'compare'}">Compare with now</button>
          <button class="btn btn-sm" data-mode="preview" aria-pressed="${mode === 'preview'}">Preview</button>
        </div>
        <span class="spacer"></span>
        <button class="btn btn-sm" data-act="name">${v.auto ? '★ Keep & name' : 'Rename'}</button>
        <button class="btn btn-sm btn-icon danger" data-act="delete" aria-label="Delete version">${icon('trash')}</button>
        <button class="btn btn-sm btn-primary" data-act="restore">Restore this version</button>
      </div>
      <div class="history-body">${body}</div>`;
  };

  list.onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    selected = b.dataset.id;
    drawList();
    drawDetail();
  };
  detail.onclick = async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      await navigator.clipboard?.writeText(copy.dataset.copy).catch(() => {});
      toast('Line copied — paste it into the song');
      return;
    }
    const m = e.target.closest('[data-mode]')?.dataset.mode;
    if (m) {
      mode = m;
      return drawDetail();
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const v = versions.find((x) => x.id === selected);
    if (!act || !v) return;
    if (act === 'restore') {
      if (!confirm(`Restore the version from ${when(v.createdAt)}? Your current song is saved as a version first, so you can undo this.`)) return;
      await snapshot(project.id, snapshotData(project), { label: 'Before restoring', auto: true });
      dlg.close();
      await onRestore(structuredClone(v.data));
      toast('Version restored');
    } else if (act === 'name') {
      const label = prompt('Name this version', v.label || '');
      if (label === null) return;
      await db.renameVersion(v.id, label.trim() || 'Named version');
      versions = await db.listVersions(project.id);
      drawList();
      drawDetail();
    } else if (act === 'delete') {
      if (!confirm('Delete this version?')) return;
      await db.deleteVersions([v.id]);
      versions = await db.listVersions(project.id);
      selected = versions[0]?.id;
      drawList();
      drawDetail();
    }
  };

  drawList();
  drawDetail();
  dlg.showModal();
}
