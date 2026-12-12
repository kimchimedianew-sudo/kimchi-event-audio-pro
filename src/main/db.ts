import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

/**
 * SQLite database (sql.js / WebAssembly, no native module to rebuild per OS/CPU).
 * The whole DB lives in memory and is persisted atomically to disk after every change
 * (debounced), plus a ".prev" copy so a power cut during a write can never lose everything.
 */
export class Db {
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  private inTx = 0;

  constructor(private sql: Database, public readonly file: string) {}

  static async open(file: string, wasmPath: string): Promise<Db> {
    const SQL = await initSqlJs({ wasmBinary: fs.readFileSync(wasmPath) as unknown as ArrayBuffer });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let database: Database | null = null;
    for (const candidate of [file, file + '.prev']) {
      if (!fs.existsSync(candidate)) continue;
      try {
        const d = new SQL.Database(fs.readFileSync(candidate));
        d.exec('PRAGMA integrity_check');
        database = d;
        if (candidate !== file) console.warn('[db] main file unreadable, recovered from', candidate);
        break;
      } catch (e) {
        console.error('[db] cannot open', candidate, e);
      }
    }
    const db = new Db(database ?? new SQL.Database(), file);
    db.sql.exec('PRAGMA foreign_keys = ON');
    const from = db.userVersion();
    if (database && from > 0 && from < MIGRATIONS.length) {
      // Safety copy of the user's data before upgrading the schema of an older version.
      const dir = path.join(path.dirname(file), 'Backups');
      fs.mkdirSync(dir, { recursive: true });
      const ts = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      fs.writeFileSync(path.join(dir, `kimchi-${ts}-before-upgrade-v${from}.sqlite`), Buffer.from(db.exportBytes()));
    }
    migrate(db);
    db.flushSync();
    return db;
  }

  all<T = Record<string, unknown>>(query: string, params: SqlValue[] = []): T[] {
    const st = this.sql.prepare(query);
    try {
      st.bind(params);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      return out;
    } finally {
      st.free();
    }
  }

  get<T = Record<string, unknown>>(query: string, params: SqlValue[] = []): T | undefined {
    return this.all<T>(query, params)[0];
  }

  run(query: string, params: SqlValue[] = []): { lastId: number; changes: number } {
    this.sql.run(query, params);
    const lastId = (this.sql.exec('SELECT last_insert_rowid()')[0]?.values[0][0] as number) ?? 0;
    const changes = this.sql.getRowsModified();
    this.markDirty();
    return { lastId, changes };
  }

  exec(query: string) {
    this.sql.exec(query);
    this.markDirty();
  }

  tx<T>(fn: () => T): T {
    if (this.inTx > 0) return fn();
    this.inTx++;
    this.sql.exec('BEGIN');
    try {
      const r = fn();
      this.sql.exec('COMMIT');
      return r;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    } finally {
      this.inTx--;
      this.markDirty();
    }
  }

  private markDirty() {
    this.dirty = true;
    if (this.inTx > 0) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flushSync(), 250);
  }

  /** Atomic save: write tmp -> fsync -> keep previous as .prev -> rename tmp into place. */
  flushSync() {
    if (!this.open) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const data = this.sql.export();
    // export() resets foreign_keys pragma in sql.js
    this.sql.exec('PRAGMA foreign_keys = ON');
    const tmp = this.file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try {
      fs.writeSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (fs.existsSync(this.file)) {
      try {
        fs.copyFileSync(this.file, this.file + '.prev');
      } catch {
        /* ignore */
      }
    }
    fs.renameSync(tmp, this.file);
    this.dirty = false;
  }

  exportBytes(): Uint8Array {
    const data = this.sql.export();
    this.sql.exec('PRAGMA foreign_keys = ON');
    return data;
  }

  isDirty() {
    return this.dirty;
  }

  private open = true;
  isOpen() {
    return this.open;
  }

  close() {
    if (!this.open) return;
    this.flushSync();
    this.sql.close();
    this.open = false;
  }

  userVersion(): number {
    return (this.sql.exec('PRAGMA user_version')[0]?.values[0][0] as number) ?? 0;
  }
  setUserVersion(v: number) {
    this.sql.exec(`PRAGMA user_version = ${v}`);
  }
}

const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name_vi TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '',
    sort INTEGER NOT NULL DEFAULT 0, builtin INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '',
    file_path TEXT NOT NULL, original_path TEXT NOT NULL DEFAULT '', original_name TEXT NOT NULL DEFAULT '',
    duration REAL NOT NULL DEFAULT 0, style_group TEXT NOT NULL DEFAULT '', sub_style TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT '', bpm REAL, license_note TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
  CREATE TABLE IF NOT EXISTS track_categories (
    track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    PRIMARY KEY (track_id, category_id));
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, client TEXT NOT NULL DEFAULT '',
    event_date TEXT NOT NULL DEFAULT '', venue TEXT NOT NULL DEFAULT '', tech_lead TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
  CREATE TABLE IF NOT EXISTS cues (
    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sort INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', performer TEXT NOT NULL DEFAULT '',
    cue_type TEXT NOT NULL DEFAULT '', file_path TEXT NOT NULL DEFAULT '', source_path TEXT NOT NULL DEFAULT '',
    original_name TEXT NOT NULL DEFAULT '', duration REAL NOT NULL DEFAULT 0, volume REAL NOT NULL DEFAULT 1,
    start_at REAL NOT NULL DEFAULT 0, end_at REAL, fade_in REAL NOT NULL DEFAULT 0, fade_out REAL NOT NULL DEFAULT 0,
    loop INTEGER NOT NULL DEFAULT 0, after_end TEXT NOT NULL DEFAULT 'stop', status TEXT NOT NULL DEFAULT 'ready',
    tech_note TEXT NOT NULL DEFAULT '', director_note TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '',
    deck TEXT NOT NULL DEFAULT 'A', cue_points TEXT NOT NULL DEFAULT '[]', needs_conversion INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS idx_cues_project ON cues(project_id, sort);
  CREATE TABLE IF NOT EXISTS sb_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    sort INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sb_pads (
    id INTEGER PRIMARY KEY AUTOINCREMENT, page_id INTEGER NOT NULL REFERENCES sb_pages(id) ON DELETE CASCADE,
    idx INTEGER NOT NULL, label TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#334155',
    file_path TEXT NOT NULL DEFAULT '', hotkey TEXT NOT NULL DEFAULT '', volume REAL NOT NULL DEFAULT 1,
    mode TEXT NOT NULL DEFAULT 'once', overlap TEXT NOT NULL DEFAULT 'overlay', duck INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, played_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    project_id INTEGER, project_name TEXT NOT NULL DEFAULT '', deck TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '', file_path TEXT NOT NULL DEFAULT '', action TEXT NOT NULL DEFAULT 'play');
  CREATE TABLE IF NOT EXISTS file_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, owner_type TEXT NOT NULL, owner_id INTEGER NOT NULL, path TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
  CREATE TABLE IF NOT EXISTS media_cache (
    path TEXT PRIMARY KEY, mtime REAL NOT NULL, size INTEGER NOT NULL, info TEXT, loudness TEXT);
  `,
  // v2 (app 1.1.0): built-in/user library, stable track ids, favorites, duplicate detection, templates
  `
  ALTER TABLE tracks ADD COLUMN uid TEXT;
  ALTER TABLE tracks ADD COLUMN source TEXT NOT NULL DEFAULT 'user';
  ALTER TABLE tracks ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tracks ADD COLUMN sort INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tracks ADD COLUMN hash TEXT NOT NULL DEFAULT '';
  UPDATE tracks SET uid = 'user-' || lower(hex(randomblob(10))) WHERE uid IS NULL;
  UPDATE tracks SET sort = id;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_uid ON tracks(uid);
  CREATE INDEX IF NOT EXISTS idx_tracks_hash ON tracks(hash);
  ALTER TABLE cues ADD COLUMN track_uid TEXT;
  ALTER TABLE categories ADD COLUMN key TEXT;
  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, key TEXT, sort INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
  CREATE TABLE IF NOT EXISTS template_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
    sort INTEGER NOT NULL DEFAULT 0, track_uid TEXT, title TEXT NOT NULL DEFAULT '', cue_type TEXT NOT NULL DEFAULT '',
    tech_note TEXT NOT NULL DEFAULT '');
  `,
];

function migrate(db: Db) {
  const v = db.userVersion();
  for (let i = v; i < MIGRATIONS.length; i++) {
    db.tx(() => {
      db.exec(MIGRATIONS[i]);
      db.setUserVersion(i + 1);
    });
  }
}
