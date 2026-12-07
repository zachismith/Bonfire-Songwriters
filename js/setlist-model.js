// Setlist and stage-mode helpers. Pure functions (unit tested in Node).

/** "4:30" → 270, "245" → 245 (seconds), "" → null. */
export function parseLength(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (/^\d+$/.test(t)) return Number(t);
  return null;
}

export function formatLength(secs) {
  if (secs == null) return '';
  const s = Math.round(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Total running time of a set; `missing` counts songs without a length. */
export function setLength(items, projectsById) {
  let total = 0;
  let missing = 0;
  for (const it of items) {
    const secs = parseLength(projectsById[it.projectId]?.length);
    if (secs == null) missing++;
    else total += secs;
  }
  return { total, missing };
}

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 3;
export const SPEED_STEP = 0.05;
/** Without a song length, auto-scroll moves at this many pixels per second at 1×. */
export const DEFAULT_PX_PER_SEC = 18;

export const clampSpeed = (v) => Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, v)) * 100) / 100;

/**
 * Auto-scroll speed in pixels per second.
 * With a song length, the chart scrolls from top to bottom over that length (minus a short lead-in,
 * so the first lines stay put while the intro plays). `multiplier` is the user's faster/slower adjustment.
 */
export function scrollSpeed({ scrollable, lengthSecs, multiplier = 1, leadIn = 8 }) {
  if (scrollable <= 0) return 0;
  const base = lengthSecs ? scrollable / Math.max(10, lengthSecs - leadIn) : DEFAULT_PX_PER_SEC;
  return base * clampSpeed(multiplier);
}

/** Move an item from one index to another (returns a new array). */
export function moveItem(list, from, to) {
  const out = list.slice();
  if (from < 0 || from >= out.length) return out;
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, it);
  return out;
}

/** "Sun, Dec 14" style label for a YYYY-MM-DD date string (local time). */
export function setDateLabel(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** Upcoming sets first (soonest first), then past sets (most recent first), then undated by last edit. */
export function sortSetlists(sets, today = new Date()) {
  const t = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const upcoming = sets.filter((s) => s.date && s.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  const past = sets.filter((s) => s.date && s.date < t).sort((a, b) => b.date.localeCompare(a.date));
  const undated = sets.filter((s) => !s.date).sort((a, b) => b.updatedAt - a.updatedAt);
  return [...upcoming, ...undated, ...past];
}
