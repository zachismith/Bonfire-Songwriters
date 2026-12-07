// PDF export using jsPDF (vendor/jspdf, loaded only when needed).

import { pdfSafe } from './export-model.js';

let loading;
function loadJsPDF() {
  if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/jspdf/jspdf.umd.min.js', import.meta.url).href;
    s.onload = () => resolve(window.jspdf.jsPDF);
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load the PDF engine. Check your connection and try again.'));
    };
    document.head.append(s);
  });
  return loading;
}

const COLORS = {
  text: [43, 29, 20],
  muted: [110, 92, 78],
  chord: [194, 65, 12],
  section: [194, 65, 12],
  sectionBg: [253, 235, 222],
  rule: [234, 223, 207],
};
const SIZES = { small: 10, medium: 12, large: 14 };
const MARGIN = 50;

/**
 * songs: models from buildSongModel.
 * options: { columns: 1|2, size, paper: 'letter'|'a4', cover: { title, subtitle } | null }
 * Returns a Blob (application/pdf).
 */
export async function songsToPDF(songs, { columns = 1, size = 'medium', paper = 'letter', cover = null } = {}) {
  const JsPDF = await loadJsPDF();
  const doc = new JsPDF({ unit: 'pt', format: paper === 'a4' ? 'a4' : 'letter' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const fs = SIZES[size] || SIZES.medium;
  const chordFs = fs * 0.92;
  const chordH = fs * 1.15;
  const lyricH = fs * 1.35;
  const gutter = 28;
  const contentW = pageW - MARGIN * 2;
  const colW = columns === 2 ? (contentW - gutter) / 2 : contentW;
  const bottom = pageH - MARGIN - 14; // room for the footer

  const setFont = (style, sizePt, color = COLORS.text) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(sizePt);
    doc.setTextColor(...color);
  };
  const width = (text, style, sizePt) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(sizePt);
    return doc.getTextWidth(text);
  };

  // ---------------- layout helpers

  /** Break a lyric line into rows that fit `maxW`. Each row: { items: [{ x, chord, text }], hasChords }. */
  function layoutLine(segments) {
    const tokens = [];
    for (const sg of segments) {
      const words = pdfSafe(sg.text).match(/\S+\s*|\s+/g) || [''];
      words.forEach((w, i) => tokens.push({ chord: i === 0 && sg.chord ? pdfSafe(sg.chord) : null, text: w }));
    }
    const rows = [];
    let row = { items: [], hasChords: false };
    let x = 0;
    for (const t of tokens) {
      const tw = width(t.text, 'normal', fs);
      // Chord-only tokens (turnarounds) get more breathing room, like the on-screen chart.
      const cw = t.chord ? width(t.chord, 'bold', chordFs) + fs * (t.text.trim() ? 0.45 : 1.1) : 0;
      const advance = Math.max(tw, cw);
      if (x > 0 && x + Math.min(advance, tw || advance) > colW) {
        rows.push(row);
        row = { items: [], hasChords: false };
        x = 0;
        if (!t.chord && !t.text.trim()) continue; // drop leading space on a wrapped row
      }
      row.items.push({ x, chord: t.chord, text: t.text });
      if (t.chord) row.hasChords = true;
      x += advance;
    }
    rows.push(row);
    return rows;
  }

  const rowHeight = (r) => (r.hasChords ? chordH : 0) + (r.items.some((i) => i.text.trim()) ? lyricH : 0);

  function sectionBlocks(section) {
    const blocks = [];
    for (const l of section.lines) {
      if (l.type === 'comment') {
        const lines = doc.splitTextToSize(pdfSafe(l.text), colW);
        blocks.push({ type: 'comment', lines, h: lines.length * lyricH });
      } else {
        for (const r of layoutLine(l.segments)) blocks.push({ type: 'row', row: r, h: rowHeight(r) || lyricH * 0.6 });
      }
    }
    return blocks;
  }

  // ---------------- drawing

  let col = 0;
  let y = MARGIN;
  let colX = MARGIN;
  let songTitle = '';
  const songStarts = []; // first page number of each song (before any cover pages)

  const newPage = () => {
    doc.addPage();
    col = 0;
    colX = MARGIN;
    setFont('bold', 9, COLORS.muted);
    doc.text(`${pdfSafe(songTitle)} (continued)`, MARGIN, MARGIN);
    y = MARGIN + 22;
    topOfColumns = y;
  };
  let topOfColumns = MARGIN;
  const nextColumn = () => {
    if (columns === 2 && col === 0) {
      col = 1;
      colX = MARGIN + colW + gutter;
      y = topOfColumns;
    } else newPage();
  };
  const ensure = (h) => {
    if (y + h > bottom) nextColumn();
  };

  function drawDiagram(x, top, name, frets) {
    const gap = 6.5;
    const fretH = 7.5;
    const gridTop = top + 20;
    const fretted = frets.filter((f) => f != null && f > 0);
    const maxF = fretted.length ? Math.max(...fretted) : 0;
    const minF = fretted.length ? Math.min(...fretted) : 0;
    const base = maxF <= 5 ? 1 : minF;
    setFont('bold', 9, COLORS.chord);
    doc.text(pdfSafe(name), x + gap * 2.5, top + 8, { align: 'center' });
    doc.setDrawColor(...COLORS.muted);
    doc.setLineWidth(0.5);
    for (let f = 0; f <= 5; f++) doc.line(x, gridTop + f * fretH, x + gap * 5, gridTop + f * fretH);
    for (let s = 0; s < 6; s++) doc.line(x + s * gap, gridTop, x + s * gap, gridTop + 5 * fretH);
    doc.setFillColor(...COLORS.text);
    doc.setDrawColor(...COLORS.text);
    if (base === 1) doc.rect(x - 0.5, gridTop - 2, gap * 5 + 1, 2, 'F');
    else {
      setFont('normal', 6.5, COLORS.muted);
      doc.text(String(base), x - 3, gridTop + fretH * 0.5 + 2, { align: 'right' });
    }
    frets.forEach((f, s) => {
      const sx = x + s * gap;
      if (f == null) {
        setFont('normal', 6.5, COLORS.muted);
        doc.text('x', sx, gridTop - 4, { align: 'center' });
      } else if (f === 0) {
        doc.setLineWidth(0.6);
        doc.circle(sx, gridTop - 5.5, 1.8, 'S');
      } else {
        doc.circle(sx, gridTop + (f - base + 0.5) * fretH, 2.6, 'F');
      }
    });
    return 5 * fretH + 24;
  }

  function drawSong(song, first) {
    songTitle = song.title;
    if (!first) doc.addPage();
    songStarts.push(doc.getNumberOfPages());
    col = 0;
    colX = MARGIN;
    y = MARGIN + 8;

    // Header
    setFont('bold', 24, COLORS.text);
    for (const line of doc.splitTextToSize(pdfSafe(song.title), contentW)) {
      doc.text(line, MARGIN, y + 16);
      y += 28;
    }
    if (song.artist) {
      setFont('normal', 12, COLORS.muted);
      doc.text(pdfSafe(song.artist), MARGIN, y + 6);
      y += 18;
    }
    setFont('normal', 10, COLORS.muted);
    doc.text(pdfSafe(song.meta.join('   |   ')), MARGIN, y + 6);
    y += 16;
    doc.setDrawColor(...COLORS.rule);
    doc.setLineWidth(0.8);
    doc.line(MARGIN, y, pageW - MARGIN, y);
    y += 16;

    // Chord diagrams
    if (song.diagrams.length) {
      if (song.capo) {
        setFont('italic', 8.5, COLORS.muted);
        doc.text(`Capo ${song.capo} - diagrams show the shapes you play`, MARGIN, y + 4);
        y += 12;
      }
      const cell = 52;
      const perRow = Math.max(1, Math.floor(contentW / cell));
      let h = 0;
      song.diagrams.forEach((d, i) => {
        if (i && i % perRow === 0) {
          y += h + 4;
          h = 0;
        }
        h = Math.max(h, drawDiagram(MARGIN + (i % perRow) * cell + 8, y, d.name, d.frets));
      });
      y += h + 8;
      doc.setDrawColor(...COLORS.rule);
      doc.line(MARGIN, y, pageW - MARGIN, y);
      y += 16;
    }
    topOfColumns = y;

    // Sections
    for (const section of song.sections) {
      const blocks = sectionBlocks(section);
      const headH = section.name ? fs * 1.6 : 0;
      const total = headH + blocks.reduce((n, b) => n + b.h, 0) + fs * 0.9;
      // Keep a section together when it fits in a fresh column.
      if (y + total > bottom && total <= bottom - topOfColumns) nextColumn();
      if (section.name) {
        ensure(headH + (blocks[0]?.h || 0));
        const label = pdfSafe(section.name.toUpperCase());
        setFont('bold', fs * 0.72, COLORS.section);
        const lw = doc.getTextWidth(label) + label.length * 0.8;
        doc.setFillColor(...COLORS.sectionBg);
        doc.roundedRect(colX - 3, y, lw + 8, fs * 1.05, 3, 3, 'F');
        doc.text(label, colX + 1, y + fs * 0.76, { charSpace: 0.8 });
        y += headH;
      }
      for (const b of blocks) {
        ensure(b.h);
        if (b.type === 'comment') {
          setFont('italic', fs * 0.92, COLORS.muted);
          b.lines.forEach((line) => {
            y += lyricH;
            doc.text(line, colX, y - fs * 0.32);
          });
          continue;
        }
        const r = b.row;
        let base = y;
        if (r.hasChords) {
          setFont('bold', chordFs, COLORS.chord);
          for (const it of r.items) if (it.chord) doc.text(it.chord, colX + it.x, base + chordFs);
          base += chordH;
        }
        if (r.items.some((i) => i.text.trim())) {
          setFont('normal', fs, COLORS.text);
          for (const it of r.items) if (it.text.trim()) doc.text(it.text, colX + it.x, base + fs);
        }
        y += b.h;
      }
      y += fs * 0.9;
    }

    if (song.copyright) {
      setFont('normal', 8.5, COLORS.muted);
      const lines = doc.splitTextToSize(pdfSafe(song.copyright), contentW);
      const h = lines.length * 10;
      // Copyright goes at the bottom of the song's last page, on a new page if that one is full.
      if (y + h + 8 > bottom) newPage();
      doc.text(lines, MARGIN, bottom - h + 10);
    }
  }

  // ---------------- build

  songs.forEach((song, i) => drawSong(song, i === 0));

  // Songbook cover + contents, inserted at the front once each song's first page is known.
  if (cover) {
    const firstPageRows = Math.floor((bottom - (MARGIN + 152)) / 20);
    const laterRows = Math.floor((bottom - (MARGIN + 20)) / 20);
    const coverPages = 1 + Math.max(0, Math.ceil((songs.length - firstPageRows) / laterRows));
    for (let i = 0; i < coverPages; i++) doc.insertPage(1);
    let page = 1;
    doc.setPage(page);
    setFont('bold', 30, COLORS.text);
    doc.text(doc.splitTextToSize(pdfSafe(cover.title), contentW)[0], MARGIN, MARGIN + 60);
    if (cover.subtitle) {
      setFont('normal', 12, COLORS.muted);
      doc.text(pdfSafe(cover.subtitle), MARGIN, MARGIN + 84);
    }
    let cy = MARGIN + 130;
    setFont('bold', 11, COLORS.section);
    doc.text('CONTENTS', MARGIN, cy, { charSpace: 1 });
    cy += 22;
    songs.forEach((s, i) => {
      if (cy > bottom) {
        doc.setPage(++page);
        cy = MARGIN + 20;
      }
      setFont('normal', 12, COLORS.text);
      doc.text(`${i + 1}.  ${doc.splitTextToSize(pdfSafe(s.title), contentW - 110)[0]}`, MARGIN, cy);
      setFont('normal', 10, COLORS.muted);
      doc.text(`${pdfSafe(s.key)}    page ${songStarts[i] + coverPages}`, pageW - MARGIN, cy, { align: 'right' });
      cy += 20;
    });
  }

  // Footers: page numbers
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    setFont('normal', 8, COLORS.muted);
    doc.text(`${p} / ${total}`, pageW - MARGIN, pageH - MARGIN + 10, { align: 'right' });
  }
  return doc.output('blob');
}
