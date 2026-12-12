import fs from 'node:fs';
import type { CheckItem, LoudnessReport } from '../shared/types';
import { analyzeLoudness } from './ffmpeg';
import type { Store } from './store';
import { listBackups } from './backup';

export function diskFree(dir: string) {
  try {
    const s = fs.statfsSync(dir);
    return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return { free: -1, total: -1 };
  }
}

export async function loudnessCached(store: Store, p: string): Promise<LoudnessReport> {
  const c = store.getCache(p);
  if (c?.loudness) return c.loudness as LoudnessReport;
  const r = await analyzeLoudness(p);
  store.setCache(p, 'loudness', r);
  return r;
}

/** File-side part of the PRE-SHOW CHECK. Device and volume checks are added by the renderer. */
export async function preshowFiles(store: Store, projectId: number): Promise<CheckItem[]> {
  const out: CheckItem[] = [];
  const all = store.listCues(projectId);
  const cues = all.filter((c) => c.status !== 'cancelled');
  const label = (i: number, t: string) => `${String(i + 1).padStart(2, '0')}. ${t}`;
  const loud: { idx: number; title: string; lufs: number }[] = [];
  let okFiles = 0;

  for (const [i, c] of cues.entries()) {
    const name = label(all.indexOf(c), c.title || c.original_name);
    if (c.needs_conversion) {
      out.push({ level: 'error', key: 'video', title: name, detail: 'File video/định dạng chưa được chuyển đổi sang âm thanh' });
      continue;
    }
    if (!c.file_path) {
      out.push({ level: 'warn', key: 'nofile', title: name, detail: 'Tiết mục chưa có file nhạc' });
      continue;
    }
    if (!fs.existsSync(c.file_path)) {
      out.push({ level: 'error', key: 'missing', title: name, detail: 'Thiếu file: ' + c.file_path });
      continue;
    }
    if (!store.isInMediaDir(c.file_path) && !c.file_path.startsWith(store.dirs.sfxDir)) {
      out.push({ level: 'warn', key: 'external', title: name, detail: 'File nằm ngoài thư mục dữ liệu (USB/Desktop…): ' + c.file_path });
    }
    try {
      const r = await loudnessCached(store, c.file_path);
      okFiles++;
      if (r.integratedLufs != null) loud.push({ idx: i, title: name, lufs: r.integratedLufs });
      if (r.clipping) out.push({ level: 'warn', key: 'clip', title: name, detail: `Có dấu hiệu méo tiếng (clipping), đỉnh ${r.peakDb?.toFixed(1)} dBFS` });
      if (r.integratedLufs != null && r.integratedLufs < -35) out.push({ level: 'warn', key: 'quiet', title: name, detail: `Âm lượng rất nhỏ (${r.integratedLufs.toFixed(1)} LUFS)` });
    } catch (e: any) {
      out.push({ level: 'error', key: 'decode', title: name, detail: 'Không giải mã/phát được: ' + e.message });
    }
  }
  if (loud.length >= 3) {
    const sorted = [...loud].map((x) => x.lufs).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    for (const l of loud) {
      if (Math.abs(l.lufs - median) > 8) {
        out.push({
          level: 'warn', key: 'loudness', title: l.title,
          detail: `Âm lượng chênh ${(l.lufs - median > 0 ? '+' : '') + (l.lufs - median).toFixed(1)} LU so với các bài khác (${l.lufs.toFixed(1)} LUFS) — cân nhắc chỉnh âm lượng hoặc chuẩn hóa`,
        });
      }
    }
  }
  if (cues.length) out.push({ level: okFiles ? 'ok' : 'warn', key: 'files', title: 'File nhạc', detail: `${okFiles}/${cues.length} tiết mục có file phát được` });
  else out.push({ level: 'warn', key: 'empty', title: 'Danh sách tiết mục', detail: 'Dự án chưa có tiết mục nào' });

  // soundboard
  const pages = store.listPages(projectId);
  let padMissing = 0;
  for (const pg of pages) for (const pad of store.listPads(pg.id)) if (pad.file_path && !fs.existsSync(pad.file_path)) padMissing++;
  out.push(padMissing
    ? { level: 'warn', key: 'pads', title: 'Soundboard', detail: `${padMissing} nút hiệu ứng bị thiếu file` }
    : { level: 'ok', key: 'pads', title: 'Soundboard', detail: 'Các nút hiệu ứng có file đầy đủ' });

  // storage
  const d = diskFree(store.dirs.mediaDir);
  if (d.free >= 0) {
    const gb = d.free / 1024 ** 3;
    out.push({
      level: gb < 0.5 ? 'error' : gb < 2 ? 'warn' : 'ok', key: 'disk', title: 'Dung lượng lưu trữ',
      detail: `Còn trống ${gb.toFixed(1)} GB`,
    });
  }

  // backup
  const b = listBackups(store.dirs.backupDir)[0];
  if (!b) out.push({ level: 'warn', key: 'backup', title: 'Sao lưu', detail: 'Chưa có bản sao lưu nào. Vào Cài đặt → Sao lưu.' });
  else {
    const hours = (Date.now() - new Date(b.created_at).getTime()) / 3.6e6;
    out.push({
      level: hours > 24 ? 'warn' : 'ok', key: 'backup', title: 'Sao lưu',
      detail: `Bản sao lưu gần nhất: ${new Date(b.created_at).toLocaleString('vi-VN')}`,
    });
  }
  return out;
}
