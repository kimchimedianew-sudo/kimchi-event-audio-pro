import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { makeStore, fixtures, tmpDir, WASM, ROOT } from './helpers';
import { Db } from '../../src/main/db';
import { Store } from '../../src/main/store';
import { createApi } from '../../src/main/api-impl';
import { JobQueue } from '../../src/main/jobs';
import { exportPackage, importPackage } from '../../src/main/pack';
import { CATEGORY_DEFS } from '../../src/shared/defaults';

const RES = path.join(ROOT, 'resources');
const manifest = JSON.parse(fs.readFileSync(path.join(RES, 'library', 'library.json'), 'utf8'));
let fx: ReturnType<typeof fixtures>;
beforeAll(() => {
  fx = fixtures();
});

function apiFor(store: Store, dir: string) {
  const q = new JobQueue(store, () => {}, () => {});
  return createApi({
    store, jobs: q, appInfo: () => ({ version: 't', platform: 'linux', arch: 'x64', dataDir: dir, mediaDir: store.dirs.mediaDir, lastSessionCrashed: false, recovery: null }),
    dialogs: { pickFiles: async () => [], pickFolder: async () => null, pickSaveFile: async () => null },
    showInFolder: () => {}, setPreventSleep: () => false, confirmQuit: () => {}, relaunch: () => {}, emitChanged: () => {},
  });
}
const sha = (p: string) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

describe('built-in library', () => {
  it('ships the 23 provided files unchanged, in the Classic and Modern groups, with stable ids', () => {
    expect(manifest.tracks.length).toBe(23);
    expect(manifest.tracks.filter((t: any) => t.group === 'traditional').length).toBe(11);
    expect(manifest.tracks.filter((t: any) => t.group === 'modern').length).toBe(12);
    for (const t of manifest.tracks) {
      const f = path.join(RES, 'library', t.file);
      expect(sha(f)).toBe(t.sha256);
      expect(t.uid).toMatch(/^kea\.(classic|modern)\.[a-z0-9-]+\.v\d+$/);
      if (t.group === 'traditional') {
        expect(t.title).toMatch(/ – Cổ điển \d\d$/);
        expect(t.file).toMatch(/^classic\//);
      } else {
        expect(t.group).toBe('modern');
        expect(t.title).toMatch(/ – Hiện đại \d\d$/);
        expect(t.file).toMatch(/^modern\//);
      }
    }
    // no audio is shipped twice
    expect(new Set(manifest.tracks.map((t: any) => t.sha256)).size).toBe(manifest.tracks.length);
  });

  it('installs into a new database with categories, templates and no copies of the audio', async () => {
    const { store } = await makeStore();
    const r = store.syncResources(RES);
    expect(r.added).toBe(23);
    const tracks = store.listTracks();
    expect(tracks.filter((t) => t.source === 'builtin').length).toBe(23);
    for (const t of tracks) {
      expect(t.file_path.startsWith(path.join(RES, 'library'))).toBe(true); // linked, not copied
      expect(t.file_missing).toBe(false);
      expect(t.original_name).toMatch(/\.mp3$/i);
      expect(t.category_ids.length).toBeGreaterThan(0);
    }
    const flowers = store.categoryByKey('flowers')!;
    const gifts = store.categoryByKey('gifts')!;
    const hoa = tracks.find((t) => t.uid === 'kea.classic.tang-hoa-qua.v1')!;
    expect(hoa.category_ids).toEqual(expect.arrayContaining([flowers.id, gifts.id]));
    expect(store.listCategories().map((c) => c.key)).toEqual(CATEGORY_DEFS.map((d) => d.key));
    expect(store.listTemplates().length).toBe(4);
    expect(fs.readdirSync(store.dirs.mediaDir).length).toBe(0);
    // second start: nothing duplicated
    expect(store.syncResources(RES).added).toBe(0);
    expect(store.listTracks().length).toBe(23);
    expect(store.listTemplates().length).toBe(4);
  });

  it('keeps user edits and removed tracks across restarts and updates', async () => {
    const { store } = await makeStore();
    store.syncResources(RES);
    const t = store.getTrackByUid('kea.classic.be-mac.v1')!;
    store.updateTrack(t.id, { title: 'Bế mạc (tên riêng)', style_group: 'modern', favorite: 1 });
    const q = store.getTrackByUid('kea.classic.quay-so-may-man.v1')!;
    store.deleteTracks([q.id], true);
    expect(fs.existsSync(q.file_path)).toBe(true); // bundled file never deleted
    store.syncResources(RES);
    const t2 = store.getTrackByUid('kea.classic.be-mac.v1')!;
    expect(t2.title).toBe('Bế mạc (tên riêng)');
    expect(t2.style_group).toBe('modern');
    expect(t2.favorite).toBe(1);
    expect(store.getTrackByUid('kea.classic.quay-so-may-man.v1')).toBeNull();
  });

  it('an update regroups/renames built-in tracks and follows moved files, but keeps what the user changed', async () => {
    // simulate a 1.3.0 install: the same tracks with their earlier titles, group, categories and file location
    const oldRes = tmpDir();
    fs.mkdirSync(path.join(oldRes, 'library'), { recursive: true });
    const old = JSON.parse(JSON.stringify(manifest));
    old.tracks = old.tracks.filter((t: any) => !t.uid.startsWith('kea.modern.') || t.uid.includes('livestream'));
    for (const t of old.tracks) {
      if (!t.formerly) continue;
      t.title = t.formerly.title[0];
      t.group = t.formerly.group[0];
      if (t.formerly.categories) t.categories = t.formerly.categories[0];
      t.file = t.file.replace(/^modern\//, 'classic/');
      delete t.formerly;
    }
    for (const t of old.tracks) {
      fs.mkdirSync(path.dirname(path.join(oldRes, 'library', t.file)), { recursive: true });
      const cur = manifest.tracks.find((x: any) => x.uid === t.uid);
      fs.copyFileSync(path.join(RES, 'library', cur.file), path.join(oldRes, 'library', t.file));
    }
    fs.writeFileSync(path.join(oldRes, 'library', 'library.json'), JSON.stringify(old));
    const { store, dir } = await makeStore();
    store.syncResources(oldRes);
    expect(store.listTracks().filter((t) => t.style_group === 'modern').length).toBe(1);
    const api = apiFor(store, dir);
    const m1 = store.getTrackByUid('kea.classic.moi-dai-bieu-len-san-khau-1.v1')!;
    const m2 = store.getTrackByUid('kea.classic.moi-dai-bieu-len-san-khau-2.v1')!;
    const key = store.getTrackByUid('kea.classic.key-moment-cuoi.v1')!;
    expect(m1.style_group).toBe('traditional');
    // the user renamed one track and put another in their own category; a project uses m1
    await api.updateTrack(m2.id, { title: 'Mời lên sân khấu (bản sếp thích)' });
    const mine = store.createCategory('Nhạc của tôi');
    await api.updateTrack(key.id, { category_ids: [mine.id] });
    const p = store.createProject({ name: 'Sự kiện' });
    const [cue] = await api.addCuesFromTracks(p.id, [m1.id], null);
    // install the new version (new resources folder)
    const r = store.syncResources(RES);
    expect(r.added).toBe(5);
    const n1 = store.getTrackByUid(m1.uid)!;
    expect(n1.style_group).toBe('modern');
    expect(n1.title).toBe('Nhạc mời đại biểu lên sân khấu – Hiện đại 01');
    expect(n1.file_path).toBe(path.join(RES, 'library', 'modern', 'moi-dai-bieu-len-san-khau-1.mp3'));
    expect(n1.category_ids.map((id) => store.listCategories().find((c) => c.id === id)!.key).sort()).toEqual(['gifts', 'honors', 'onstage']);
    expect(store.getCue(cue.id)!.file_path).toBe(n1.file_path);
    expect(fs.existsSync(store.getCue(cue.id)!.file_path)).toBe(true);
    const n2 = store.getTrackByUid(m2.uid)!;
    expect(n2.title).toBe('Mời lên sân khấu (bản sếp thích)'); // user's name kept
    expect(n2.style_group).toBe('modern');
    const k2 = store.getTrackByUid(key.uid)!;
    expect(k2.category_ids).toEqual([mine.id]); // user's category kept
    expect(k2.style_group).toBe('modern');
    expect(store.getTrackByUid('kea.classic.be-mac.v1')!.style_group).toBe('traditional');
    expect(store.listTracks().filter((t) => t.source === 'builtin').length).toBe(23);
    // restarting changes nothing more
    expect(store.syncResources(RES).added).toBe(0);
    expect(store.getTrackByUid(m2.uid)!.title).toBe('Mời lên sân khấu (bản sếp thích)');
  });

  it('re-links library, cues and sound-effect paths when the app moves', async () => {
    const { store } = await makeStore();
    const oldRes = tmpDir('kea-res-old-');
    fs.cpSync(RES + '/library', oldRes + '/library', { recursive: true });
    fs.cpSync(RES + '/sfx', oldRes + '/sfx', { recursive: true });
    store.syncResources(oldRes);
    const p = store.createProject({ name: 'Move test' });
    const tr = store.getTrackByUid('kea.classic.be-mac.v1')!;
    store.insertCue({ project_id: p.id, title: tr.title, file_path: tr.file_path, track_uid: tr.uid });
    store.db.run('UPDATE sb_pads SET file_path=? WHERE id=(SELECT MIN(id) FROM sb_pads)', [path.join(oldRes, 'sfx', 'drumroll.wav')]);
    const newRes = tmpDir('kea-res-new-');
    fs.renameSync(oldRes + '/library', newRes + '/library');
    fs.renameSync(oldRes + '/sfx', newRes + '/sfx');
    const r = store.syncResources(newRes);
    expect(r.relocated).toBe(true);
    const c = store.listCues(p.id)[0];
    expect(c.file_path).toBe(path.join(newRes, 'library', 'classic', 'be-mac.mp3'));
    expect(fs.existsSync(c.file_path)).toBe(true);
    const pad = store.db.get<{ file_path: string }>('SELECT file_path FROM sb_pads WHERE id=(SELECT MIN(id) FROM sb_pads)')!;
    expect(pad.file_path).toBe(path.join(newRes, 'sfx', 'drumroll.wav'));
  });
});

describe('library in projects', () => {
  it('adds library tracks to a project by stable id; per-project edits do not touch the library', async () => {
    const { store, dir } = await makeStore();
    store.syncResources(RES);
    const api = apiFor(store, dir);
    const a = store.createProject({ name: 'A' });
    const b = store.createProject({ name: 'B' });
    const tr = store.getTrackByUid('kea.classic.tang-hoa-qua.v1')!;
    const [c1] = await api.addCuesFromTracks(a.id, [tr.id], null);
    const [c2] = await api.addCuesFromTracks(a.id, [tr.id], null); // same track twice
    await api.addCuesFromTracks(b.id, [tr.id], null);
    expect(c1.track_uid).toBe(tr.uid);
    expect(c1.file_path).toBe(tr.file_path);
    await api.updateCue(c1.id, { title: 'Trao hoa đại biểu', volume: 0.6, fade_in: 2, fade_out: 3, start_at: 5, end_at: 60, tech_note: 'MC ra hiệu' });
    expect(store.getTrack(tr.id)!.title).toBe(tr.title);
    expect(store.getCue(c2.id)!.volume).toBe(1);
    expect(store.listCues(b.id)[0].title).toBe(tr.title);
    // insert after the first cue
    const q = store.getTrackByUid('kea.classic.quay-so-may-man.v1')!;
    await api.addCuesFromTracks(a.id, [q.id], c1.id);
    expect(store.listCues(a.id).map((c) => c.track_uid)).toEqual([tr.uid, q.uid, tr.uid]);
    // deleting the project keeps the library and its files
    await api.deleteProject(a.id);
    expect(store.listTracks().length).toBe(23);
    expect(fs.existsSync(tr.file_path)).toBe(true);
  });

  it('creates, edits and applies music templates (incl. from a project and with placeholders)', async () => {
    const { store, dir } = await makeStore();
    store.syncResources(RES);
    const api = apiFor(store, dir);
    const conf = store.listTemplates().find((x) => x.key === 'tpl.conference.classic')!;
    const p = store.createProject({ name: 'Hội nghị' });
    const added = await api.applyTemplate(p.id, conf.id, null);
    expect(added.length).toBe(conf.items.length);
    expect(added.every((c) => c.file_path && c.track_uid)).toBe(true);
    // user template with a placeholder
    const tp = await api.createTemplate('Bộ nhạc Family Day', [
      { track_uid: 'kea.classic.tien-vao-hoi-truong.v1' }, { track_uid: null, title: 'Tiết mục văn nghệ số 01' }, { track_uid: 'kea.classic.be-mac.v1' },
    ]);
    const p2 = store.createProject({ name: 'Family Day' });
    const cues = await api.applyTemplate(p2.id, tp.id, null);
    expect(cues.map((c) => c.title)).toEqual(['Nhạc tiến vào hội trường – Cổ điển 01', 'Tiết mục văn nghệ số 01', 'Nhạc bế mạc – Cổ điển 01']);
    expect(cues[1].file_path).toBe('');
    // reorder + rename + save from project
    await api.setTemplateItems(tp.id, [...tp.items].reverse());
    await api.renameTemplate(tp.id, 'Family Day 2027');
    expect((await api.listTemplates()).find((x) => x.id === tp.id)!.items[0].track_uid).toBe('kea.classic.be-mac.v1');
    const fromProj = await api.templateFromProject(p2.id, 'Từ dự án');
    expect(fromProj.items.map((i) => i.track_uid)).toEqual(['kea.classic.tien-vao-hoi-truong.v1', null, 'kea.classic.be-mac.v1']);
    // a template whose track was removed from the library still applies (placeholder with a note)
    store.deleteTracks([store.getTrackByUid('kea.classic.be-mac.v1')!.id], false);
    const p3 = store.createProject({ name: 'X' });
    const c3 = await api.applyTemplate(p3.id, tp.id, null);
    expect(c3[0].file_path).toBe('');
    expect(c3[0].tech_note).toMatch(/không còn trong thư viện/);
  });
});

describe('library updates', () => {
  it('detects duplicates by hash, imports folders, and round-trips a library pack without duplicating', async () => {
    const { store, dir } = await makeStore();
    store.syncResources(RES);
    const api = apiFor(store, dir);
    // the same audio as a built-in track under another name is rejected
    const copy = path.join(tmpDir(), 'ban sao be mac.mp3');
    fs.copyFileSync(path.join(RES, 'library', 'classic', 'be-mac.mp3'), copy);
    const r1 = await api.importTracks([copy, fx.mp3], [], 'modern');
    expect(r1.items.length).toBe(1);
    expect(r1.duplicates![0].existing).toBe('Nhạc bế mạc – Cổ điển 01');
    expect(r1.items[0].style_group).toBe('modern');
    expect(r1.items[0].hash).toBe(sha(fx.mp3));
    // folder import (recursive), second time everything is a duplicate
    const folder = tmpDir('kea-folder-');
    fs.mkdirSync(path.join(folder, 'sub'));
    fs.copyFileSync(fx.wav, path.join(folder, 'sub', 'a.wav'));
    fs.copyFileSync(fx.mp3, path.join(folder, 'b.mp3'));
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'x');
    const f1 = await api.importTrackFolder(folder, [store.categoryByKey('pending')!.id], 'traditional');
    expect(f1.added).toBe(1);
    expect(f1.duplicates.length).toBe(1);
    const f2 = await api.importTrackFolder(folder, [], '');
    expect(f2.added).toBe(0);
    expect(f2.duplicates.length).toBe(2);
    // favorites / order / move between groups
    const user = store.listTracks().filter((t) => t.source === 'user');
    await api.updateTrack(user[0].id, { favorite: 1, style_group: 'traditional' });
    await api.reorderTracks([user[1].id, ...store.listTracks().filter((t) => t.id !== user[1].id).map((t) => t.id)]);
    expect(store.listTracks()[0].id).toBe(user[1].id);
    // export the user's music + templates, import into another computer
    const pack = path.join(tmpDir(), 'thu-vien.kealib');
    const ex = await api.exportLibraryPack(pack, { includeBuiltinFiles: false });
    expect(ex.tracks).toBe(25);
    const other = await makeStore();
    other.store.syncResources(RES);
    const api2 = apiFor(other.store, other.dir);
    const im = await api2.importLibraryPack(pack);
    expect(im.added).toBe(2);
    expect(im.duplicates.length).toBe(23); // built-in tracks already present
    const t2 = other.store.listTracks().find((t) => t.hash === sha(fx.mp3))!;
    expect(t2.style_group).toBe('traditional');
    expect(t2.favorite).toBe(1);
    const again = await api2.importLibraryPack(pack);
    expect(again.added).toBe(0);
    expect(other.store.listTracks().length).toBe(25);
  });

  it('project packages reuse audio the target computer already has', async () => {
    const { store, dir } = await makeStore();
    store.syncResources(RES);
    const api = apiFor(store, dir);
    const p = store.createProject({ name: 'Pack' });
    const tr = store.getTrackByUid('kea.classic.be-mac.v1')!;
    await api.addCuesFromTracks(p.id, [tr.id], null);
    await api.addCuesFromFiles(p.id, [fx.wav], null);
    const file = path.join(tmpDir(), 'p.keapack');
    const r = await exportPackage(store, p.id, file);
    expect(r.files).toBe(2); // the package is self-contained
    const other = await makeStore();
    other.store.syncResources(RES);
    const np = await importPackage(other.store, file);
    const cues = other.store.listCues(np.id);
    const otherTr = other.store.getTrackByUid('kea.classic.be-mac.v1')!;
    expect(cues[0].file_path).toBe(otherTr.file_path); // linked to the local built-in copy
    expect(cues[0].track_uid).toBe(tr.uid);
    expect(fs.existsSync(cues[1].file_path)).toBe(true);
    expect(fs.readdirSync(other.store.dirs.mediaDir).length).toBe(1); // only the non-library file was extracted
  });
});

describe('upgrade from version 1.0', () => {
  it('keeps projects, cues, user tracks, renamed categories and settings; adds the library once', async () => {
    const dir = tmpDir('kea-upg-');
    fs.copyFileSync(path.join(ROOT, 'tests/fixtures/v1.0-database.sqlite'), path.join(dir, 'kimchi.sqlite'));
    const db = await Db.open(path.join(dir, 'kimchi.sqlite'), WASM);
    expect(db.userVersion()).toBe(2);
    expect(fs.readdirSync(path.join(dir, 'Backups')).some((f) => f.includes('before-upgrade-v1'))).toBe(true);
    const store = new Store(db, {
      dataDir: dir, mediaDir: path.join(dir, 'Media'), tmpDir: path.join(dir, 'tmp'), cacheDir: path.join(dir, 'cache'),
      backupDir: path.join(dir, 'Backups'), sfxDir: path.join(RES, 'sfx'),
    });
    store.syncResources(RES);
    const projects = store.listProjects();
    expect(projects.map((p) => p.name)).toEqual(['Hội nghị 2026']);
    const cues = store.listCues(projects[0].id);
    expect(cues.map((c) => c.title)).toEqual(['Đón khách', 'Văn nghệ 01', 'Bế mạc']);
    expect(cues[0].volume).toBe(0.8);
    expect(cues[0].fade_in).toBe(2);
    expect(cues[2].status).toBe('played');
    expect(cues.every((c) => c.track_uid === null)).toBe(true);
    const s = store.getSettings();
    expect(s.masterVolume).toBe(0.5);
    expect(s.language).toBe('en');
    const cats = store.listCategories();
    const names = cats.map((c) => c.name_vi);
    expect(names).toContain('Khai mạc (tùy chỉnh)'); // user's rename kept
    expect(names).toContain('Nhạc của tôi'); // user category kept
    expect(names).toContain('Nhạc trao hoa'); // legacy default renamed to the new name
    expect(names).not.toContain('Nhạc tặng hoa');
    expect(names).not.toContain('Nhạc Team Building'); // unused retired default removed
    expect(store.categoryByKey('opening')!.name_vi).toBe('Khai mạc (tùy chỉnh)');
    const mine = store.listTracks().find((t) => t.title === 'Bài riêng')!;
    expect(mine.source).toBe('user');
    expect(mine.uid).toMatch(/^user-/);
    expect(mine.category_ids).toEqual(expect.arrayContaining([store.categoryByKey('flowers')!.id]));
    expect(store.listTracks().filter((t) => t.source === 'builtin').length).toBe(23);
    // restarting does not re-run the category upgrade or duplicate anything
    const n = store.listCategories().length;
    const store2 = new Store(db, store.dirs);
    store2.syncResources(RES);
    expect(store2.listCategories().length).toBe(n);
    expect(store2.listTracks().length).toBe(24);
  });
});
