// Local storage layer built on IndexedDB.
// Projects (text + metadata) and media (voice memos, uploaded files) live in
// separate stores so listing projects never loads audio into memory.

const DB_NAME = 'bonfire-songwriters';
const DB_VERSION = 2;

let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) {
        const s = db.createObjectStore('projects', { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt');
      }
      if (!db.objectStoreNames.contains('media')) {
        const s = db.createObjectStore('media', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      // v2: version history, collections and setlists.
      if (!db.objectStoreNames.contains('versions')) {
        const s = db.createObjectStore('versions', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      if (!db.objectStoreNames.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('setlists')) db.createObjectStore('setlists', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        let result;
        Promise.resolve(fn(s)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

const req2p = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export function newProject(fields = {}) {
  const now = Date.now();
  return {
    id: uid(),
    title: 'Untitled Song',
    artist: '',
    key: 'G',
    tempo: '',
    timeSignature: '4/4',
    capo: 0,
    copyright: '',
    length: '',
    scrollSpeed: 1,
    tags: [],
    chart: '',
    lyrics: '',
    notes: '',
    status: 'idea',
    statusHistory: [{ status: 'idea', at: now }],
    collectionIds: [],
    alternates: [],
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

/** Fill in fields added after a project was first saved (older projects, imported backups). */
export function withDefaults(p) {
  if (!p) return p;
  if (!p.status) {
    p.status = (p.chart || p.lyrics || '').trim() ? 'writing' : 'idea';
    p.statusHistory = [{ status: p.status, at: p.createdAt || Date.now() }];
  }
  p.statusHistory ??= [];
  p.collectionIds ??= [];
  p.alternates ??= [];
  p.length ??= '';
  p.scrollSpeed ??= 1;
  return p;
}

export function setStatus(project, status) {
  if (project.status === status) return project;
  project.status = status;
  project.statusHistory = [...(project.statusHistory || []), { status, at: Date.now() }];
  return project;
}

export async function listProjects() {
  const all = await tx('projects', 'readonly', (s) => req2p(s.getAll()));
  return all.map(withDefaults).sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getProject = (id) => tx('projects', 'readonly', (s) => req2p(s.get(id))).then(withDefaults);

export function saveProject(project, { touch = true } = {}) {
  if (touch) project.updatedAt = Date.now();
  return tx('projects', 'readwrite', (s) => req2p(s.put(project))).then(() => project);
}

export async function deleteProject(id) {
  const media = await listMedia(id);
  await tx('media', 'readwrite', (s) => Promise.all(media.map((m) => req2p(s.delete(m.id)))));
  const versions = await tx('versions', 'readonly', (s) => req2p(s.index('projectId').getAllKeys(id)));
  await tx('versions', 'readwrite', (s) => Promise.all(versions.map((k) => req2p(s.delete(k)))));
  for (const set of await listSetlists()) {
    if (set.items.some((it) => it.projectId === id)) await saveSetlist({ ...set, items: set.items.filter((it) => it.projectId !== id) });
  }
  await tx('projects', 'readwrite', (s) => req2p(s.delete(id)));
}

/**
 * Media record: { id, projectId, kind: 'memo' | 'file', name, type, size, duration?, blob, createdAt }
 */
export async function addMedia(projectId, { kind, name, blob, duration = null }) {
  const record = {
    id: uid(),
    projectId,
    kind,
    name,
    type: blob.type || 'application/octet-stream',
    size: blob.size,
    duration,
    blob,
    createdAt: Date.now(),
  };
  await tx('media', 'readwrite', (s) => req2p(s.put(record)));
  await touchProject(projectId);
  return record;
}

export async function listMedia(projectId) {
  const all = await tx('media', 'readonly', (s) => req2p(s.index('projectId').getAll(projectId)));
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

/** Lightweight counts per project for the home page (no blobs kept around). */
export async function mediaCounts() {
  const counts = {};
  await tx('media', 'readonly', (s) => {
    const req = s.openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const { projectId, kind } = c.value;
      counts[projectId] ??= { memo: 0, file: 0 };
      counts[projectId][kind] = (counts[projectId][kind] || 0) + 1;
      c.continue();
    };
  });
  return counts;
}

export async function updateMedia(id, fields) {
  const rec = await tx('media', 'readonly', (s) => req2p(s.get(id)));
  if (!rec) return;
  Object.assign(rec, fields);
  await tx('media', 'readwrite', (s) => req2p(s.put(rec)));
  return rec;
}

export async function deleteMedia(id) {
  const rec = await tx('media', 'readonly', (s) => req2p(s.get(id)));
  await tx('media', 'readwrite', (s) => req2p(s.delete(id)));
  if (rec) await touchProject(rec.projectId);
}

async function touchProject(id) {
  const p = await getProject(id);
  if (p) await saveProject(p);
}

// ---------- Version history ----------
// { id, projectId, createdAt, label, auto, data } — see versions.js for what `data` holds.

export async function addVersion(projectId, data, { label = '', auto = false } = {}) {
  const v = { id: uid(), projectId, createdAt: Date.now(), label, auto, data };
  await tx('versions', 'readwrite', (s) => req2p(s.put(v)));
  return v;
}

export async function listVersions(projectId) {
  const all = await tx('versions', 'readonly', (s) => req2p(s.index('projectId').getAll(projectId)));
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export const deleteVersions = (ids) =>
  tx('versions', 'readwrite', (s) => Promise.all(ids.map((id) => req2p(s.delete(id)))));

export async function renameVersion(id, label) {
  const v = await tx('versions', 'readonly', (s) => req2p(s.get(id)));
  if (!v) return;
  v.label = label;
  v.auto = false; // naming a version keeps it forever
  await tx('versions', 'readwrite', (s) => req2p(s.put(v)));
}

// ---------- Setlists ----------
// { id, name, date: 'YYYY-MM-DD', notes, items: [{ id, projectId, key: string|null, note }], createdAt, updatedAt }

export const listSetlists = () => tx('setlists', 'readonly', (s) => req2p(s.getAll()));
export const getSetlist = (id) => tx('setlists', 'readonly', (s) => req2p(s.get(id)));

export async function saveSetlist(fields) {
  const now = Date.now();
  const set = { id: uid(), name: 'New setlist', date: '', notes: '', items: [], createdAt: now, ...fields, updatedAt: now };
  await tx('setlists', 'readwrite', (s) => req2p(s.put(set)));
  return set;
}

export const deleteSetlist = (id) => tx('setlists', 'readwrite', (s) => req2p(s.delete(id)));

// ---------- Collections ----------
// { id, name, color, createdAt }. Membership lives on the project (project.collectionIds).

export const COLLECTION_COLORS = ['#e2562b', '#f29a2e', '#d4a017', '#5a9e6f', '#3b82c4', '#8b5cf6', '#c2417a', '#7a6656'];

export async function listCollections() {
  const all = await tx('collections', 'readonly', (s) => req2p(s.getAll()));
  return all.sort((a, b) => a.name.localeCompare(b.name));
}

export const getCollection = (id) => tx('collections', 'readonly', (s) => req2p(s.get(id)));

export async function saveCollection(fields) {
  const existing = fields.id ? await getCollection(fields.id) : null;
  const count = (await listCollections()).length;
  const c = {
    id: uid(),
    name: 'New collection',
    color: COLLECTION_COLORS[count % COLLECTION_COLORS.length],
    createdAt: Date.now(),
    ...existing,
    ...fields,
  };
  await tx('collections', 'readwrite', (s) => req2p(s.put(c)));
  return c;
}

export async function deleteCollection(id) {
  for (const p of await listProjects()) {
    if (p.collectionIds.includes(id)) {
      p.collectionIds = p.collectionIds.filter((c) => c !== id);
      await saveProject(p, { touch: false });
    }
  }
  await tx('collections', 'readwrite', (s) => req2p(s.delete(id)));
}

// ---------- Backup: export / import a project as a single JSON file ----------

const blobToDataURL = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

export async function exportProjects(ids) {
  const projects = [];
  for (const id of ids) {
    const project = await getProject(id);
    if (!project) continue;
    const media = await Promise.all(
      (await listMedia(id)).map(async ({ blob, ...m }) => ({ ...m, data: await blobToDataURL(blob) })),
    );
    projects.push({ project, media });
  }
  const used = new Set(projects.flatMap(({ project }) => project.collectionIds || []));
  const collections = (await listCollections()).filter((c) => used.has(c.id));
  // Setlists come along with the songs they use (songs not in this backup are left out of them).
  const exported = new Set(ids);
  const setlists = (await listSetlists())
    .map((set) => ({ ...set, items: set.items.filter((it) => exported.has(it.projectId)) }))
    .filter((set) => set.items.length);
  return { app: 'bonfire-songwriters', version: 3, exportedAt: new Date().toISOString(), projects, collections, setlists };
}

export async function importBackup(json) {
  if (json?.app !== 'bonfire-songwriters' || !Array.isArray(json.projects)) {
    throw new Error('This file is not a Bonfire Songwriters backup.');
  }
  // Collections are matched by id, then by name, so re-importing doesn't create duplicates.
  const collectionMap = {};
  const existingCollections = await listCollections();
  for (const c of json.collections || []) {
    const match = existingCollections.find((e) => e.id === c.id) || existingCollections.find((e) => e.name === c.name);
    collectionMap[c.id] = match ? match.id : (await saveCollection(c)).id;
  }
  let count = 0;
  const projectMap = {};
  for (const { project: rawProject, media = [] } of json.projects) {
    const project = withDefaults({ ...rawProject });
    project.collectionIds = project.collectionIds.map((id) => collectionMap[id]).filter(Boolean);
    const existing = await getProject(project.id);
    // Never overwrite an existing project silently: import as a copy instead.
    const p = existing ? { ...project, id: uid(), title: project.title + ' (imported)' } : project;
    await saveProject(p, { touch: false });
    projectMap[project.id] = p.id;
    for (const m of media) {
      const blob = await (await fetch(m.data)).blob();
      const { data, ...rest } = m;
      await tx('media', 'readwrite', (s) =>
        req2p(s.put({ ...rest, id: existing ? uid() : rest.id, projectId: p.id, blob })),
      );
    }
    count++;
  }
  // Setlists: skip one that already exists (same id), otherwise add it pointing at the imported songs.
  const existingSets = new Set((await listSetlists()).map((s) => s.id));
  for (const set of json.setlists || []) {
    if (existingSets.has(set.id)) continue;
    const items = (set.items || []).filter((it) => projectMap[it.projectId]).map((it) => ({ ...it, projectId: projectMap[it.projectId] }));
    if (items.length) await saveSetlist({ ...set, items, updatedAt: undefined });
  }
  return count;
}

export async function storageInfo() {
  const info = { persisted: false, usage: null, quota: null };
  if (navigator.storage?.persisted) info.persisted = await navigator.storage.persisted();
  if (navigator.storage?.estimate) Object.assign(info, await navigator.storage.estimate());
  return info;
}

export async function requestPersistence() {
  if (navigator.storage?.persist) return navigator.storage.persist();
  return false;
}
