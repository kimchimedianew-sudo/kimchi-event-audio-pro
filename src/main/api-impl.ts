import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { KeaApi } from '../shared/api';
import type { AppInfo, Cue, ImportResult, Peaks, RecoveryState, Track } from '../shared/types';
import { extOf, isMediaPath, needsConversion } from '../shared/defaults';
import type { Store } from './store';
import type { JobQueue } from './jobs';
import { computePeaks, ffmpegStatus, probe, processAudio } from './ffmpeg';
import { exportCueSheet, importCueSheet } from './sheet';
import { exportPackage, importPackage } from './pack';
import { exportLibraryPack, importLibraryPack } from './libpack';
import { hashFile } from './store';
import { AUDIO_EXT, VIDEO_EXT } from '../shared/defaults';
import { createBackup, listBackups, restoreBackup } from './backup';
import { diskFree, loudnessCached, preshowFiles } from './preshow';

export interface ImplDeps {
  store: Store;
  jobs: JobQueue;
  appInfo: () => Omit<AppInfo, 'ffmpeg'>;
  dialogs: {
    pickFiles: KeaApi['pickFiles'];
    pickFolder: KeaApi['pickFolder'];
    pickSaveFile: KeaApi['pickSaveFile'];
  };
  showInFolder: (p: string) => void;
  setPreventSleep: (on: boolean) => boolean;
  confirmQuit: () => void;
  relaunch: () => void;
  emitChanged: (what: 'cues' | 'library') => void;
}

async function probeCached(store: Store, p: string) {
  const c = store.getCache(p);
  if (c?.info) return c.info;
  const info = await probe(p);
  if (info.ok) store.setCache(p, 'info', info);
  return info;
}

export function createApi(d: ImplDeps): KeaApi {
  const { store, jobs } = d;
  const settings = () => store.getSettings();
  const baseName = (p: string) => path.basename(p, path.extname(p));

  /** Brings one dropped/picked file into the app; returns either a ready file or a conversion request. */
  async function ingest(src: string): Promise<{ file_path: string; source_path: string; duration: number; title: string; artist: string; convert: boolean; original_name: string }> {
    if (!fs.existsSync(src)) throw new Error('Không tìm thấy file');
    if (!isMediaPath(src)) throw new Error('Định dạng không hỗ trợ: .' + extOf(src));
    const info = await probe(src);
    if (!info.ok) throw new Error('File bị lỗi hoặc không đọc được: ' + (info.error ?? ''));
    if (!info.hasAudio) throw new Error('File không có âm thanh');
    const original_name = path.basename(src);
    const title = info.title || baseName(src);
    if (info.hasVideo || needsConversion(src)) {
      // videos/AIFF are converted from their original location straight into the media folder
      return { file_path: '', source_path: src, duration: info.duration, title, artist: info.artist, convert: true, original_name };
    }
    const file_path = await store.ingestFile(src, settings().copyOnImport);
    return { file_path, source_path: '', duration: info.duration, title, artist: info.artist, convert: false, original_name };
  }

  const api: KeaApi = {
    // ------------------------------------------------------------ app
    async getAppInfo() {
      return { ...d.appInfo(), ffmpeg: ffmpegStatus() };
    },
    async getSettings() {
      return settings();
    },
    async saveSettings(patch) {
      return store.saveSettings(patch);
    },
    async setRecovery(state: RecoveryState | null) {
      store.setMeta('recovery', state ? JSON.stringify(state) : null);
    },
    async setPreventSleep(on) {
      return d.setPreventSleep(on);
    },
    async showInFolder(p) {
      d.showInFolder(p);
    },
    async confirmQuit() {
      d.confirmQuit();
    },
    async diskFree(dir) {
      return diskFree(dir || store.dirs.mediaDir);
    },

    // ------------------------------------------------------------ dialogs
    pickFiles: (o) => d.dialogs.pickFiles(o),
    pickFolder: () => d.dialogs.pickFolder(),
    pickSaveFile: (n, f) => d.dialogs.pickSaveFile(n, f),

    // ------------------------------------------------------------ library
    async listCategories() {
      return store.listCategories();
    },
    async createCategory(vi, en) {
      if (!vi?.trim()) throw new Error('Tên danh mục không được để trống');
      return store.createCategory(vi, en);
    },
    async updateCategory(id, patch) {
      store.updateCategory(id, patch);
    },
    async deleteCategory(id) {
      store.deleteCategory(id);
    },
    async reorderCategories(ids) {
      store.reorderCategories(ids);
    },
    async listTracks() {
      return store.listTracks();
    },
    async importTracks(paths, categoryIds, styleGroup) {
      const res: ImportResult<Track> = { items: [], errors: [], duplicates: [] };
      const s = settings();
      await store.ensureHashes();
      for (const p of paths) {
        try {
          if (fs.existsSync(p) && fs.statSync(p).isFile()) {
            // same audio already in the library (built-in or imported before): never store it twice
            const dup = store.findTrackByHash(await hashFile(p));
            if (dup) {
              res.duplicates!.push({ file: path.basename(p), existing: dup.title });
              continue;
            }
          }
          const r = await ingest(p);
          if (r.convert) {
            if (!s.autoConvertVideo) throw new Error('File video/định dạng cần chuyển đổi — dùng mục Chuyển đổi file');
            jobs.enqueue([{ input: r.source_path, format: s.convertFormat, addToLibrary: true, categoryIds }]);
            continue;
          }
          res.items.push(store.insertTrack({
            title: r.title, artist: r.artist, file_path: r.file_path, original_path: p, original_name: r.original_name,
            duration: r.duration, style_group: styleGroup, hash: await hashFile(r.file_path),
          }, categoryIds));
        } catch (e: any) {
          res.errors.push({ file: path.basename(p), error: e.message });
        }
      }
      return res;
    },
    async updateTrack(id, patch) {
      return store.updateTrack(id, patch);
    },
    async deleteTracks(ids, deleteFiles) {
      store.deleteTracks(ids, deleteFiles);
    },
    async reorderTracks(ids) {
      store.reorderTracks(ids);
    },
    async importTrackFolder(dir, categoryIds, styleGroup) {
      const exts = new Set([...AUDIO_EXT, ...VIDEO_EXT]);
      const files: string[] = [];
      const walk = (d: string, depth: number) => {
        if (depth > 8) return;
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (e.name.startsWith('.')) continue;
          const p = path.join(d, e.name);
          if (e.isDirectory()) walk(p, depth + 1);
          else if (e.isFile() && exts.has(extOf(p))) files.push(p);
        }
      };
      walk(dir, 0);
      files.sort((a, b) => a.localeCompare(b, 'vi'));
      const r = await api.importTracks(files, categoryIds, styleGroup);
      return { added: r.items.length, duplicates: r.duplicates ?? [], errors: r.errors, converting: files.length - r.items.length - r.errors.length - (r.duplicates?.length ?? 0) };
    },
    async exportLibraryPack(dest, opts) {
      return exportLibraryPack(store, dest, opts);
    },
    async importLibraryPack(file) {
      return importLibraryPack(store, file);
    },

    // ------------------------------------------------------------ templates
    async listTemplates() {
      return store.listTemplates();
    },
    async createTemplate(name, items) {
      return store.createTemplate(name, items);
    },
    async renameTemplate(id, name) {
      store.renameTemplate(id, name);
    },
    async setTemplateItems(id, items) {
      store.setTemplateItems(id, items);
    },
    async deleteTemplate(id) {
      store.deleteTemplate(id);
    },
    async templateFromProject(pid, name) {
      return store.templateFromProject(pid, name);
    },
    async applyTemplate(pid, tid, after) {
      return store.applyTemplate(pid, tid, after);
    },

    // ------------------------------------------------------------ projects
    async listProjects() {
      return store.listProjects();
    },
    async getProject(id) {
      return store.getProject(id);
    },
    async createProject(data) {
      return store.createProject(data);
    },
    async updateProject(id, patch) {
      return store.updateProject(id, patch);
    },
    async deleteProject(id) {
      store.deleteProject(id);
    },
    async duplicateProject(id, name) {
      return store.duplicateProject(id, name);
    },
    async exportPackage(id, dest) {
      return exportPackage(store, id, dest);
    },
    async importPackage(file) {
      return importPackage(store, file);
    },

    // ------------------------------------------------------------ cues
    async listCues(pid) {
      return store.listCues(pid);
    },
    async addCuesFromFiles(pid, paths, afterCueId) {
      const res: ImportResult<Cue> = { items: [], errors: [] };
      const s = settings();
      let after = afterCueId;
      for (const p of paths) {
        try {
          const r = await ingest(p);
          const c = store.insertCue({
            project_id: pid, title: r.title, file_path: r.file_path, source_path: r.source_path, original_name: r.original_name,
            duration: r.duration, needs_conversion: r.convert ? 1 : 0, fade_in: s.defaultFadeIn, fade_out: s.defaultFadeOut,
          }, after);
          after = c.id;
          res.items.push(c);
          if (r.convert && s.autoConvertVideo) jobs.enqueue([{ input: r.source_path, format: s.convertFormat, replaceCueId: c.id }]);
        } catch (e: any) {
          res.errors.push({ file: path.basename(p), error: e.message });
        }
      }
      return res;
    },
    async addCuesFromTracks(pid, trackIds, afterCueId) {
      const out: Cue[] = [];
      let after = afterCueId;
      for (const tid of trackIds) {
        const t = store.getTrack(tid);
        if (!t) continue;
        const c = store.insertCue({
          project_id: pid, title: t.title, file_path: t.file_path, original_name: t.original_name, duration: t.duration,
          cue_type: '', tech_note: '', track_uid: t.uid,
        }, after);
        after = c.id;
        out.push(c);
      }
      return out;
    },
    async addEmptyCue(pid, afterCueId) {
      return store.insertCue({ project_id: pid, title: 'Tiết mục mới' }, afterCueId);
    },
    async updateCue(id, patch) {
      return store.updateCue(id, patch);
    },
    async deleteCues(ids) {
      store.deleteCues(ids);
    },
    async duplicateCue(id) {
      return store.duplicateCue(id);
    },
    async reorderCues(pid, ids) {
      store.reorderCues(pid, ids);
    },
    async replaceCueFile(id, p) {
      const c = store.getCue(id);
      if (!c) throw new Error('Không tìm thấy tiết mục');
      const r = await ingest(p);
      const s = settings();
      const clampEnd = c.end_at != null && c.end_at < r.duration ? c.end_at : null;
      const upd = store.updateCue(id, {
        file_path: r.file_path, source_path: r.source_path, original_name: r.original_name, duration: r.duration,
        needs_conversion: r.convert ? 1 : 0, end_at: clampEnd, start_at: c.start_at < r.duration ? c.start_at : 0,
        cue_points: c.cue_points.filter((x) => x.time < r.duration),
      });
      if (r.convert && s.autoConvertVideo) jobs.enqueue([{ input: r.source_path, format: s.convertFormat, replaceCueId: id }]);
      return upd;
    },
    async renameCueFile(id, name) {
      return store.renameCueFile(id, name);
    },
    async importCueSheet(pid, file) {
      return importCueSheet(store, pid, file, settings().copyOnImport);
    },
    async exportCueSheet(pid, file) {
      await exportCueSheet(store, pid, file);
    },

    // ------------------------------------------------------------ soundboard
    async listPages(pid) {
      return store.listPages(pid);
    },
    async createPage(name, pid) {
      return store.createPage(name, pid);
    },
    async updatePage(id, patch) {
      store.updatePage(id, patch);
    },
    async deletePage(id) {
      store.deletePage(id);
    },
    async listPads(pageId) {
      return store.listPads(pageId);
    },
    async getPad(id) {
      return store.getPad(id);
    },
    async updatePad(id, patch) {
      return store.updatePad(id, patch);
    },
    async assignPadFile(id, p) {
      const r = await ingest(p);
      if (r.convert) throw new Error('Hãy chuyển đổi file này sang MP3/WAV trước (mục Chuyển đổi file)');
      const pad = store.getPad(id);
      return store.updatePad(id, { file_path: r.file_path, label: pad?.label || r.title });
    },

    // ------------------------------------------------------------ history
    async addHistory(e) {
      store.addHistory(e);
    },
    async listHistory(limit, pid) {
      return store.listHistory(limit, pid);
    },
    async clearHistory() {
      store.clearHistory();
    },
    async exportHistory(file, pid) {
      const rows = store.listHistory(100000, pid);
      const esc = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const csv = ['Thời điểm,Dự án,Deck,Bài/Tiết mục,Hành động,File', ...rows.reverse().map((r) =>
        [r.played_at, r.project_name, r.deck, r.title, r.action, r.file_path].map(esc).join(','))].join('\r\n');
      fs.writeFileSync(file, '﻿' + csv, 'utf8');
    },

    // ------------------------------------------------------------ media
    async probe(p) {
      return probeCached(store, p);
    },
    async getPeaks(p) {
      if (!p || !fs.existsSync(p)) return null;
      const st = fs.statSync(p);
      const key = crypto.createHash('sha1').update(`${p}|${st.size}|${st.mtimeMs}`).digest('hex');
      const cacheFile = path.join(store.dirs.cacheDir, `peaks-${key}.json`);
      if (fs.existsSync(cacheFile)) {
        try {
          return JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as Peaks;
        } catch {
          /* regenerate */
        }
      }
      const peaks = await computePeaks(p, 50);
      fs.writeFileSync(cacheFile, JSON.stringify(peaks));
      return peaks;
    },
    async analyze(p) {
      return loudnessCached(store, p);
    },
    async processPreview(p, opts) {
      const ext = extOf(p) === 'mp3' ? '.mp3' : '.wav';
      const out = path.join(store.dirs.tmpDir, `preview-${Date.now()}${ext}`);
      await processAudio(p, out, opts);
      return out;
    },
    async processApply(ownerType, ownerId, tmpPath, note) {
      if (!tmpPath.startsWith(store.dirs.tmpDir) || !fs.existsSync(tmpPath)) throw new Error('Bản xử lý không còn tồn tại, hãy tạo lại');
      const cur = store.ownerPath(ownerType, ownerId);
      const base = baseName(cur).replace(/_edit\d+$/, '');
      let n = store.listVersions(ownerType, ownerId).length + 1;
      let dest = path.join(store.dirs.mediaDir, `${base}_edit${n}${path.extname(tmpPath)}`);
      while (fs.existsSync(dest)) dest = path.join(store.dirs.mediaDir, `${base}_edit${++n}${path.extname(tmpPath)}`);
      fs.renameSync(tmpPath, dest);
      const info = await probe(dest);
      store.pushVersion(ownerType, ownerId, dest, note, info.duration);
      return dest;
    },
    async undoVersion(ownerType, ownerId) {
      const durations = new Map<string, number>();
      const cur = store.ownerPath(ownerType, ownerId);
      const prevVersions = store.listVersions(ownerType, ownerId);
      const target = prevVersions[prevVersions.length - 1]?.path;
      if (target) durations.set(target, (await probe(target)).duration);
      const restored = store.popVersion(ownerType, ownerId, (p) => durations.get(p) ?? 0);
      // the undone edit file is kept on disk until it is no longer referenced anywhere
      if (restored && store.isInMediaDir(cur) && store.isFileUnreferenced(cur)) fs.rmSync(cur, { force: true });
      return restored;
    },
    async listVersions(ownerType, ownerId) {
      return store.listVersions(ownerType, ownerId);
    },
    async fileExists(p) {
      return !!p && fs.existsSync(p);
    },

    // ------------------------------------------------------------ conversion
    async enqueueConvert(items) {
      return jobs.enqueue(items);
    },
    async listJobs() {
      return jobs.jobs;
    },
    async cancelJob(id) {
      jobs.cancel(id);
    },
    async clearFinishedJobs() {
      jobs.clearFinished();
    },

    // ------------------------------------------------------------ backup
    async listBackups() {
      return listBackups(store.dirs.backupDir);
    },
    async createBackup(label) {
      store.db.flushSync();
      return createBackup(store.db, store.dirs.backupDir, label || 'manual');
    },
    async restoreBackup(file) {
      restoreBackup(store.db, store.dirs.backupDir, file);
      d.relaunch();
    },

    // ------------------------------------------------------------ pre-show
    async preshowFiles(pid) {
      return preshowFiles(store, pid);
    },
  };
  return api;
}
