// Shared UI helpers used by every view.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const view = document.querySelector('#view');

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fmtTime = (secs) => {
  const s = Math.max(0, Math.floor(secs || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const fmtSize = (bytes) => {
  if (bytes == null) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < u.length - 1) (n /= 1024), i++;
  return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`;
};

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
export function timeAgo(ts) {
  const diff = (ts - Date.now()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, secs] of units) if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  return 'just now';
}

export const dateLabel = (ts) =>
  new Date(ts).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function toast(message, { error = false } = {}) {
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' toast-error' : '');
  el.setAttribute('role', 'status');
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.classList.add('toast-out'), 2800);
  setTimeout(() => el.remove(), 3300);
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeName = (s) => String(s || 'untitled').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'untitled';

// Object URLs created for the current view; revoked on navigation.
let objectUrls = [];
export const blobUrl = (blob) => {
  const u = URL.createObjectURL(blob);
  objectUrls.push(u);
  return u;
};
export const releaseUrls = () => {
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  objectUrls = [];
};

// Settings persisted in localStorage.
const SETTINGS_KEY = 'bonfire.settings';
export const settings = Object.assign(
  { theme: 'system', spelling: 'auto', fontSize: 18, nashville: false, instrument: 'guitar', leftHanded: false, showPalette: true, showDiagrams: false },
  JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'),
);
export const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));


export const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
