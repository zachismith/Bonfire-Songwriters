// Version history: snapshot rules and pruning. Pure functions (no storage access).

/** Fields captured in a version. Memos and files are never overwritten, so they're not included. */
export const SNAPSHOT_FIELDS = ['title', 'artist', 'key', 'tempo', 'timeSignature', 'capo', 'copyright', 'length', 'chart', 'lyrics', 'notes', 'alternates'];

export const AUTO_INTERVAL = 10 * 60 * 1000; // at most one automatic snapshot per 10 minutes
export const KEEP_RECENT_AUTO = 30;

export function snapshotData(project) {
  const data = {};
  for (const f of SNAPSHOT_FIELDS) data[f] = structuredClone(project[f] ?? null);
  return data;
}

export const sameData = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Should an automatic snapshot of `data` be taken, given the newest existing version?
 * Skips when nothing changed since that version, or when an automatic one was taken recently.
 */
export function shouldAutoSnapshot(latest, data, now = Date.now()) {
  if (!latest) return true;
  if (sameData(latest.data, data)) return false;
  if (latest.auto && now - latest.createdAt < AUTO_INTERVAL) return false;
  return true;
}

/**
 * Which versions to delete. Named versions are kept forever. Automatic ones: the newest 30 are kept;
 * older ones are thinned to the newest per calendar day.
 */
export function versionsToPrune(versions) {
  const autos = versions.filter((v) => v.auto).sort((a, b) => b.createdAt - a.createdAt);
  const older = autos.slice(KEEP_RECENT_AUTO);
  const seenDays = new Set();
  const remove = [];
  for (const v of older) {
    const d = new Date(v.createdAt);
    const day = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (seenDays.has(day)) remove.push(v.id);
    else seenDays.add(day);
  }
  return remove;
}
