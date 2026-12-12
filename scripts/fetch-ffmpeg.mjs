// CI helper (Windows / Linux): downloads an LGPL build of FFmpeg from BtbN/FFmpeg-Builds,
// verifies it is LGPL (no --enable-gpl / --enable-nonfree) and has the LAME MP3 encoder,
// then places ffmpeg + ffprobe + licence files into resources/ffmpeg/<os>-<arch>/ for electron-builder.
// macOS uses scripts/build-ffmpeg-mac.sh instead (compiled from source, LGPL).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const plat = process.argv[2] ?? (process.platform === 'win32' ? 'win' : 'linux');
const arch = process.argv[3] ?? 'x64';
if (!['win', 'linux'].includes(plat) || arch !== 'x64') throw new Error('usage: fetch-ffmpeg.mjs win|linux x64');
const asset = plat === 'win' ? 'ffmpeg-master-latest-win64-lgpl.zip' : 'ffmpeg-master-latest-linux64-lgpl.tar.xz';
const url = `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/${asset}`;
const root = path.resolve(import.meta.dirname, '..');
const dest = path.join(root, 'resources', 'ffmpeg', `${plat}-${arch}`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-dl-'));
const archive = path.join(work, asset);

console.log('Downloading', url);
const res = await fetch(url);
if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
fs.writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
// On Windows use the system bsdtar (Git Bash's GNU tar treats 'C:' as a remote host).
const tarBin = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
execFileSync(tarBin, ['-xf', archive, '-C', work], { stdio: 'inherit' });
const dir = fs.readdirSync(work).map((d) => path.join(work, d)).find((d) => fs.statSync(d).isDirectory());
if (!dir) throw new Error('archive layout unexpected');
const exe = plat === 'win' ? '.exe' : '';
fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
for (const b of ['ffmpeg', 'ffprobe']) fs.copyFileSync(path.join(dir, 'bin', b + exe), path.join(dest, b + exe));
if (plat !== 'win') for (const b of ['ffmpeg', 'ffprobe']) fs.chmodSync(path.join(dest, b), 0o755);
for (const f of fs.readdirSync(dir)) if (/^LICENSE/i.test(f)) fs.copyFileSync(path.join(dir, f), path.join(dest, f));

const version = execFileSync(path.join(dest, 'ffmpeg' + exe), ['-hide_banner', '-version'], { encoding: 'utf8' });
const encoders = execFileSync(path.join(dest, 'ffmpeg' + exe), ['-hide_banner', '-encoders'], { encoding: 'utf8' });
const conf = /configuration:(.*)/.exec(version)?.[1] ?? '';
if (conf.includes('--enable-gpl') || conf.includes('--enable-nonfree')) throw new Error('Downloaded FFmpeg is not LGPL: ' + conf);
if (!/libmp3lame/.test(encoders)) throw new Error('Downloaded FFmpeg has no libmp3lame encoder');
fs.writeFileSync(path.join(dest, 'SOURCE.txt'), [
  'FFmpeg — licensed under the GNU LGPL v2.1 or later (https://ffmpeg.org/legal.html).',
  'This copy is an unmodified LGPL build from https://github.com/BtbN/FFmpeg-Builds',
  `Downloaded from: ${url}`,
  `Downloaded at: ${new Date().toISOString()}`,
  '', version.split('\n')[0], 'configuration:' + conf, '',
  'Corresponding source code: https://github.com/FFmpeg/FFmpeg (commit shown in the version string above)',
  'and the build scripts at https://github.com/BtbN/FFmpeg-Builds. KIMCHI MEDIA will also provide the source on request.',
  'FFmpeg runs as a separate program; you may replace these files with your own FFmpeg build.',
].join('\n'));
console.log('FFmpeg ready in', dest, '\n', version.split('\n')[0]);
