// Builds resources/library/library.json (the built-in library manifest shipped in the installer)
// from library.source.json: adds each file's SHA-256, size and duration, and checks every category key,
// template reference and file. Audio files are never modified.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const libDir = path.join(root, 'resources', 'library');
const src = JSON.parse(fs.readFileSync(path.join(libDir, 'library.source.json'), 'utf8'));
const defaults = fs.readFileSync(path.join(root, 'src', 'shared', 'defaults.ts'), 'utf8');
const keys = new Set([...defaults.matchAll(/\{ key: '([a-z0-9]+)', vi:/g)].map((m) => m[1]));
const uids = new Set();
for (const t of src.tracks) {
  if (uids.has(t.uid)) throw new Error('duplicate uid ' + t.uid);
  uids.add(t.uid);
  const f = path.join(libDir, t.file);
  if (!fs.existsSync(f)) throw new Error('missing file ' + t.file);
  for (const k of t.categories) if (!keys.has(k)) throw new Error(`${t.uid}: unknown category key ${k}`);
  if (!['traditional', 'modern'].includes(t.group)) throw new Error(`${t.uid}: bad group`);
  t.sha256 = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  t.size = fs.statSync(f).size;
  t.duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim());
}
for (const tp of src.templates) for (const u of tp.items) if (!uids.has(u)) throw new Error(`${tp.key}: unknown track ${u}`);
if (process.argv.includes('--check')) {
  // CI: the shipped manifest must describe exactly these files (durations may differ slightly between FFmpeg versions)
  const shipped = JSON.parse(fs.readFileSync(path.join(libDir, 'library.json'), 'utf8'));
  const a = JSON.stringify(shipped.tracks.map(({ duration, ...r }) => r));
  const b = JSON.stringify(src.tracks.map(({ duration, ...r }) => r));
  if (a !== b || JSON.stringify(shipped.templates) !== JSON.stringify(src.templates)) {
    console.error('resources/library/library.json is out of date: run npm run lib:build');
    process.exit(1);
  }
  console.log('library.json OK:', src.tracks.length, 'tracks');
  process.exit(0);
}
const out = { ...src };
delete out.note;
fs.writeFileSync(path.join(libDir, 'library.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`library.json: ${src.tracks.length} tracks, ${src.templates.length} templates`);
