import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishedInMonth, filterProjects, statusRank } from '../js/status.js';

const day = 86400000;
const now = new Date(2026, 11, 15).getTime();

const p = (id, fields) => ({ id, title: id, key: 'G', tags: [], chart: '', lyrics: '', collectionIds: [], updatedAt: 0, createdAt: 0, statusHistory: [], ...fields });

test('finishedInMonth counts songs reaching done/released this month, once each', () => {
  const projects = [
    p('a', { statusHistory: [{ status: 'done', at: now - day }, { status: 'writing', at: now }, { status: 'done', at: now }] }),
    p('b', { statusHistory: [{ status: 'released', at: now - 2 * day }] }),
    p('c', { statusHistory: [{ status: 'done', at: new Date(2026, 10, 30).getTime() }] }), // last month
    p('d', { statusHistory: [{ status: 'demo', at: now }] }),
  ];
  assert.deepEqual(finishedInMonth(projects, now).map((x) => x.id), ['a', 'b']);
});

test('filterProjects filters by status, collection and search (including collection names)', () => {
  const projects = [
    p('Embers', { status: 'done', collectionIds: ['ep'], updatedAt: 3 }),
    p('Ashes', { status: 'writing', updatedAt: 2, lyrics: 'smoke rises' }),
    p('Kindling', { status: 'done', updatedAt: 1 }),
  ];
  const cols = [{ id: 'ep', name: 'Winter EP' }];
  assert.deepEqual(filterProjects(projects, { status: 'done' }, cols).map((x) => x.id), ['Embers', 'Kindling']);
  assert.deepEqual(filterProjects(projects, { collection: 'ep' }, cols).map((x) => x.id), ['Embers']);
  assert.deepEqual(filterProjects(projects, { query: 'winter' }, cols).map((x) => x.id), ['Embers']);
  assert.deepEqual(filterProjects(projects, { query: 'smoke' }, cols).map((x) => x.id), ['Ashes']);
  assert.deepEqual(filterProjects(projects, { sort: 'title' }, cols).map((x) => x.id), ['Ashes', 'Embers', 'Kindling']);
  assert.deepEqual(filterProjects(projects, { sort: 'status' }, cols).map((x) => x.id), ['Ashes', 'Embers', 'Kindling']);
});

test('statusRank orders the pipeline', () => {
  assert.ok(statusRank('idea') < statusRank('writing'));
  assert.ok(statusRank('done') < statusRank('released'));
  assert.equal(statusRank('bogus'), 0);
});
