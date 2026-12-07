// Word (.docx) export. A .docx is a ZIP of XML files; this builds one directly (no library needed).
// Chords sit above the lyrics in a monospaced font so they stay aligned and remain editable in Word.

import { monoRows } from './export-model.js';

// ---------------------------------------------------------------- tiny ZIP writer (stored, no compression)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: [{ name, data: string | Uint8Array }] → Uint8Array of a ZIP archive. */
export function zip(files, date = new Date()) {
  const enc = new TextEncoder();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);

    locals.push(local, data);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

// ---------------------------------------------------------------- document

const xmlEsc = (s) =>
  String(s ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const PAGE = {
  letter: { w: 12240, h: 15840 },
  a4: { w: 11906, h: 16838 },
};
const MARGIN = 1080; // 0.75 inch, in twentieths of a point
const SIZES = { small: 20, medium: 22, large: 26 }; // half-points

const run = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
const para = (style, runs, { keepNext = false, pageBreakBefore = false } = {}) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${keepNext ? '<w:keepNext/>' : ''}${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}</w:pPr>${runs}</w:p>`;

function songXML(song, { columns, size, paper, first, cover }) {
  const pageW = PAGE[paper].w - MARGIN * 2;
  // Courier is 0.6em wide; leave a little slack.
  const colTwips = columns === 2 ? (pageW - 720) / 2 : pageW;
  const maxCols = Math.max(24, Math.floor(colTwips / (size * 10 * 0.6)) - 1);
  const out = [];
  out.push(para('SongTitle', run(song.title), { keepNext: true, pageBreakBefore: !first || cover }));
  if (song.artist) out.push(para('SongArtist', run(song.artist), { keepNext: true }));
  out.push(para('SongMeta', run(song.meta.join('  ·  ')), { keepNext: true }));
  for (const s of song.sections) {
    if (s.name) out.push(para('SectionName', run(s.name.toUpperCase()), { keepNext: true }));
    s.lines.forEach((l, i) => {
      const last = i === s.lines.length - 1;
      if (l.type === 'comment') {
        out.push(para('ChartComment', run(l.text), { keepNext: !last }));
        return;
      }
      const hasChords = l.segments.some((sg) => sg.chord);
      if (!hasChords) {
        const text = l.segments.map((sg) => sg.text).join('');
        out.push(para('LyricLine', run(text), { keepNext: !last }));
        return;
      }
      monoRows(l.segments, maxCols).forEach((row, j, rows) => {
        const lastRow = last && j === rows.length - 1;
        if (row.chords.trim()) out.push(para('ChordLine', run(row.chords), { keepNext: true }));
        if (row.lyrics.trim()) out.push(para('LyricLine', run(row.lyrics), { keepNext: !lastRow }));
      });
    });
    out.push(para('SectionGap', ''));
  }
  if (song.copyright) out.push(para('Copyright', run(song.copyright)));
  return out.join('');
}

function stylesXML(size) {
  const style = (id, name, { font = 'Calibri', sz = size, bold = false, color = null, caps = false, before = 0, after = 0, italic = false } = {}) => `
    <w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}">
      <w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/>
      <w:pPr><w:spacing w:before="${before}" w:after="${after}" w:line="240" w:lineRule="auto"/></w:pPr>
      <w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/>${bold ? '<w:b/>' : ''}${italic ? '<w:i/>' : ''}${caps ? '<w:caps/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${sz}"/></w:rPr>
    </w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="${size}"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
  ${style('SongTitle', 'Song Title', { font: 'Georgia', sz: 44, bold: true, after: 40 })}
  ${style('SongArtist', 'Song Writers', { sz: 24, color: '6B5A4C' })}
  ${style('SongMeta', 'Song Details', { sz: 20, color: '6B5A4C', after: 240 })}
  ${style('SectionName', 'Section Name', { sz: 18, bold: true, color: 'C2410C', before: 120, after: 60 })}
  ${style('ChordLine', 'Chord Line', { font: 'Courier New', bold: true, color: 'C2410C' })}
  ${style('LyricLine', 'Lyric Line', { font: 'Courier New' })}
  ${style('ChartComment', 'Chart Comment', { italic: true, color: '6B5A4C' })}
  ${style('SectionGap', 'Section Gap', { sz: 12 })}
  ${style('Copyright', 'Copyright', { sz: 16, color: '6B5A4C', before: 240 })}
  ${style('CoverTitle', 'Songbook Title', { font: 'Georgia', sz: 56, bold: true, after: 120 })}
  ${style('CoverItem', 'Songbook Contents', { sz: 24, after: 60 })}
</w:styles>`;
}

/**
 * songs: models from buildSongModel. options: { columns: 1|2, size: 'small'|'medium'|'large', paper: 'letter'|'a4', cover: { title, subtitle } | null }
 * Returns a Blob (.docx).
 */
export function songsToDocx(songs, { columns = 1, size = 'medium', paper = 'letter', cover = null } = {}) {
  const sz = SIZES[size] || SIZES.medium;
  let body = '';
  if (cover) {
    body += para('CoverTitle', run(cover.title));
    if (cover.subtitle) body += para('SongMeta', run(cover.subtitle));
    songs.forEach((s, i) => (body += para('CoverItem', run(`${i + 1}.  ${s.title}${s.key ? `  (${s.key})` : ''}`))));
  }
  songs.forEach((song, i) => (body += songXML(song, { columns, size: sz, paper, first: i === 0, cover: !!cover })));
  const { w, h } = PAGE[paper] || PAGE.letter;
  const sect = `<w:sectPr><w:pgSz w:w="${w}" w:h="${h}"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="720" w:footer="720" w:gutter="0"/>${columns === 2 ? '<w:cols w:num="2" w:space="720"/>' : ''}</w:sectPr>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${sect}</w:body></w:document>`;

  const title = cover?.title || songs[0]?.title || 'Songs';
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const files = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`,
    },
    {
      name: 'docProps/core.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xmlEsc(title)}</dc:title>
  <dc:creator>${xmlEsc(songs[0]?.artist || 'Bonfire Songwriters')}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>
</cp:coreProperties>`,
    },
    {
      name: 'word/_rels/document.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    },
    { name: 'word/document.xml', data: document },
    { name: 'word/styles.xml', data: stylesXML(sz) },
  ];
  return new Blob([zip(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
