// Stage mode: a distraction-free, full-screen chart for playing live, with auto-scroll.
// Routes: #/stage/s/:setlistId/:index and #/stage/p/:projectId[/:key]

import * as db from './db.js';
import { transposeKey, transposeSource, keyUsesFlats } from './chords.js';
import { chartHTML } from './render.js';
import { diagramStripHTML, diagramsEnabled } from './diagram-ui.js';
import { parseLength, formatLength, scrollSpeed, clampSpeed, SPEED_STEP } from './setlist-model.js';
import { itemSteps } from './setlists.js';
import { $, $$, view, esc, toast, icon, settings, saveSettings } from './ui.js';

const HIDE_BAR_AFTER = 3000;
const LEAD_IN = 8;

/**
 * songs: [{ project, item }] where item is a setlist item ({ key, note }) or null.
 * Returns a cleanup function.
 */
export function renderStage({ songs, index = 0, exitHash, setName = '', hashFor }) {
  let i = Math.max(0, Math.min(songs.length - 1, index));
  let playing = false;
  let pos = 0; // fractional scroll position driven by auto-scroll
  let leadUntil = 0; // timestamp the lead-in countdown ends
  let raf = 0;
  let last = 0;
  let hideTimer = 0;
  let wakeLock = null;
  let twoCol = false; // set by Fit on wide screens, reset when the song changes
  let enteredFullscreen = false;
  settings.stageFontSize ??= 26;

  document.body.classList.add('stage-on');
  document.title = `Stage · ${setName || songs[0].project.title}`;

  view.innerHTML = `
    <div class="stage" id="stage">
      <div class="stage-bar" id="stage-bar">
        <button class="btn btn-icon btn-ghost" data-s="exit" aria-label="Leave stage mode" title="Leave stage mode (Esc)">${icon('close')}</button>
        <div class="stage-title">
          <span id="st-pos" class="stage-pos"></span>
          <strong id="st-title"></strong>
          <span id="st-key" class="key-badge"></span>
        </div>
        <div class="stage-controls">
          <button class="btn btn-icon btn-ghost" data-s="prev" aria-label="Previous song">${icon('back')}</button>
          <button class="btn btn-icon btn-ghost" data-s="next" aria-label="Next song">${icon('next')}</button>
          <span class="stage-sep"></span>
          <button class="btn btn-primary stage-play" data-s="play" id="st-play" aria-label="Start auto-scroll" title="Auto-scroll (P)">${icon('play')}<span id="st-play-label">Scroll</span></button>
          <div class="speed" role="group" aria-label="Scroll speed">
            <button class="btn btn-icon btn-ghost" data-s="slower" aria-label="Scroll slower" title="Slower (−)">−</button>
            <span id="st-speed" class="speed-value" title="Scroll speed for this song"></span>
            <button class="btn btn-icon btn-ghost" data-s="faster" aria-label="Scroll faster" title="Faster (+)">+</button>
          </div>
          <span class="stage-sep"></span>
          <button class="btn btn-icon btn-ghost" data-s="smaller" aria-label="Smaller text">A−</button>
          <button class="btn btn-icon btn-ghost" data-s="bigger" aria-label="Larger text">A+</button>
          <button class="btn btn-ghost btn-sm" data-s="fit" title="Make the whole song fit on the screen">Fit</button>
          ${document.fullscreenEnabled ? `<button class="btn btn-icon btn-ghost" data-s="fullscreen" aria-label="Full screen" title="Full screen (F)">${icon('expand')}</button>` : ''}
        </div>
      </div>
      <div class="stage-scroll" id="stage-scroll" tabindex="0">
        <div class="stage-sheet">
          <header class="stage-head">
            <h1 id="st-h1"></h1>
            <p id="st-meta" class="sheet-meta"></p>
          </header>
          <div id="st-diagrams"></div>
          <div id="st-chart" class="chart stage-chart"></div>
          <div id="st-end" class="stage-end"></div>
        </div>
      </div>
      <div class="stage-foot" id="st-foot" aria-live="polite"></div>
      <div class="stage-progress"><span id="st-progress"></span></div>
    </div>`;

  const scroller = $('#stage-scroll');
  const bar = $('#stage-bar');
  // Keep the chart clear of the toolbar, whatever height it wraps to.
  const barSize = new ResizeObserver(() => $('#stage').style.setProperty('--bar-h', `${bar.offsetHeight}px`));
  barSize.observe(bar);
  const cur = () => songs[i];
  const steps = () => itemSteps(cur().project, cur().item);
  const targetKey = () => transposeKey(cur().project.key, steps());
  const maxScroll = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);

  function drawSong() {
    const { project, item } = cur();
    const key = targetKey();
    $('#st-pos').textContent = songs.length > 1 ? `${i + 1} / ${songs.length}` : '';
    $('#st-title').textContent = project.title;
    $('#st-h1').textContent = project.title;
    $('#st-key').textContent = key;
    const meta = [`Key of <strong>${esc(key)}</strong>`];
    if (project.capo) meta.push(`Capo ${project.capo} — play ${esc(transposeKey(key, -project.capo))} shapes`);
    if (project.tempo) meta.push(`${esc(project.tempo)} BPM`);
    if (project.timeSignature) meta.push(esc(project.timeSignature));
    if (project.length) meta.push(esc(project.length));
    $('#st-meta').innerHTML = meta.join(' · ');
    const chart = $('#st-chart');
    chart.style.setProperty('--chart-size', `${settings.stageFontSize}px`);
    chart.classList.toggle('two-col', twoCol);
    chart.innerHTML = project.chart?.trim()
      ? chartHTML(project.chart, { steps: steps(), key: project.key, spelling: settings.spelling, nashville: settings.nashville })
      : `<p class="muted">This song doesn't have a chord chart yet.</p>`;
    const useFlats = settings.spelling === 'flats' || (settings.spelling === 'auto' && keyUsesFlats(key));
    $('#st-diagrams').innerHTML = diagramsEnabled() && settings.showDiagrams && project.chart?.trim()
      ? diagramStripHTML(transposeSource(project.chart, steps(), useFlats), { capo: project.capo, key })
      : '';

    const next = songs[i + 1];
    const nextLabel = next ? `${esc(next.project.title)} <span class="key-badge">${esc(transposeKey(next.project.key, itemSteps(next.project, next.item)))}</span>` : '';
    const note = item?.note?.trim();
    $('#st-foot').innerHTML = next
      ? `<span class="muted">Next:</span> ${nextLabel}${note ? `<span class="stage-note">${icon('next')} ${esc(note)}</span>` : ''}`
      : songs.length > 1 ? '<span class="muted">Last song of the set</span>' : '';
    $('#st-end').innerHTML = next
      ? `${note ? `<p class="stage-note">${esc(note)}</p>` : ''}<button class="btn btn-lg" data-s="next">Next: ${nextLabel} ${icon('next')}</button>`
      : songs.length > 1 ? `<p class="muted">End of ${esc(setName || 'the set')} 🔥</p><button class="btn" data-s="exit">Leave stage mode</button>` : '';
    const prevBtn = $('.stage-bar [data-s="prev"]');
    const nextBtn = $('.stage-bar [data-s="next"]');
    prevBtn.disabled = i === 0;
    nextBtn.disabled = !next;
    prevBtn.hidden = nextBtn.hidden = songs.length < 2;
    drawSpeed();
  }

  function drawSpeed() {
    const m = clampSpeed(cur().project.scrollSpeed || 1);
    const len = parseLength(cur().project.length);
    $('#st-speed').textContent = `${m.toFixed(2).replace(/0$/, '')}×`;
    $('#st-speed').title = len
      ? `Paced to finish in ${formatLength(len)} at 1×`
      : 'No song length set: add one (e.g. 4:30) on the song or setlist page to pace the scroll to the song';
  }

  function drawPlay() {
    const btn = $('#st-play');
    btn.innerHTML = playing ? `${icon('pause')}<span id="st-play-label">${leadUntil > performance.now() ? `${Math.ceil((leadUntil - performance.now()) / 1000)}…` : 'Pause'}</span>` : `${icon('play')}<span>Scroll</span>`;
    btn.setAttribute('aria-label', playing ? 'Pause auto-scroll' : 'Start auto-scroll');
    btn.setAttribute('aria-pressed', playing);
    $('#stage').classList.toggle('is-playing', playing);
  }

  function drawProgress() {
    const m = maxScroll();
    $('#st-progress').style.width = `${m ? (scroller.scrollTop / m) * 100 : 100}%`;
  }

  // ---------- auto-scroll
  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!playing) return;
    if (now < leadUntil) {
      const label = $('#st-play-label');
      if (label) label.textContent = `${Math.ceil((leadUntil - now) / 1000)}…`;
      return;
    }
    if ($('#st-play-label')?.textContent !== 'Pause') drawPlay();
    const speed = scrollSpeed({
      scrollable: maxScroll(),
      lengthSecs: parseLength(cur().project.length),
      multiplier: cur().project.scrollSpeed || 1,
      leadIn: LEAD_IN,
    });
    pos = Math.min(maxScroll(), pos + speed * dt);
    scroller.scrollTop = pos;
    if (pos >= maxScroll() - 0.5) {
      playing = false;
      drawPlay();
      showBar();
    }
  }

  function setPlaying(on) {
    playing = on;
    if (on) {
      pos = scroller.scrollTop;
      // From the top, give the band the intro before the chart starts moving.
      leadUntil = pos < 2 && parseLength(cur().project.length) ? performance.now() + LEAD_IN * 1000 : 0;
      if (pos >= maxScroll() - 0.5) {
        playing = false;
        toast('Already at the end of the song');
      }
    }
    drawPlay();
    if (playing) scheduleHide();
    else showBar();
  }

  function changeSpeed(dir) {
    const p = cur().project;
    p.scrollSpeed = clampSpeed((p.scrollSpeed || 1) + dir * SPEED_STEP * 2);
    drawSpeed();
    db.saveProject(p, { touch: false }).catch(console.error); // remembered per song
    showBar();
    if (playing) scheduleHide();
  }

  // Keep the auto-scroll position in step with manual scrolling.
  const onScroll = () => {
    if (Math.abs(scroller.scrollTop - pos) > 2) pos = scroller.scrollTop;
    drawProgress();
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });

  // ---------- navigation
  function goTo(n) {
    if (n < 0 || n >= songs.length || n === i) return;
    i = n;
    twoCol = false;
    playing = false;
    pos = 0;
    drawSong();
    scroller.scrollTop = 0;
    drawPlay();
    drawProgress();
    showBar();
    if (hashFor) history.replaceState(null, '', hashFor(i));
  }

  function page(dir) {
    const atBottom = scroller.scrollTop >= maxScroll() - 4;
    const atTop = scroller.scrollTop <= 4;
    if (dir > 0 && atBottom) return goTo(i + 1);
    if (dir < 0 && atTop) return goTo(i - 1);
    scroller.scrollBy({ top: dir * scroller.clientHeight * 0.8, behavior: 'smooth' });
  }

  function fit() {
    // Largest text size (12–40px) at which the whole chart fits without scrolling.
    // (The sheet has extra room below the chart so the last lines can scroll up; only the chart itself counts.)
    const chart = $('#st-chart');
    const fits = () => chart.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop <= scroller.clientHeight - 8;
    const best = (cols) => {
      chart.classList.toggle('two-col', cols);
      let lo = 12;
      let hi = 40;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        chart.style.setProperty('--chart-size', `${mid}px`);
        if (fits()) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    const one = best(false);
    // On a wide screen, two columns often allow much bigger text.
    const two = scroller.clientWidth >= 900 ? best(true) : 0;
    twoCol = two > one + 1;
    const lo = twoCol ? two : one;
    settings.stageFontSize = lo;
    saveSettings();
    drawSong();
    scroller.scrollTop = 0;
    toast(fits() ? `Whole song fits at text size ${lo}` : 'Too long to fit on one screen. Use auto-scroll or Page Down');
  }

  // ---------- toolbar auto-hide
  function showBar() {
    bar.classList.remove('hidden');
    clearTimeout(hideTimer);
    if (playing) scheduleHide();
  }
  function scheduleHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => playing && !bar.matches(':hover') && !bar.querySelector(':focus-visible') && bar.classList.add('hidden'), HIDE_BAR_AFTER);
  }

  // ---------- fullscreen and wake lock
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        enteredFullscreen = true;
      }
    } catch {
      toast('Full screen is not available here', { error: true });
    }
  }
  async function lockScreen() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
    } catch {
      /* not allowed (e.g. battery saver); the screen may dim */
    }
  }
  const onVisible = () => document.visibilityState === 'visible' && lockScreen();
  document.addEventListener('visibilitychange', onVisible);
  lockScreen();

  // ---------- input
  const exit = () => (location.hash = exitHash);
  view.onclick = (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) {
      // Tapping the chart pauses or resumes the scroll.
      if (e.target.closest('#stage-scroll') && !e.target.closest('a, button, input, select')) {
        if (bar.classList.contains('hidden')) return showBar();
        setPlaying(!playing);
      }
      return;
    }
    // Hand focus back to the chart so pedals (Space / Page Down) never re-press a toolbar button.
    if (e.detail > 0) scroller.focus({ preventScroll: true });
    switch (b.dataset.s) {
      case 'exit': return exit();
      case 'prev': return goTo(i - 1);
      case 'next': return goTo(i + 1);
      case 'play': return setPlaying(!playing);
      case 'slower': return changeSpeed(-1);
      case 'faster': return changeSpeed(1);
      case 'smaller':
      case 'bigger':
        settings.stageFontSize = Math.max(12, Math.min(48, settings.stageFontSize + (b.dataset.s === 'bigger' ? 2 : -2)));
        saveSettings();
        return drawSong();
      case 'fit': return fit();
      case 'fullscreen': return toggleFullscreen();
    }
  };

  const onKey = (e) => {
    if (e.target.matches('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    let handled = true;
    if (k === 'PageDown' || k === 'ArrowDown' || (k === ' ' && !e.shiftKey)) page(1);
    else if (k === 'PageUp' || k === 'ArrowUp' || (k === ' ' && e.shiftKey)) page(-1);
    else if (k === 'ArrowRight') goTo(i + 1);
    else if (k === 'ArrowLeft') goTo(i - 1);
    else if (k === 'p' || k === 'P' || k === 'Enter') setPlaying(!playing);
    else if (k === '+' || k === '=') changeSpeed(1);
    else if (k === '-' || k === '_') changeSpeed(-1);
    else if (k === 'f' || k === 'F') toggleFullscreen();
    else if (k === 'Escape' && !document.fullscreenElement) exit();
    else handled = false;
    if (handled) e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  // Swipe left/right to change song.
  let touch = null;
  const onTouchStart = (e) => (touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null);
  const onTouchEnd = (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    if (Math.abs(dx) > 80 && Math.abs(dy) < 60 && Date.now() - touch.t < 600) goTo(i + (dx < 0 ? 1 : -1));
    touch = null;
  };
  scroller.addEventListener('touchstart', onTouchStart, { passive: true });
  scroller.addEventListener('touchend', onTouchEnd, { passive: true });
  const onMove = () => showBar();
  document.addEventListener('pointermove', onMove);

  drawSong();
  drawPlay();
  drawProgress();
  scroller.focus({ preventScroll: true });
  last = performance.now();
  raf = requestAnimationFrame(tick);

  return async () => {
    cancelAnimationFrame(raf);
    barSize.disconnect();
    clearTimeout(hideTimer);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('pointermove', onMove);
    document.body.classList.remove('stage-on');
    view.onclick = null;
    wakeLock?.release().catch(() => {});
    if (enteredFullscreen && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  };
}
