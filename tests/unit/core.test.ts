import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeStore, fixtures, tmpDir, WASM } from './helpers';
import { Db } from '../../src/main/db';
import { createApi } from '../../src/main/api-impl';
import { JobQueue } from '../../src/main/jobs';
import { analyzeLoudness, computePeaks, convert, probe, processAudio, parseLoudness } from '../../src/main/ffmpeg';
import { mapHeader, parseStatus } from '../../src/main/sheet';
import { createBackup, listBackups, restoreBackup } from '../../src/main/backup';
import { DEFAULT_CATEGORIES, formatTime, parseTime } from '../../src/shared/defaults';
import type { ConvertJob } from '../../src/shared/types';

let fx: ReturnType<typeof fixtures>;
beforeAll(() => {
  fx = fixtures();
});

async function makeApi() {
  const { store, db, dir } = await makeStore();
  let jobs: ConvertJob[] = [];
  const q = new JobQueue(store, (j) => (jobs = j), () => {});
  const api = createApi({
    store, jobs: q, appInfo: () => ({ version: 't', platform: 'linux', arch: 'x64', dataDir: dir, mediaDir: store.dirs.mediaDir, lastSessionCrashed: false, recovery: null }),
    dialogs: { pickFiles: async () => [], pickFolder: async () => null, pickSaveFile: async () => null },
    showInFolder: () => {}, setPreventSleep: () => false, confirmQuit: () => {}, relaunch: () => {}, emitChanged: () => {},
  });
  const waitJobs = async () => {
    for (let i = 0; i < 300; i++) {
      if (q.jobs.length && q.jobs.every((j) => !['queued', 'running'].includes(j.status))) return q.jobs;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('jobs timeout');
  };
  return { api, store, db, dir, q, waitJobs, getJobs: () => jobs };
}

describe('shared helpers', () => {
  it('formats and parses times', () => {
    expect(formatTime(75)).toBe('01:15');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(5.35, true)).toBe('00:05.3');
    expect(parseTime('1:15')).toBe(75);
    expect(parseTime('1:02:05')).toBe(3725);
    expect(parseTime('12.5')).toBe(12.5);
    expect(parseTime('abc')).toBeNull();
  });
  it('maps Vietnamese spreadsheet headers', () => {
    expect(mapHeader('Tên tiết mục')).toBe('title');
    expect(mapHeader('Người biểu diễn / Bộ phận')).toBe('performer');
    expect(mapHeader('Âm lượng (%)')).toBe('volume');
    expect(mapHeader('Tên file gốc')).toBe('file');
    expect(parseStatus('Đã chạy')).toBe('played');
    expect(parseStatus('Tạm hoãn')).toBe('postponed');
    expect(parseStatus('Hủy')).toBe('cancelled');
  });
  it('parses ffmpeg loudness output', () => {
    const r = parseLoudness('[Parsed_astats_0] Overall\nPeak level dB: -0.000000\nPeak count: 120\n{\n"input_i" : "-9.50",\n"input_tp" : "0.20",\n"input_lra" : "1.00"\n}');
    expect(r.integratedLufs).toBe(-9.5);
    expect(r.clipping).toBe(true);
  });
});

describe('database', () => {
  it('seeds categories and soundboard on first run and persists atomically', async () => {
    const { store, db, dir } = await makeStore();
    expect(store.listCategories().length).toBe(DEFAULT_CATEGORIES.length);
    const pages = store.listPages(null);
    expect(pages.length).toBe(1);
    const pads = store.listPads(pages[0].id);
    expect(pads.length).toBe(16);
    expect(pads.filter((p) => p.file_path).length).toBeGreaterThanOrEqual(10);
    store.createProject({ name: 'AMKOR ANNIVERSARY' });
    db.close();
    const db2 = await Db.open(path.join(dir, 'kimchi.sqlite'), WASM);
    expect(db2.all('SELECT name FROM projects')).toEqual([{ name: 'AMKOR ANNIVERSARY' }]);
    expect(db2.all('SELECT COUNT(*) n FROM categories')[0]).toEqual({ n: DEFAULT_CATEGORIES.length });
  });
  it('recovers from a corrupted main file using the .prev copy', async () => {
    const { store, db, dir } = await makeStore();
    store.createProject({ name: 'SAMSUNG FAMILY DAY' });
    db.flushSync();
    store.createProject({ name: 'CANON NIGHT' });
    db.close();
    fs.writeFileSync(path.join(dir, 'kimchi.sqlite'), 'garbage');
    const db2 = await Db.open(path.join(dir, 'kimchi.sqlite'), WASM);
    const names = db2.all<{ name: string }>('SELECT name FROM projects').map((r) => r.name);
    expect(names).toContain('SAMSUNG FAMILY DAY');
  });
});

describe('cue list management', () => {
  it('adds files (copied into app storage), numbers, reorders, inserts, duplicates, renames', async () => {
    const { api, store } = await makeApi();
    const p = await api.createProject({ name: 'FUKANG YEAR END PARTY 2026', client: 'Fukang' });
    const r = await api.addCuesFromFiles(p.id, [fx.mp3, fx.wav], null);
    expect(r.errors).toEqual([]);
    expect(r.items.length).toBe(2);
    const [a, b] = r.items;
    expect(a.file_path.startsWith(store.dirs.mediaDir)).toBe(true); // copy, not the original
    expect(fs.existsSync(fx.mp3)).toBe(true);
    expect(a.duration).toBeGreaterThan(5.5);
    expect(a.title).toBe('Nhạc đón khách');
    // insert in the middle
    const mid = await api.addEmptyCue(p.id, a.id);
    let cues = await api.listCues(p.id);
    expect(cues.map((c) => c.id)).toEqual([a.id, mid.id, b.id]);
    // reorder
    await api.reorderCues(p.id, [b.id, a.id, mid.id]);
    cues = await api.listCues(p.id);
    expect(cues.map((c) => c.id)).toEqual([b.id, a.id, mid.id]);
    expect(cues.map((c) => c.sort)).toEqual([0, 1, 2]);
    // duplicate goes right after the source
    const dup = await api.duplicateCue(b.id);
    cues = await api.listCues(p.id);
    expect(cues[1].id).toBe(dup.id);
    // display rename keeps file; physical rename moves the copy only
    await api.updateCue(a.id, { title: 'Nhạc đón VIP' });
    const renamed = await api.renameCueFile(a.id, 'VIP welcome final');
    expect(path.basename(renamed.file_path)).toBe('VIP welcome final.mp3');
    expect(fs.existsSync(renamed.file_path)).toBe(true);
    expect(renamed.title).toBe('Nhạc đón VIP');
    // delete renumbers
    await api.deleteCues([dup.id]);
    cues = await api.listCues(p.id);
    expect(cues.map((c) => c.sort)).toEqual([0, 1, 2]);
  });

  it('replaces a file but keeps cue information', async () => {
    const { api } = await makeApi();
    const p = await api.createProject({ name: 'X' });
    const [c] = (await api.addCuesFromFiles(p.id, [fx.mp3], null)).items;
    await api.updateCue(c.id, { performer: 'Phòng Nhân sự', tech_note: 'Mic 2', volume: 0.8, end_at: 5.5 });
    const r = await api.replaceCueFile(c.id, fx.wav);
    expect(r.performer).toBe('Phòng Nhân sự');
    expect(r.tech_note).toBe('Mic 2');
    expect(r.volume).toBe(0.8);
    expect(r.end_at).toBeNull(); // out-point beyond new 4 s file is cleared
    expect(r.original_name).toBe('Trao giải.wav');
  });

  it('auto-converts video to MP3 320k/48k, flags silent video and broken files', async () => {
    const { api, waitJobs, store } = await makeApi();
    const p = await api.createProject({ name: 'AMPHENOL GRAND OPENING' });
    const r = await api.addCuesFromFiles(p.id, [fx.video, fx.silentVideo, fx.broken, fx.aiff], null);
    expect(r.items.length).toBe(2); // video + aiff (queued for conversion)
    expect(r.errors.map((e) => e.file).sort()).toEqual(['Hỏng.mp3', 'Video không tiếng.mp4'].sort());
    expect(r.items.every((c) => c.needs_conversion === 1)).toBe(true);
    const jobs = await waitJobs();
    expect(jobs.map((j) => j.status)).toEqual(['done', 'done']);
    const cues = await api.listCues(p.id);
    for (const c of cues) {
      expect(c.needs_conversion).toBe(0);
      expect(c.file_path.endsWith('.mp3')).toBe(true);
      expect(c.file_path.startsWith(store.dirs.mediaDir)).toBe(true);
      expect(fs.existsSync(c.source_path)).toBe(true); // original kept
      const info = await probe(c.file_path);
      expect(info.sampleRate).toBe(48000);
      expect(info.hasVideo).toBe(false);
    }
  });

  it('exports and re-imports the cue sheet (xlsx and csv)', async () => {
    const { api } = await makeApi();
    const p = await api.createProject({ name: 'Sheet' });
    const r = await api.addCuesFromFiles(p.id, [fx.mp3, fx.wav], null);
    await api.updateCue(r.items[0].id, { performer: 'Ban giám đốc', status: 'played', volume: 0.75, director_note: 'Khi MC mời' });
    for (const ext of ['xlsx', 'csv']) {
      const out = path.join(path.dirname(fx.mp3), `sheet.${ext}`);
      await api.exportCueSheet(p.id, out);
      const p2 = await api.createProject({ name: 'Import ' + ext });
      const imp = await api.importCueSheet(p2.id, out);
      expect(imp.items.length).toBe(2);
      const c = imp.items[0];
      expect(c.title).toBe('Nhạc đón khách');
      expect(c.performer).toBe('Ban giám đốc');
      expect(c.status).toBe('played');
      expect(c.volume).toBeCloseTo(0.75);
      expect(c.director_note).toBe('Khi MC mời');
      // the original file name in the sheet is found next to the spreadsheet
      expect(c.file_path).not.toBe('');
    }
  });

  it('duplicates a project with fresh statuses', async () => {
    const { api } = await makeApi();
    const p = await api.createProject({ name: 'SAMSUNG FAMILY DAY' });
    const r = await api.addCuesFromFiles(p.id, [fx.mp3], null);
    await api.updateCue(r.items[0].id, { status: 'played' });
    const d = await api.duplicateProject(p.id, 'SAMSUNG FAMILY DAY 2027');
    const cues = await api.listCues(d.id);
    expect(cues.length).toBe(1);
    expect(cues[0].status).toBe('ready');
  });
});

describe('package, backup and pre-show', () => {
  it('packs a project with its audio and imports it on another machine', async () => {
    const A = await makeApi();
    const p = await A.api.createProject({ name: 'CANON NIGHT', venue: 'GEM Center' });
    await A.api.addCuesFromFiles(p.id, [fx.mp3, fx.wav], null);
    const page = await A.api.createPage('SFX Canon', p.id);
    const pads = await A.api.listPads(page.id);
    await A.api.assignPadFile(pads[0].id, fx.wav);
    const pack = path.join(tmpDir(), 'canon.keapack');
    const res = await A.api.exportPackage(p.id, pack);
    expect(res.files).toBe(3);
    const B = await makeApi(); // a different "computer"
    const np = await B.api.importPackage(pack);
    expect(np.name).toBe('CANON NIGHT');
    const cues = await B.api.listCues(np.id);
    expect(cues.length).toBe(2);
    for (const c of cues) {
      expect(c.file_path.startsWith(B.store.dirs.mediaDir)).toBe(true);
      expect(fs.existsSync(c.file_path)).toBe(true);
    }
    const bpages = (await B.api.listPages(np.id)).filter((x) => x.project_id === np.id);
    expect(bpages.length).toBe(1);
    const bp = await B.api.listPads(bpages[0].id);
    expect(fs.existsSync(bp[0].file_path)).toBe(true);
  });

  it('backs up and restores the database', async () => {
    const { store, db, dir } = await makeStore();
    store.createProject({ name: 'Before' });
    const b = createBackup(db, store.dirs.backupDir, 'manual');
    expect(listBackups(store.dirs.backupDir).length).toBe(1);
    store.createProject({ name: 'After' });
    db.flushSync();
    restoreBackup(db, store.dirs.backupDir, b.file);
    const db2 = await Db.open(path.join(dir, 'kimchi.sqlite'), WASM);
    expect(db2.all<{ name: string }>('SELECT name FROM projects').map((r) => r.name)).toEqual(['Before']);
    expect(listBackups(store.dirs.backupDir).length).toBe(2); // + "before-restore" safety copy
  });

  it('pre-show check reports missing, broken, unconverted, clipping and empty cues', async () => {
    const { api, store } = await makeApi();
    store.saveSettings({ autoConvertVideo: false });
    const p = await api.createProject({ name: 'Check' });
    const r = await api.addCuesFromFiles(p.id, [fx.mp3, fx.clip, fx.video, fx.wav], null);
    await api.addEmptyCue(p.id, null);
    fs.rmSync(r.items[3].file_path); // simulate a file deleted from disk
    const items = await api.preshowFiles(p.id);
    const keys = (lvl: string) => items.filter((i) => i.level === lvl).map((i) => i.key);
    expect(keys('error')).toContain('missing');
    expect(keys('error')).toContain('video');
    expect(keys('warn')).toContain('nofile');
    expect(keys('warn')).toContain('clip');
    expect(keys('warn')).toContain('backup');
  });
});

describe('FFmpeg processing', () => {
  it('converts to WAV 24-bit 48 kHz with progress', async () => {
    const out = path.join(tmpDir(), 'out.wav');
    let last = 0;
    await convert(fx.video, out, 'wav24', (p) => (last = p));
    expect(last).toBe(1);
    const info = await probe(out);
    expect(info.codec).toBe('pcm_s24le');
    expect(info.sampleRate).toBe(48000);
  });
  it('computes waveform peaks', async () => {
    const p = await computePeaks(fx.mp3, 50);
    expect(p.data.length).toBeGreaterThan(250);
    expect(Math.max(...p.data)).toBeGreaterThan(0.05); // lavfi sine is -18 dBFS
  });
  it('detects clipping and measures loudness', async () => {
    const clip = await analyzeLoudness(fx.clip);
    expect(clip.clipping).toBe(true);
    const ok = await analyzeLoudness(fx.mp3);
    expect(ok.clipping).toBe(false);
    expect(ok.integratedLufs).not.toBeNull();
  });
  it('trims silence, fades and normalizes into a new file; original untouched', async () => {
    const before = fs.readFileSync(fx.padded);
    const out = path.join(tmpDir(), 'proc.wav');
    await processAudio(fx.padded, out, {
      trimStart: 0, trimEnd: 0, removeLeadingSilence: true, removeTrailingSilence: true, silenceThresholdDb: -50,
      fadeIn: 0.2, fadeOut: 0.5, normalize: true, targetLufs: -16,
    });
    const info = await probe(out);
    expect(info.duration).toBeGreaterThan(2.7);
    expect(info.duration).toBeLessThan(3.4); // 2 s lead + 2 s tail removed from 7 s
    const l = await analyzeLoudness(out);
    expect(Math.abs((l.integratedLufs ?? 0) + 16)).toBeLessThan(1.5);
    expect(fs.readFileSync(fx.padded).equals(before)).toBe(true);
  });
  it('applies processing as a new version and can undo it', async () => {
    const { api } = await makeApi();
    const p = await api.createProject({ name: 'Proc' });
    const [c] = (await api.addCuesFromFiles(p.id, [fx.padded], null)).items;
    const tmp = await api.processPreview(c.file_path, {
      trimStart: 0, trimEnd: 0, removeLeadingSilence: true, removeTrailingSilence: false, silenceThresholdDb: -50,
      fadeIn: 0, fadeOut: 0, normalize: false, targetLufs: -16,
    });
    const np = await api.processApply('cue', c.id, tmp, 'bỏ lặng đầu');
    const after = (await api.listCues(p.id))[0];
    expect(after.file_path).toBe(np);
    expect(after.duration).toBeLessThan(c.duration - 1.5);
    expect(fs.existsSync(c.file_path)).toBe(true);
    const restored = await api.undoVersion('cue', c.id);
    expect(restored).toBe(c.file_path);
    expect((await api.listCues(p.id))[0].file_path).toBe(c.file_path);
    expect(fs.existsSync(np)).toBe(false); // unreferenced edit removed
  });
});
