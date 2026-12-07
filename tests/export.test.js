import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSongModel, monoRows, pdfSafe } from '../js/export-model.js';
import { songsToDocx, crc32, zip } from '../js/export-docx.js';

const project = {
  title: 'Embers',
  artist: 'Zach & Friends',
  key: 'G',
  capo: 2,
  tempo: '72',
  timeSignature: '4/4',
  copyright: '© 2026 Bonfire Music. CCLI #1234',
  chart: '# Verse 1\n[G]Embers in the [D/F#]dark\nG  C\n\n# Chorus\n{c: softly}\n[C]Gather [G]round',
};

test('buildSongModel transposes, adds meta and capo diagrams', () => {
  const m = buildSongModel(project, { steps: 2, diagrams: true });
  assert.equal(m.key, 'A');
  assert.deepEqual(m.meta, ['Key of A', 'Capo 2 (play G shapes)', '72 BPM', '4/4']);
  assert.equal(m.sections[0].name, 'Verse 1');
  assert.deepEqual(m.sections[0].lines[0].segments, [{ chord: 'A', text: 'Embers in the ' }, { chord: 'E/G#', text: 'dark' }]);
  // Capo 2 in A: diagrams show G-family shapes.
  assert.deepEqual(m.diagrams.map((d) => d.name), ['G', 'D/F#', 'C']);
  assert.equal(m.sections[1].lines[0].type, 'comment');
});

test('buildSongModel lyrics-only drops chords and chord-only lines; Nashville converts chords', () => {
  const lyrics = buildSongModel(project, { content: 'lyrics', diagrams: true });
  assert.deepEqual(lyrics.sections[0].lines.map((l) => l.segments[0].text), ['Embers in the dark']);
  assert.equal(lyrics.diagrams.length, 0);
  const nash = buildSongModel(project, { content: 'nashville' });
  assert.deepEqual(nash.sections[0].lines[0].segments.map((s) => s.chord), ['1', '5/7']);
});

test('monoRows aligns chords over lyrics and wraps', () => {
  assert.deepEqual(monoRows([{ chord: 'G', text: 'Embers in the ' }, { chord: 'D/F#', text: 'dark' }]), [
    { chords: 'G             D/F#', lyrics: 'Embers in the dark' },
  ]);
  // Chord longer than a mid-word syllable is filled with a hyphen.
  assert.deepEqual(monoRows([{ chord: 'Cmaj7', text: 'Hal' }, { chord: 'G', text: 'lelujah' }]), [
    { chords: 'Cmaj7 G', lyrics: 'Hal---lelujah' },
  ]);
  assert.deepEqual(monoRows([{ chord: 'G', text: '' }, { chord: 'D/F#', text: '' }]), [{ chords: 'G   D/F#', lyrics: '' }]);
  const rows = monoRows([{ chord: 'G', text: 'one two three four five six seven' }], 15);
  assert.ok(rows.length > 1);
  assert.ok(rows.every((r) => r.lyrics.length <= 15), JSON.stringify(rows));
  assert.equal(rows[0].chords, 'G');
  assert.equal(rows[1].chords, '');
});

test('pdfSafe keeps Latin-1 and replaces typographic characters', () => {
  assert.equal(pdfSafe('Don’t — “stop”… café B♭'), 'Don\'t - "stop"... café Bb');
});

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('songsToDocx produces a valid .docx (zip + well-formed XML)', async () => {
  const m = buildSongModel(project, {});
  const blob = songsToDocx([m, { ...m, title: 'Second <Song> & more' }], { columns: 2, paper: 'a4', cover: { title: 'Winter EP', subtitle: '2 songs' } });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const dir = mkdtempSync(join(tmpdir(), 'docx-'));
  const file = join(dir, 'out.docx');
  writeFileSync(file, bytes);
  // Python's zipfile + XML parser validate the archive and every part.
  const script = `
import zipfile, sys, xml.dom.minidom
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
names = z.namelist()
for n in names: xml.dom.minidom.parseString(z.read(n))
doc = z.read('word/document.xml').decode()
print(','.join(names))
print('cols2' if 'w:num="2"' in doc else 'cols1')
print('escaped' if 'Second &lt;Song&gt; &amp; more' in doc else 'raw')
print('chords' if 'G             D/F#' in doc else 'nochords')
`;
  const out = execFileSync('python3', ['-I', '-c', script, file]).toString().trim().split('\n');
  assert.deepEqual(out[0].split(',').sort(), ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml'].sort());
  assert.deepEqual(out.slice(1), ['cols2', 'escaped', 'chords']);
});

test('zip handles UTF-8 names and binary data', () => {
  const z = zip([{ name: 'é.txt', data: new Uint8Array([0, 255, 1]) }]);
  assert.equal(new DataView(z.buffer).getUint32(0, true), 0x04034b50);
});
