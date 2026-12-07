// Song status pipeline and stats. Pure functions so they can be unit tested.

export const STATUSES = [
  { id: 'idea', label: 'Idea', emoji: '💡' },
  { id: 'writing', label: 'Writing', emoji: '✍️' },
  { id: 'demo', label: 'Demo', emoji: '🎙️' },
  { id: 'done', label: 'Done', emoji: '✅' },
  { id: 'released', label: 'Released', emoji: '🚀' },
];

export const statusInfo = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];
export const statusRank = (id) => Math.max(0, STATUSES.findIndex((s) => s.id === id));

/**
 * Projects that reached Done (or Released) during the calendar month containing `now`.
 * A song counts once, even if it moved back and forth.
 */
export function finishedInMonth(projects, now = Date.now()) {
  const d = new Date(now);
  const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  return projects.filter((p) =>
    (p.statusHistory || []).some((h) => (h.status === 'done' || h.status === 'released') && h.at >= start && h.at < end),
  );
}

export const SORTS = {
  recent: { label: 'Recently edited', fn: (a, b) => b.updatedAt - a.updatedAt },
  title: { label: 'Title A–Z', fn: (a, b) => (a.title || '').localeCompare(b.title || '') },
  status: { label: 'Status', fn: (a, b) => statusRank(a.status) - statusRank(b.status) || b.updatedAt - a.updatedAt },
  key: { label: 'Key', fn: (a, b) => (a.key || '').localeCompare(b.key || '') || (a.title || '').localeCompare(b.title || '') },
  created: { label: 'Newest first', fn: (a, b) => b.createdAt - a.createdAt },
};

/** Filter + sort projects for the home page. */
export function filterProjects(projects, { query = '', status = 'all', collection = 'all', sort = 'recent' } = {}, collections = []) {
  const needle = query.trim().toLowerCase();
  const names = Object.fromEntries(collections.map((c) => [c.id, c.name]));
  return projects
    .filter((p) => status === 'all' || p.status === status)
    .filter((p) => collection === 'all' || (p.collectionIds || []).includes(collection))
    .filter(
      (p) =>
        !needle ||
        [
          p.title, p.artist, p.key, (p.tags || []).join(' '), p.chart, p.lyrics,
          statusInfo(p.status).label, (p.collectionIds || []).map((id) => names[id]).join(' '),
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle),
    )
    .sort((SORTS[sort] || SORTS.recent).fn);
}
