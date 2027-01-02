import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { SqlValue } from 'sql.js';
import type { Db } from './db';
import type {
  Category, Cue, FileVersion, HistoryEntry, MusicTemplate, Pad, Project, Settings, SoundboardPage, StyleGroup, TemplateItem, Track,
} from '../shared/types';
import {
  BUILTIN_SFX, CATEGORY_DEFS, DEFAULT_SETTINGS, PAD_COLORS, PAD_GROUPS, RETIRED_CATEGORIES, V1_CATEGORY_NAMES, needsConversion,
} from '../shared/defaults';

/** Built-in library manifest shipped in resources/library/library.json (see scripts/build-library.mjs). */
export interface BuiltinManifest {
  format: 'kea-builtin-library';
  version: number;
  tracks: {
    uid: string; file: string; original_name: string; title: string; group: StyleGroup; categories: string[];
    sha256: string; size: number; duration: number;
    /**
     * Earlier released values of a built-in track. When a later version renames, regroups or recategorises it,
     * an installed copy is updated only if it still has one of these values — edits made by the user are kept.
     */
    formerly?: { title?: string[]; group?: StyleGroup[]; categories?: string[][] };
  }[];
  templates: { key: string; name: string; items: string[] }[];
}

/** Version of CATEGORY_DEFS applied to the database; bump when the default category list changes. */
const CATEGORY_DEFS_VERSION = '2';

export function newUid(prefix = 'user') {
  return `${prefix}-${crypto.randomBytes(10).toString('hex')}`;
}

export function hashFile(p: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(p).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

export interface StoreDirs {
  dataDir: string;
  mediaDir: string;
  tmpDir: string;
  cacheDir: string;
  backupDir: string;
  sfxDir: string; // bundled royalty-free effects
}

const CUE_COLS = [
  'project_id', 'sort', 'title', 'performer', 'cue_type', 'file_path', 'source_path', 'original_name', 'duration',
  'volume', 'start_at', 'end_at', 'fade_in', 'fade_out', 'loop', 'after_end', 'status', 'tech_note', 'director_note',
  'color', 'deck', 'cue_points', 'needs_conversion', 'track_uid',
] as const;
const TRACK_COLS = [
  'title', 'artist', 'file_path', 'original_path', 'original_name', 'duration', 'style_group', 'sub_style', 'country',
  'mood', 'bpm', 'license_note', 'notes', 'favorite', 'sort',
] as const;
const TRACK_INSERT_COLS = [...TRACK_COLS, 'uid', 'source', 'hash'] as const;
const PROJECT_COLS = ['name', 'client', 'event_date', 'venue', 'tech_lead', 'notes'] as const;
const PAD_COLS = ['label', 'color', 'file_path', 'hotkey', 'volume', 'mode', 'overlap', 'duck'] as const;

function sanitizeName(name: string) {
  // keep Vietnamese letters; strip characters illegal on Windows/macOS
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 150) || 'file';
}

export function uniquePath(dir: string, fileName: string) {
  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  let p = path.join(dir, fileName);
  let i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${i++})${ext}`);
  return p;
}

function pick<T extends object>(patch: Partial<T>, cols: readonly string[]) {
  const keys = Object.keys(patch).filter((k) => cols.includes(k));
  return keys;
}

export class Store {
  constructor(public db: Db, public dirs: StoreDirs) {
    for (const d of [dirs.mediaDir, dirs.tmpDir, dirs.cacheDir, dirs.backupDir]) fs.mkdirSync(d, { recursive: true });
    this.seed();
    this.upgradeCategories();
  }

  /**
   * Brings the category list of a database created by an older version up to CATEGORY_DEFS, once.
   * Existing categories are matched by name (and renamed only if the user never renamed them); nothing the user
   * created or filled with tracks is removed.
   */
  private upgradeCategories() {
    if (this.getMeta('categoryDefs') === CATEGORY_DEFS_VERSION) return;
    this.db.tx(() => {
      const cats = this.db.all<Category>('SELECT * FROM categories ORDER BY sort, id');
      const used = (id: number) => this.db.get<{ n: number }>('SELECT COUNT(*) n FROM track_categories WHERE category_id=?', [id])!.n > 0;
      // a 1.0 default category: builtin, no key; its original name is known from its row id (seeded in order)
      const v1Name = (c: Category) => (c.builtin && !c.key && c.id >= 1 && c.id <= V1_CATEGORY_NAMES.length ? V1_CATEGORY_NAMES[c.id - 1] : null);
      for (const c of cats) {
        const orig = v1Name(c);
        if (orig && RETIRED_CATEGORIES.includes(orig) && c.name_vi === orig && !used(c.id)) this.db.run('DELETE FROM categories WHERE id=?', [c.id]);
      }
      let sort = 0;
      for (const d of CATEGORY_DEFS) {
        const names = [d.vi, ...(d.legacy ?? [])];
        const existing =
          this.db.get<Category>('SELECT * FROM categories WHERE key=?', [d.key]) ??
          this.db.all<Category>('SELECT * FROM categories WHERE key IS NULL ORDER BY id').find((c) => {
            const orig = v1Name(c);
            return orig ? names.includes(orig) : c.name_vi === d.vi;
          });
        if (existing) {
          const orig = v1Name(existing);
          const userRenamed = orig ? existing.name_vi !== orig : false;
          this.db.run('UPDATE categories SET key=?, sort=? WHERE id=?', [d.key, sort, existing.id]);
          if (!userRenamed && existing.name_vi !== d.vi) this.db.run('UPDATE categories SET name_vi=?, name_en=? WHERE id=?', [d.vi, d.en, existing.id]);
        } else {
          this.db.run('INSERT INTO categories(name_vi,name_en,sort,builtin,key) VALUES(?,?,?,1,?)', [d.vi, d.en, sort, d.key]);
        }
        sort++;
      }
      // user-created categories keep their relative order after the defaults
      for (const c of this.db.all<Category>('SELECT * FROM categories WHERE key IS NULL ORDER BY sort, id')) {
        this.db.run('UPDATE categories SET sort=? WHERE id=?', [sort++, c.id]);
      }
      this.setMeta('categoryDefs', CATEGORY_DEFS_VERSION);
    });
  }

  categoryByKey(key: string): Category | null {
    return this.db.get<Category>('SELECT * FROM categories WHERE key=?', [key]) ?? null;
  }

  /**
   * Called on every start with the folder that holds the bundled resources (sfx, library).
   * 1. If the app was moved or reinstalled elsewhere, re-points stored paths of bundled files to the new folder.
   * 2. Adds built-in library tracks and templates that this database does not have yet. Never changes a track the
   *    user already has (title, categories, group stay as the user set them) and never re-adds one the user removed.
   */
  syncResources(resourcesDir: string): { added: number; relocated: boolean } {
    const res = path.resolve(resourcesDir);
    const prev = this.getMeta('resourcesDir');
    let relocated = false;
    if (prev && path.resolve(prev) !== res) {
      relocated = this.relocatePrefix(path.resolve(prev), res) > 0;
    }
    this.setMeta('resourcesDir', res);
    let added = 0;
    const libDir = path.join(res, 'library');
    const mf = path.join(libDir, 'library.json');
    if (fs.existsSync(mf)) {
      const m = JSON.parse(fs.readFileSync(mf, 'utf8')) as BuiltinManifest;
      added = this.applyBuiltinManifest(m, libDir);
    }
    return { added, relocated };
  }

  private relocatePrefix(oldDir: string, newDir: string): number {
    let n = 0;
    const like = oldDir.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
    this.db.tx(() => {
      for (const [table, col] of [['tracks', 'file_path'], ['cues', 'file_path'], ['sb_pads', 'file_path'], ['file_versions', 'path']] as const) {
        const rows = this.db.all<{ id: number; p: string }>(`SELECT id, ${col} p FROM ${table} WHERE ${col} LIKE ? ESCAPE '\\'`, [like]);
        for (const r of rows) {
          const rel = path.relative(oldDir, r.p);
          if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
          this.db.run(`UPDATE ${table} SET ${col}=? WHERE id=?`, [path.join(newDir, rel), r.id]);
          n++;
        }
      }
    });
    return n;
  }

  /** Brings an installed built-in track up to date with a newer manifest, without overriding the user's own edits. */
  private applyBuiltinChanges(id: number, t: BuiltinManifest['tracks'][number]) {
    const f = t.formerly!;
    const cur = this.db.get<{ title: string; style_group: StyleGroup; source: string }>('SELECT title, style_group, source FROM tracks WHERE id=?', [id]);
    if (!cur || cur.source !== 'builtin') return;
    if (cur.title !== t.title && f.title?.includes(cur.title)) this.db.run('UPDATE tracks SET title=? WHERE id=?', [t.title, id]);
    if (cur.style_group !== t.group && f.group?.includes(cur.style_group)) this.db.run('UPDATE tracks SET style_group=? WHERE id=?', [t.group, id]);
    if (f.categories?.length) {
      const keyOf = new Map(this.db.all<{ id: number; key: string | null }>('SELECT id, key FROM categories').map((c) => [c.id, c.key]));
      const ids = this.db.all<{ category_id: number }>('SELECT category_id FROM track_categories WHERE track_id=?', [id]).map((x) => x.category_id);
      const norm = (keys: (string | null | undefined)[]) => [...keys].map(String).sort().join(',');
      const curKeys = norm(ids.map((i) => keyOf.get(i)));
      if (curKeys !== norm(t.categories) && f.categories.some((ks) => norm(ks) === curKeys)) {
        const next = t.categories.map((k) => this.categoryByKey(k)?.id).filter((x): x is number => !!x);
        this.db.run('DELETE FROM track_categories WHERE track_id=?', [id]);
        for (const cid of next) this.db.run('INSERT OR IGNORE INTO track_categories VALUES(?,?)', [id, cid]);
      }
    }
  }

  applyBuiltinManifest(m: BuiltinManifest, libDir: string): number {
    if (m.format !== 'kea-builtin-library') return 0;
    let removed: string[] = [];
    try {
      removed = JSON.parse(this.getMeta('builtinRemoved') ?? '[]');
    } catch {
      removed = [];
    }
    let added = 0;
    this.db.tx(() => {
      for (const t of m.tracks) {
        const file = path.join(libDir, t.file);
        const ex = this.db.get<{ id: number; file_path: string }>('SELECT id, file_path FROM tracks WHERE uid=?', [t.uid]);
        if (ex) {
          if (ex.file_path !== file && fs.existsSync(file)) {
            // bundled file found at a new location: keep projects pointing to the same audio
            for (const [table, col] of [['tracks', 'file_path'], ['cues', 'file_path'], ['sb_pads', 'file_path']] as const) {
              this.db.run(`UPDATE ${table} SET ${col}=? WHERE ${col}=?`, [file, ex.file_path]);
            }
          }
          if (t.formerly) this.applyBuiltinChanges(ex.id, t);
          continue;
        }
        if (removed.includes(t.uid)) continue;
        const catIds = t.categories.map((k) => this.categoryByKey(k)?.id).filter((x): x is number => !!x);
        this.insertTrack({
          uid: t.uid, source: 'builtin', title: t.title, file_path: file, original_name: t.original_name, original_path: '',
          duration: t.duration, style_group: t.group, hash: t.sha256, license_note: 'Thư viện mặc định KIMCHI MEDIA',
        }, catIds);
        added++;
      }
      let seeded: string[] = [];
      try {
        seeded = JSON.parse(this.getMeta('builtinTemplates') ?? '[]');
      } catch {
        seeded = [];
      }
      for (const tp of m.templates ?? []) {
        if (seeded.includes(tp.key)) continue;
        this.createTemplate(tp.name, tp.items.map((uid) => ({ track_uid: uid })), tp.key);
        seeded.push(tp.key);
      }
      this.setMeta('builtinTemplates', JSON.stringify(seeded));
    });
    return added;
  }

  // ---------------------------------------------------------------- seed
  private seed() {
    const c = this.db.get<{ n: number }>('SELECT COUNT(*) n FROM categories')!.n;
    const seeded = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key='seeded'");
    if (seeded) return;
    this.db.tx(() => {
      if (c === 0) {
        CATEGORY_DEFS.forEach((d, i) =>
          this.db.run('INSERT INTO categories(name_vi,name_en,sort,builtin,key) VALUES(?,?,?,1,?)', [d.vi, d.en, i, d.key]),
        );
        this.setMeta('categoryDefs', CATEGORY_DEFS_VERSION);
      }
      const page = this.db.run('INSERT INTO sb_pages(name,project_id,sort) VALUES(?,NULL,0)', ['Hiệu ứng chung']).lastId;
      const padIds: Record<string, number> = {};
      PAD_GROUPS.forEach((g, i) => {
        const sfx = BUILTIN_SFX[g];
        const file = sfx ? path.join(this.dirs.sfxDir, sfx) : '';
        padIds[g] = this.db.run(
          'INSERT INTO sb_pads(page_id,idx,label,color,file_path,volume,mode,overlap,duck) VALUES(?,?,?,?,?,?,?,?,1)',
          [page, i, g, PAD_COLORS[i % PAD_COLORS.length], file && fs.existsSync(file) ? file : '', 1, 'once', 'overlay'],
        ).lastId;
      });
      // F5/F6/F7 default to the applause / drum roll / award pads (applause has no built-in file: the user adds one)
      const slots = DEFAULT_SETTINGS.quickSlots.map((q) => {
        const g = q.key === 'F5' ? 'Vỗ tay' : q.key === 'F6' ? 'Drum Roll' : q.key === 'F7' ? 'Công bố giải' : null;
        return g && padIds[g] ? { ...q, target: { kind: 'pad' as const, id: padIds[g] } } : q;
      });
      this.db.run("INSERT OR REPLACE INTO settings(key,value) VALUES('s.quickSlots',?)", [JSON.stringify(slots)]);
      this.db.run("INSERT INTO settings(key,value) VALUES('seeded','1')");
    });
  }

  // ---------------------------------------------------------------- settings
  getSettings(): Settings {
    const rows = this.db.all<{ key: string; value: string }>("SELECT key,value FROM settings WHERE key LIKE 's.%'");
    const s: any = structuredClone(DEFAULT_SETTINGS);
    for (const r of rows) {
      try {
        s[r.key.slice(2)] = JSON.parse(r.value);
      } catch {
        /* ignore */
      }
    }
    s.hotkeys = { ...DEFAULT_SETTINGS.hotkeys, ...(s.hotkeys ?? {}) };
    return s as Settings;
  }

  saveSettings(patch: Partial<Settings>): Settings {
    this.db.tx(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (!(k in DEFAULT_SETTINGS)) continue;
        this.db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ['s.' + k, JSON.stringify(v)]);
      }
    });
    return this.getSettings();
  }

  getMeta(key: string): string | null {
    return this.db.get<{ value: string }>('SELECT value FROM settings WHERE key=?', ['m.' + key])?.value ?? null;
  }
  setMeta(key: string, value: string | null) {
    if (value == null) this.db.run('DELETE FROM settings WHERE key=?', ['m.' + key]);
    else this.db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', ['m.' + key, value]);
  }

  // ---------------------------------------------------------------- files
  /** Copies a file into the app's own media folder so the show never depends on Desktop/USB paths. */
  async ingestFile(src: string, copy: boolean): Promise<string> {
    if (!fs.existsSync(src)) throw new Error('Không tìm thấy file: ' + src);
    if (!copy) return src;
    const abs = path.resolve(src);
    if (abs.startsWith(path.resolve(this.dirs.mediaDir) + path.sep) || abs.startsWith(path.resolve(this.dirs.sfxDir) + path.sep)) return abs;
    const dest = uniquePath(this.dirs.mediaDir, sanitizeName(path.basename(src)));
    await fs.promises.copyFile(src, dest);
    return dest;
  }

  isInMediaDir(p: string) {
    return path.resolve(p).startsWith(path.resolve(this.dirs.mediaDir) + path.sep);
  }

  /** True when no cue/track/pad/version still references the file. */
  isFileUnreferenced(p: string) {
    const n =
      this.db.get<{ n: number }>('SELECT COUNT(*) n FROM cues WHERE file_path=? OR source_path=?', [p, p])!.n +
      this.db.get<{ n: number }>('SELECT COUNT(*) n FROM tracks WHERE file_path=?', [p])!.n +
      this.db.get<{ n: number }>('SELECT COUNT(*) n FROM sb_pads WHERE file_path=?', [p])!.n +
      this.db.get<{ n: number }>('SELECT COUNT(*) n FROM file_versions WHERE path=?', [p])!.n;
    return n === 0;
  }

  // ---------------------------------------------------------------- categories
  listCategories(): Category[] {
    return this.db.all<Category>('SELECT * FROM categories ORDER BY sort, id');
  }
  createCategory(name_vi: string, name_en = ''): Category {
    const sort = (this.db.get<{ m: number }>('SELECT COALESCE(MAX(sort),0)+1 m FROM categories')!.m);
    const id = this.db.run('INSERT INTO categories(name_vi,name_en,sort,builtin) VALUES(?,?,?,0)', [name_vi.trim(), name_en.trim(), sort]).lastId;
    return this.db.get<Category>('SELECT * FROM categories WHERE id=?', [id])!;
  }
  updateCategory(id: number, patch: Partial<Category>) {
    if (patch.name_vi != null) this.db.run('UPDATE categories SET name_vi=? WHERE id=?', [patch.name_vi.trim(), id]);
    if (patch.name_en != null) this.db.run('UPDATE categories SET name_en=? WHERE id=?', [patch.name_en.trim(), id]);
  }
  deleteCategory(id: number) {
    this.db.run('DELETE FROM categories WHERE id=?', [id]);
  }
  reorderCategories(ids: number[]) {
    this.db.tx(() => ids.forEach((id, i) => this.db.run('UPDATE categories SET sort=? WHERE id=?', [i, id])));
  }

  // ---------------------------------------------------------------- tracks
  listTracks(): Track[] {
    const rows = this.db.all<Track>('SELECT * FROM tracks ORDER BY sort, id');
    const links = this.db.all<{ track_id: number; category_id: number }>('SELECT * FROM track_categories');
    const map = new Map<number, number[]>();
    for (const l of links) (map.get(l.track_id) ?? map.set(l.track_id, []).get(l.track_id)!).push(l.category_id);
    return rows.map((r) => ({ ...r, category_ids: map.get(r.id) ?? [], file_missing: !fs.existsSync(r.file_path) }));
  }
  getTrack(id: number): Track | null {
    return this.listTracksWhere('id=?', [id])[0] ?? null;
  }
  private listTracksWhere(where: string, params: SqlValue[]): Track[] {
    const rows = this.db.all<Track>(`SELECT * FROM tracks WHERE ${where}`, params);
    return rows.map((r) => ({
      ...r,
      category_ids: this.db.all<{ category_id: number }>('SELECT category_id FROM track_categories WHERE track_id=?', [r.id]).map((x) => x.category_id),
      file_missing: !fs.existsSync(r.file_path),
    }));
  }
  getTrackByUid(uid: string): Track | null {
    return this.listTracksWhere('uid=?', [uid])[0] ?? null;
  }
  /** A library track whose audio has this SHA-256 (duplicate detection). */
  findTrackByHash(hash: string): Track | null {
    return hash ? this.listTracksWhere('hash=? ORDER BY id LIMIT 1', [hash])[0] ?? null : null;
  }
  /** Fills in missing SHA-256 values (tracks imported by older versions). */
  async ensureHashes(): Promise<void> {
    const rows = this.db.all<{ id: number; file_path: string }>("SELECT id, file_path FROM tracks WHERE hash=''");
    for (const r of rows) {
      if (!fs.existsSync(r.file_path)) continue;
      try {
        const h = await hashFile(r.file_path);
        this.db.run('UPDATE tracks SET hash=? WHERE id=?', [h, r.id]);
      } catch {
        /* unreadable: leave empty */
      }
    }
  }
  reorderTracks(ids: number[]) {
    this.db.tx(() => ids.forEach((id, i) => this.db.run('UPDATE tracks SET sort=? WHERE id=?', [i, id])));
  }
  insertTrack(t: Partial<Track> & { file_path: string; title: string }, categoryIds: number[]): Track {
    return this.db.tx(() => {
      const row: any = {
        uid: newUid(), source: 'user', hash: '',
        sort: this.db.get<{ m: number }>('SELECT COALESCE(MAX(sort),0)+1 m FROM tracks')!.m,
        ...t,
      };
      const cols = TRACK_INSERT_COLS.filter((c) => row[c] !== undefined);
      const id = this.db.run(
        `INSERT INTO tracks(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`,
        cols.map((c) => row[c] as SqlValue),
      ).lastId;
      for (const cid of categoryIds) this.db.run('INSERT OR IGNORE INTO track_categories VALUES(?,?)', [id, cid]);
      return this.getTrack(id)!;
    });
  }
  updateTrack(id: number, patch: Partial<Track>): Track {
    this.db.tx(() => {
      const keys = pick(patch, TRACK_COLS);
      if (keys.length) {
        this.db.run(`UPDATE tracks SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, [...keys.map((k) => (patch as any)[k] as SqlValue), id]);
      }
      if (patch.category_ids) {
        this.db.run('DELETE FROM track_categories WHERE track_id=?', [id]);
        for (const cid of patch.category_ids) this.db.run('INSERT OR IGNORE INTO track_categories VALUES(?,?)', [id, cid]);
      }
    });
    return this.getTrack(id)!;
  }
  /**
   * Removes tracks from the library. Projects that already use a track keep their own copy of the settings and keep
   * playing the same file. A removed built-in track is remembered so that updates do not bring it back.
   */
  deleteTracks(ids: number[], deleteFiles: boolean) {
    const tracks = ids.map((id) => this.getTrack(id)).filter(Boolean) as Track[];
    const files = tracks.map((t) => t.file_path);
    const builtinUids = tracks.filter((t) => t.source === 'builtin').map((t) => t.uid);
    this.db.tx(() => {
      ids.forEach((id) => this.db.run('DELETE FROM tracks WHERE id=?', [id]));
      if (builtinUids.length) {
        let removed: string[] = [];
        try {
          removed = JSON.parse(this.getMeta('builtinRemoved') ?? '[]');
        } catch {
          removed = [];
        }
        this.setMeta('builtinRemoved', JSON.stringify([...new Set([...removed, ...builtinUids])]));
      }
    });
    if (deleteFiles) {
      for (const f of files) if (this.isInMediaDir(f) && this.isFileUnreferenced(f)) fs.rmSync(f, { force: true });
    }
  }

  // ---------------------------------------------------------------- projects
  listProjects(): Project[] {
    return this.db.all<Project>(
      'SELECT p.*, (SELECT COUNT(*) FROM cues c WHERE c.project_id=p.id) cue_count FROM projects p ORDER BY updated_at DESC, id DESC',
    );
  }
  getProject(id: number): Project | null {
    return this.db.get<Project>('SELECT * FROM projects WHERE id=?', [id]) ?? null;
  }
  createProject(data: Partial<Project>): Project {
    const name = (data.name ?? '').trim() || 'Chương trình mới';
    const id = this.db.run(
      'INSERT INTO projects(name,client,event_date,venue,tech_lead,notes) VALUES(?,?,?,?,?,?)',
      [name, data.client ?? '', data.event_date ?? '', data.venue ?? '', data.tech_lead ?? '', data.notes ?? ''],
    ).lastId;
    return this.getProject(id)!;
  }
  updateProject(id: number, patch: Partial<Project>): Project {
    const keys = pick(patch, PROJECT_COLS);
    if (keys.length) {
      this.db.run(
        `UPDATE projects SET ${keys.map((k) => `${k}=?`).join(',')}, updated_at=datetime('now','localtime') WHERE id=?`,
        [...keys.map((k) => (patch as any)[k] as SqlValue), id],
      );
    }
    return this.getProject(id)!;
  }
  touchProject(id: number) {
    this.db.run("UPDATE projects SET updated_at=datetime('now','localtime') WHERE id=?", [id]);
  }
  deleteProject(id: number) {
    this.db.run('DELETE FROM projects WHERE id=?', [id]);
  }
  duplicateProject(id: number, newName: string): Project {
    return this.db.tx(() => {
      const p = this.getProject(id);
      if (!p) throw new Error('Không tìm thấy dự án');
      const np = this.createProject({ ...p, name: newName || p.name + ' (bản sao)' });
      for (const c of this.listCues(id)) {
        // played/cancelled flags belong to the old show, reset them for reuse
        this.insertCue({ ...c, project_id: np.id, status: 'ready' });
      }
      for (const pg of this.db.all<SoundboardPage>('SELECT * FROM sb_pages WHERE project_id=? ORDER BY sort', [id])) {
        const npg = this.createPage(pg.name, np.id, false);
        for (const pad of this.listPads(pg.id)) {
          this.db.run(
            'INSERT INTO sb_pads(page_id,idx,label,color,file_path,hotkey,volume,mode,overlap,duck) VALUES(?,?,?,?,?,?,?,?,?,?)',
            [npg.id, pad.idx, pad.label, pad.color, pad.file_path, pad.hotkey, pad.volume, pad.mode, pad.overlap, pad.duck],
          );
        }
      }
      return np;
    });
  }

  // ---------------------------------------------------------------- cues
  private rowToCue(r: any): Cue {
    let pts = [];
    try {
      pts = JSON.parse(r.cue_points || '[]');
    } catch {
      pts = [];
    }
    return { ...r, cue_points: pts };
  }
  listCues(projectId: number): Cue[] {
    return this.db.all('SELECT * FROM cues WHERE project_id=? ORDER BY sort, id', [projectId]).map((r) => this.rowToCue(r));
  }
  getCue(id: number): Cue | null {
    const r = this.db.get('SELECT * FROM cues WHERE id=?', [id]);
    return r ? this.rowToCue(r) : null;
  }
  /** Returns the sort value to use for inserting after a given cue (shifting the rest down). */
  private makeRoomAfter(projectId: number, afterCueId: number | null, count: number): number {
    if (afterCueId == null) {
      return this.db.get<{ m: number }>('SELECT COALESCE(MAX(sort),-1)+1 m FROM cues WHERE project_id=?', [projectId])!.m;
    }
    const after = this.getCue(afterCueId);
    if (!after) return this.makeRoomAfter(projectId, null, count);
    this.db.run('UPDATE cues SET sort=sort+? WHERE project_id=? AND sort>?', [count, projectId, after.sort]);
    return after.sort + 1;
  }
  insertCue(c: Partial<Cue> & { project_id: number }, afterCueId: number | null = null): Cue {
    return this.db.tx(() => {
      const sort = c.sort != null && afterCueId == null && (c as any)._keepSort ? c.sort : this.makeRoomAfter(c.project_id, afterCueId, 1);
      const row: any = {
        title: '', performer: '', cue_type: '', file_path: '', source_path: '', original_name: '', duration: 0, volume: 1,
        start_at: 0, end_at: null, fade_in: 0, fade_out: 0, loop: 0, after_end: 'stop', status: 'ready', tech_note: '',
        director_note: '', color: '', deck: 'A', needs_conversion: 0, track_uid: null, ...c, sort,
        cue_points: JSON.stringify(c.cue_points ?? []),
      };
      const id = this.db.run(
        `INSERT INTO cues(${CUE_COLS.join(',')}) VALUES(${CUE_COLS.map(() => '?').join(',')})`,
        CUE_COLS.map((k) => (row[k] === undefined ? null : row[k]) as SqlValue),
      ).lastId;
      this.touchProject(c.project_id);
      return this.getCue(id)!;
    });
  }
  updateCue(id: number, patch: Partial<Cue>): Cue {
    const keys = pick(patch, CUE_COLS).filter((k) => k !== 'project_id');
    if (keys.length) {
      const vals = keys.map((k) => (k === 'cue_points' ? JSON.stringify((patch as any)[k] ?? []) : (patch as any)[k]) as SqlValue);
      this.db.run(`UPDATE cues SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, [...vals, id]);
    }
    const c = this.getCue(id);
    if (!c) throw new Error('Không tìm thấy tiết mục');
    this.touchProject(c.project_id);
    return c;
  }
  deleteCues(ids: number[]) {
    this.db.tx(() => {
      const pids = new Set<number>();
      for (const id of ids) {
        const c = this.getCue(id);
        if (c) pids.add(c.project_id);
        this.db.run('DELETE FROM cues WHERE id=?', [id]);
        this.db.run("DELETE FROM file_versions WHERE owner_type='cue' AND owner_id=?", [id]);
      }
      for (const pid of pids) this.renumber(pid);
    });
  }
  renumber(projectId: number) {
    const ids = this.db.all<{ id: number }>('SELECT id FROM cues WHERE project_id=? ORDER BY sort,id', [projectId]).map((r) => r.id);
    ids.forEach((id, i) => this.db.run('UPDATE cues SET sort=? WHERE id=?', [i, id]));
  }
  duplicateCue(id: number): Cue {
    const c = this.getCue(id);
    if (!c) throw new Error('Không tìm thấy tiết mục');
    return this.insertCue({ ...c, title: c.title + ' (bản sao)', status: 'ready' }, id);
  }
  reorderCues(projectId: number, orderedIds: number[]) {
    this.db.tx(() => {
      orderedIds.forEach((id, i) => this.db.run('UPDATE cues SET sort=? WHERE id=? AND project_id=?', [i, id, projectId]));
      this.renumber(projectId);
      this.touchProject(projectId);
    });
  }
  /** Renames the physical file. Only allowed for copies inside the app's media folder (never user originals). */
  renameCueFile(id: number, newBaseName: string): Cue {
    const c = this.getCue(id);
    if (!c?.file_path) throw new Error('Tiết mục chưa có file');
    if (!this.isInMediaDir(c.file_path)) throw new Error('Chỉ đổi tên được file đã sao chép vào thư mục dữ liệu của phần mềm');
    const ext = path.extname(c.file_path);
    const clean = sanitizeName(newBaseName.replace(new RegExp(`\\${ext}$`, 'i'), ''));
    const dest = uniquePath(path.dirname(c.file_path), clean + ext);
    fs.renameSync(c.file_path, dest);
    this.db.tx(() => {
      for (const t of ['cues', 'tracks', 'sb_pads']) this.db.run(`UPDATE ${t} SET file_path=? WHERE file_path=?`, [dest, c.file_path]);
      this.db.run('UPDATE file_versions SET path=? WHERE path=?', [dest, c.file_path]);
    });
    return this.getCue(id)!;
  }

  // ---------------------------------------------------------------- soundboard
  listPages(projectId: number | null): SoundboardPage[] {
    return this.db.all<SoundboardPage>(
      'SELECT * FROM sb_pages WHERE project_id IS NULL OR project_id=? ORDER BY (project_id IS NOT NULL), sort, id',
      [projectId ?? -1],
    );
  }
  createPage(name: string, projectId: number | null, withPads = true): SoundboardPage {
    const sort = this.db.get<{ m: number }>('SELECT COALESCE(MAX(sort),0)+1 m FROM sb_pages')!.m;
    const id = this.db.run('INSERT INTO sb_pages(name,project_id,sort) VALUES(?,?,?)', [name.trim() || 'Trang mới', projectId, sort]).lastId;
    if (withPads) {
      for (let i = 0; i < 16; i++) {
        this.db.run('INSERT INTO sb_pads(page_id,idx,label,color) VALUES(?,?,?,?)', [id, i, '', PAD_COLORS[0]]);
      }
    }
    return this.db.get<SoundboardPage>('SELECT * FROM sb_pages WHERE id=?', [id])!;
  }
  updatePage(id: number, patch: Partial<SoundboardPage>) {
    if (patch.name != null) this.db.run('UPDATE sb_pages SET name=? WHERE id=?', [patch.name, id]);
    if (patch.sort != null) this.db.run('UPDATE sb_pages SET sort=? WHERE id=?', [patch.sort, id]);
  }
  deletePage(id: number) {
    this.db.run('DELETE FROM sb_pages WHERE id=?', [id]);
  }
  listPads(pageId: number): Pad[] {
    return this.db.all<Pad>('SELECT * FROM sb_pads WHERE page_id=? ORDER BY idx', [pageId]);
  }
  getPad(id: number): Pad | null {
    return this.db.get<Pad>('SELECT * FROM sb_pads WHERE id=?', [id]) ?? null;
  }
  updatePad(id: number, patch: Partial<Pad>): Pad {
    const keys = pick(patch, PAD_COLS);
    if (keys.length) this.db.run(`UPDATE sb_pads SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, [...keys.map((k) => (patch as any)[k] as SqlValue), id]);
    return this.getPad(id)!;
  }

  // ---------------------------------------------------------------- music templates (bộ nhạc mẫu)
  listTemplates(): MusicTemplate[] {
    const tps = this.db.all<Omit<MusicTemplate, 'items'>>('SELECT id,name,key,sort FROM templates ORDER BY sort, id');
    return tps.map((tp) => ({ ...tp, items: this.db.all<TemplateItem>('SELECT * FROM template_items WHERE template_id=? ORDER BY sort, id', [tp.id]) }));
  }
  getTemplate(id: number): MusicTemplate | null {
    return this.listTemplates().find((x) => x.id === id) ?? null;
  }
  createTemplate(name: string, items: Partial<TemplateItem>[], key: string | null = null): MusicTemplate {
    return this.db.tx(() => {
      const sort = this.db.get<{ m: number }>('SELECT COALESCE(MAX(sort),0)+1 m FROM templates')!.m;
      const id = this.db.run('INSERT INTO templates(name,key,sort) VALUES(?,?,?)', [name.trim() || 'Bộ nhạc mẫu', key, sort]).lastId;
      this.setTemplateItems(id, items);
      return this.getTemplate(id)!;
    });
  }
  renameTemplate(id: number, name: string) {
    this.db.run('UPDATE templates SET name=? WHERE id=?', [name.trim() || 'Bộ nhạc mẫu', id]);
  }
  setTemplateItems(id: number, items: Partial<TemplateItem>[]) {
    this.db.tx(() => {
      this.db.run('DELETE FROM template_items WHERE template_id=?', [id]);
      items.forEach((it, i) => this.db.run(
        'INSERT INTO template_items(template_id,sort,track_uid,title,cue_type,tech_note) VALUES(?,?,?,?,?,?)',
        [id, i, it.track_uid ?? null, it.title ?? '', it.cue_type ?? '', it.tech_note ?? ''],
      ));
    });
  }
  deleteTemplate(id: number) {
    this.db.run('DELETE FROM templates WHERE id=?', [id]);
  }
  /** Saves a project's running order as a template: library tracks by their stable id, other rows as placeholders. */
  templateFromProject(projectId: number, name: string): MusicTemplate {
    const items = this.listCues(projectId).map((c) => {
      const tr = c.track_uid ? this.getTrackByUid(c.track_uid) : null;
      return tr
        ? { track_uid: tr.uid, title: c.title !== tr.title ? c.title : '', cue_type: c.cue_type, tech_note: c.tech_note }
        : { track_uid: null, title: c.title, cue_type: c.cue_type, tech_note: c.tech_note };
    });
    return this.createTemplate(name, items);
  }
  /** Adds a template's rows to a project. Missing library tracks become placeholder rows with a note (never an error). */
  applyTemplate(projectId: number, templateId: number, afterCueId: number | null): Cue[] {
    const tp = this.getTemplate(templateId);
    if (!tp) throw new Error('Không tìm thấy bộ nhạc mẫu');
    return this.db.tx(() => {
      const out: Cue[] = [];
      let after = afterCueId;
      for (const it of tp.items) {
        const tr = it.track_uid ? this.getTrackByUid(it.track_uid) : null;
        const c = tr
          ? this.insertCue({
            project_id: projectId, title: it.title || tr.title, file_path: tr.file_path, original_name: tr.original_name,
            duration: tr.duration, cue_type: it.cue_type, tech_note: it.tech_note, track_uid: tr.uid,
          }, after)
          : this.insertCue({
            project_id: projectId, title: it.title || 'Tiết mục mới', cue_type: it.cue_type,
            tech_note: it.track_uid ? 'Bài nhạc trong bộ mẫu không còn trong thư viện' + (it.tech_note ? ' · ' + it.tech_note : '') : it.tech_note,
          }, after);
        after = c.id;
        out.push(c);
      }
      return out;
    });
  }

  // ---------------------------------------------------------------- history
  addHistory(e: Omit<HistoryEntry, 'id' | 'played_at'>) {
    this.db.run('INSERT INTO history(project_id,project_name,deck,title,file_path,action) VALUES(?,?,?,?,?,?)',
      [e.project_id, e.project_name, e.deck, e.title, e.file_path, e.action]);
  }
  listHistory(limit: number, projectId?: number | null): HistoryEntry[] {
    if (projectId) return this.db.all<HistoryEntry>('SELECT * FROM history WHERE project_id=? ORDER BY id DESC LIMIT ?', [projectId, limit]);
    return this.db.all<HistoryEntry>('SELECT * FROM history ORDER BY id DESC LIMIT ?', [limit]);
  }
  clearHistory() {
    this.db.run('DELETE FROM history');
  }

  // ---------------------------------------------------------------- versions (non-destructive edits)
  listVersions(ownerType: 'cue' | 'track', ownerId: number): FileVersion[] {
    return this.db.all<FileVersion>('SELECT * FROM file_versions WHERE owner_type=? AND owner_id=? ORDER BY id', [ownerType, ownerId]);
  }
  ownerPath(ownerType: 'cue' | 'track', ownerId: number): string {
    const r = this.db.get<{ file_path: string }>(`SELECT file_path FROM ${ownerType === 'cue' ? 'cues' : 'tracks'} WHERE id=?`, [ownerId]);
    if (!r) throw new Error('Không tìm thấy mục cần xử lý');
    return r.file_path;
  }
  pushVersion(ownerType: 'cue' | 'track', ownerId: number, newPath: string, note: string, newDuration: number) {
    const cur = this.ownerPath(ownerType, ownerId);
    this.db.tx(() => {
      this.db.run('INSERT INTO file_versions(owner_type,owner_id,path,note) VALUES(?,?,?,?)', [ownerType, ownerId, cur, note]);
      if (ownerType === 'cue') {
        this.db.run('UPDATE cues SET file_path=?, duration=?, start_at=0, end_at=NULL, cue_points=? WHERE id=?', [newPath, newDuration, '[]', ownerId]);
      } else {
        this.db.run('UPDATE tracks SET file_path=?, duration=? WHERE id=?', [newPath, newDuration, ownerId]);
      }
    });
  }
  popVersion(ownerType: 'cue' | 'track', ownerId: number, duration: (p: string) => number): string | null {
    const v = this.db.get<FileVersion>('SELECT * FROM file_versions WHERE owner_type=? AND owner_id=? ORDER BY id DESC LIMIT 1', [ownerType, ownerId]);
    if (!v) return null;
    const table = ownerType === 'cue' ? 'cues' : 'tracks';
    this.db.tx(() => {
      this.db.run(`UPDATE ${table} SET file_path=?, duration=? WHERE id=?`, [v.path, duration(v.path), ownerId]);
      this.db.run('DELETE FROM file_versions WHERE id=?', [v.id]);
    });
    return v.path;
  }

  // ---------------------------------------------------------------- media cache
  getCache(p: string): { info: any; loudness: any } | null {
    try {
      const st = fs.statSync(p);
      const r = this.db.get<{ mtime: number; size: number; info: string | null; loudness: string | null }>('SELECT * FROM media_cache WHERE path=?', [p]);
      if (!r || r.mtime !== st.mtimeMs || r.size !== st.size) return null;
      return { info: r.info ? JSON.parse(r.info) : null, loudness: r.loudness ? JSON.parse(r.loudness) : null };
    } catch {
      return null;
    }
  }
  setCache(p: string, field: 'info' | 'loudness', value: unknown) {
    try {
      const st = fs.statSync(p);
      const r = this.db.get<{ mtime: number; size: number }>('SELECT mtime,size FROM media_cache WHERE path=?', [p]);
      if (!r || r.mtime !== st.mtimeMs || r.size !== st.size) {
        this.db.run('INSERT OR REPLACE INTO media_cache(path,mtime,size,info,loudness) VALUES(?,?,?,NULL,NULL)', [p, st.mtimeMs, st.size]);
      }
      this.db.run(`UPDATE media_cache SET ${field}=? WHERE path=?`, [JSON.stringify(value), p]);
    } catch {
      /* ignore */
    }
  }

  static needsConversion = needsConversion;
}

export type { StyleGroup };
