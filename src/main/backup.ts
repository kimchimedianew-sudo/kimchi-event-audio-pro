import fs from 'node:fs';
import path from 'node:path';
import type { BackupInfo } from '../shared/types';
import type { Db } from './db';

const KEEP = 30;

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function listBackups(dir: string): BackupInfo[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.sqlite'))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { file: path.join(dir, f), name: f, size: st.size, created_at: st.mtime.toISOString() };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Snapshot of the database (projects, cue lists, library, soundboard, settings). Audio files stay in the media folder. */
export function createBackup(db: Db, dir: string, label = 'manual'): BackupInfo {
  fs.mkdirSync(dir, { recursive: true });
  const name = `kimchi-${stamp()}-${label.replace(/[^a-z0-9-]/gi, '')}.sqlite`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, db.exportBytes());
  // rotate old automatic backups
  const autos = listBackups(dir).filter((b) => b.name.includes('-auto'));
  for (const b of autos.slice(KEEP)) fs.rmSync(b.file, { force: true });
  const st = fs.statSync(file);
  return { file, name, size: st.size, created_at: st.mtime.toISOString() };
}

/** Replaces the live DB file with a backup. The current DB is first saved as another backup. Caller must relaunch. */
export function restoreBackup(db: Db, dir: string, file: string) {
  if (!fs.existsSync(file)) throw new Error('Không tìm thấy file sao lưu');
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, head, 0, 16, 0);
  fs.closeSync(fd);
  if (!head.toString('latin1').startsWith('SQLite format 3')) throw new Error('File sao lưu không hợp lệ');
  createBackup(db, dir, 'before-restore');
  db.close();
  fs.copyFileSync(file, db.file + '.restore');
  fs.renameSync(db.file + '.restore', db.file);
  fs.rmSync(db.file + '.prev', { force: true });
}
