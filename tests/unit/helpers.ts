import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Db } from '../../src/main/db';
import { Store } from '../../src/main/store';
import { configureFfmpeg } from '../../src/main/ffmpeg';

export const ROOT = path.resolve(__dirname, '..', '..');
export const WASM = path.join(ROOT, 'node_modules/sql.js/dist/sql-wasm.wasm');

export function tmpDir(prefix = 'kea-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export async function makeStore(dir = tmpDir()) {
  configureFfmpeg({});
  const db = await Db.open(path.join(dir, 'kimchi.sqlite'), WASM);
  const store = new Store(db, {
    dataDir: dir, mediaDir: path.join(dir, 'Media'), tmpDir: path.join(dir, 'tmp'), cacheDir: path.join(dir, 'cache'),
    backupDir: path.join(dir, 'Backups'), sfxDir: path.join(ROOT, 'resources/sfx'),
  });
  return { db, store, dir };
}

/** Generates test media with FFmpeg's built-in signal generators (no third-party audio). */
export function fixtures(dir = tmpDir('kea-fx-')) {
  const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
  const f = {
    mp3: path.join(dir, 'Nhạc đón khách.mp3'),
    wav: path.join(dir, 'Trao giải.wav'),
    video: path.join(dir, 'Video múa.mp4'),
    silentVideo: path.join(dir, 'Video không tiếng.mp4'),
    aiff: path.join(dir, 'Bài AIFF.aiff'),
    padded: path.join(dir, 'Có khoảng lặng.wav'),
    clip: path.join(dir, 'Clipping.wav'),
    broken: path.join(dir, 'Hỏng.mp3'),
  };
  ff(['-f', 'lavfi', '-i', 'sine=f=440:d=6', '-ac', '2', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k', f.mp3]);
  ff(['-f', 'lavfi', '-i', 'sine=f=660:d=4', '-ac', '2', '-c:a', 'pcm_s16le', f.wav]);
  ff(['-f', 'lavfi', '-i', 'testsrc=d=4:s=160x120:r=25', '-f', 'lavfi', '-i', 'sine=f=550:d=4', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f.video]);
  ff(['-f', 'lavfi', '-i', 'testsrc=d=2:s=160x120:r=25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f.silentVideo]);
  ff(['-f', 'lavfi', '-i', 'sine=f=770:d=3', '-ac', '2', f.aiff]);
  ff(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=2', '-f', 'lavfi', '-i', 'sine=f=500:d=3', '-filter_complex', '[0][1]concat=n=2:v=0:a=1,apad=pad_dur=2', '-c:a', 'pcm_s16le', f.padded]);
  ff(['-f', 'lavfi', '-i', 'sine=f=1000:d=3', '-af', 'volume=12', '-c:a', 'pcm_s16le', f.clip]);
  fs.writeFileSync(f.broken, Buffer.alloc(40000, 7));
  return f;
}
