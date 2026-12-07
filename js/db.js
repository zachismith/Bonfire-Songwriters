// Local storage layer built on IndexedDB.
// Projects (text + metadata) and media (voice memos, uploaded files) live in
// separate stores so listing projects never loads audio into memory.

const DB_NAME = 'bonfire-songwriters';
const DB_VERSION = 1;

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
    tags: [],
    chart: '',
    lyrics: '',
    notes: '',
    createdAt: now,
    updatedAt: now,
    ...fields,
  };
}

export async function listProjects() {
  const all = await tx('projects', 'readonly', (s) => req2p(s.getAll()));
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getProject = (id) => tx('projects', 'readonly', (s) => req2p(s.get(id)));

export function saveProject(project, { touch = true } = {}) {
  if (touch) project.updatedAt = Date.now();
  return tx('projects', 'readwrite', (s) => req2p(s.put(project))).then(() => project);
}

export async function deleteProject(id) {
  const media = await listMedia(id);
  await tx('media', 'readwrite', (s) => Promise.all(media.map((m) => req2p(s.delete(m.id)))));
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
  return { app: 'bonfire-songwriters', version: 1, exportedAt: new Date().toISOString(), projects };
}

export async function importBackup(json) {
  if (json?.app !== 'bonfire-songwriters' || !Array.isArray(json.projects)) {
    throw new Error('This file is not a Bonfire Songwriters backup.');
  }
  let count = 0;
  for (const { project, media = [] } of json.projects) {
    const existing = await getProject(project.id);
    // Never overwrite an existing project silently: import as a copy instead.
    const p = existing ? { ...project, id: uid(), title: project.title + ' (imported)' } : project;
    await saveProject(p, { touch: false });
    for (const m of media) {
      const blob = await (await fetch(m.data)).blob();
      const { data, ...rest } = m;
      await tx('media', 'readwrite', (s) =>
        req2p(s.put({ ...rest, id: existing ? uid() : rest.id, projectId: p.id, blob })),
      );
    }
    count++;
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
