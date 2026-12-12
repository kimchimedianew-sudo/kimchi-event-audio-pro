import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type { Cue, CueStatus, ImportResult } from '../shared/types';
import { formatTime, needsConversion, pad2, parseTime } from '../shared/defaults';
import type { Store } from './store';
import { probe } from './ffmpeg';

export const SHEET_HEADERS = [
  'STT', 'Tên tiết mục', 'Người biểu diễn / Bộ phận', 'Loại tiết mục', 'Tên file gốc', 'Thời lượng',
  'Âm lượng (%)', 'Bắt đầu', 'Kết thúc', 'Trạng thái', 'Ghi chú kỹ thuật', 'Lệnh đạo diễn', 'Deck', 'Màu',
];

const STATUS_VI: Record<CueStatus, string> = { ready: 'Sẵn sàng', played: 'Đã chạy', cancelled: 'Đã hủy', postponed: 'Tạm hoãn' };

export function normalizeKey(s: string) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const FIELD_ALIASES: Record<string, string[]> = {
  title: ['ten tiet muc', 'tiet muc', 'title', 'ten bai', 'ten bai hat', 'name'],
  performer: ['nguoi bieu dien bo phan', 'nguoi bieu dien', 'bo phan', 'performer', 'don vi'],
  cue_type: ['loai tiet muc', 'loai', 'type'],
  file: ['ten file goc', 'ten file', 'file', 'filename', 'file name'],
  volume: ['am luong', 'am luong', 'volume'],
  start_at: ['bat dau', 'diem bat dau', 'start', 'thoi diem bat dau'],
  end_at: ['ket thuc', 'diem ket thuc', 'end', 'thoi diem ket thuc'],
  status: ['trang thai', 'status'],
  tech_note: ['ghi chu ky thuat', 'ghi chu', 'note', 'notes', 'tech note'],
  director_note: ['lenh dao dien', 'ghi chu dao dien', 'director', 'director note'],
  deck: ['deck'],
  color: ['mau', 'color'],
};

export function mapHeader(h: string): string | null {
  const k = normalizeKey(h).replace(/\s*\(.*\)$/, '').replace(/ %$/, '');
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (aliases.some((a) => k === a || k.startsWith(a + ' '))) return field;
  }
  return null;
}

export function parseStatus(s: string): CueStatus {
  const k = normalizeKey(s);
  if (/da chay|played|done|xong/.test(k)) return 'played';
  if (/huy|cancel/.test(k)) return 'cancelled';
  if (/hoan|postpone|delay/.test(k)) return 'postponed';
  return 'ready';
}

async function readRows(file: string): Promise<string[][]> {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.csv' || ext === '.txt') {
    let text = fs.readFileSync(file, 'utf8');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const r = Papa.parse<string[]>(text, { skipEmptyLines: true });
    return r.data.map((row) => row.map((c) => String(c ?? '')));
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const v: any = cell.value;
      let s: string;
      if (v == null) s = '';
      else if (typeof v === 'object' && 'richText' in v) s = v.richText.map((x: any) => x.text).join('');
      else if (typeof v === 'object' && 'text' in v) s = String(v.text);
      else if (typeof v === 'object' && 'result' in v) s = String(v.result ?? '');
      else if (v instanceof Date) {
        // Excel stores mm:ss durations as times of day
        s = String(v.getUTCHours() * 3600 + v.getUTCMinutes() * 60 + v.getUTCSeconds());
      } else s = String(v);
      vals[col - 1] = s;
    });
    rows.push(Array.from(vals, (x) => x ?? ''));
  });
  return rows;
}

function findFile(dir: string, name: string): string | null {
  if (!name) return null;
  const direct = path.isAbsolute(name) ? name : path.join(dir, name);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
  const target = name.toLowerCase();
  const scan = (d: string, depth: number): string | null => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const e of entries) if (e.isFile() && e.name.toLowerCase() === target) return path.join(d, e.name);
    if (depth > 0) for (const e of entries) if (e.isDirectory()) {
      const f = scan(path.join(d, e.name), depth - 1);
      if (f) return f;
    }
    return null;
  };
  return scan(dir, 2);
}

export async function importCueSheet(store: Store, projectId: number, file: string, copy: boolean): Promise<ImportResult<Cue>> {
  const rows = await readRows(file);
  const result: ImportResult<Cue> = { items: [], errors: [] };
  if (!rows.length) throw new Error('File không có dữ liệu');
  // header row = first row that maps at least the title column
  let headerIdx = rows.findIndex((r) => r.some((c) => mapHeader(c) === 'title'));
  if (headerIdx < 0) throw new Error('Không tìm thấy cột "Tên tiết mục" trong file');
  const fields = rows[headerIdx].map(mapHeader);
  const dir = path.dirname(file);
  for (const r of rows.slice(headerIdx + 1)) {
    const rec: Record<string, string> = {};
    fields.forEach((f, i) => {
      if (f) rec[f] = (r[i] ?? '').trim();
    });
    if (!rec.title && !rec.file) continue;
    try {
      const c: Partial<Cue> & { project_id: number } = {
        project_id: projectId,
        title: rec.title || rec.file || '',
        performer: rec.performer ?? '',
        cue_type: rec.cue_type ?? '',
        tech_note: rec.tech_note ?? '',
        director_note: rec.director_note ?? '',
        status: parseStatus(rec.status ?? ''),
        deck: (rec.deck ?? '').toUpperCase() === 'B' ? 'B' : 'A',
        color: /^#[0-9a-f]{6}$/i.test(rec.color ?? '') ? rec.color : '',
        original_name: rec.file ?? '',
      };
      if (rec.volume) {
        const v = parseFloat(rec.volume.replace('%', '').replace(',', '.'));
        if (isFinite(v)) c.volume = Math.max(0, Math.min(150, v)) / 100;
      }
      const st = parseTime(rec.start_at ?? '');
      if (st != null) c.start_at = st;
      const en = parseTime(rec.end_at ?? '');
      if (en != null && en > 0) c.end_at = en;
      const src = rec.file ? findFile(dir, rec.file) : null;
      if (rec.file && !src) result.errors.push({ file: rec.file, error: 'Không tìm thấy file trong thư mục của bảng tính — tiết mục được tạo nhưng chưa có nhạc' });
      if (src) {
        const p = await store.ingestFile(src, copy);
        const info = await probe(p);
        c.file_path = p;
        c.duration = info.duration;
        c.needs_conversion = needsConversion(p) || info.hasVideo ? 1 : 0;
        if (c.needs_conversion) c.source_path = p;
      }
      result.items.push(store.insertCue(c));
    } catch (e: any) {
      result.errors.push({ file: rec.title || rec.file, error: e.message });
    }
  }
  return result;
}

export function cueRows(cues: Cue[]): (string | number)[][] {
  return cues.map((c, i) => [
    pad2(i + 1), c.title, c.performer, c.cue_type, c.original_name || path.basename(c.file_path || ''),
    formatTime(cueLength(c)), Math.round(c.volume * 100), formatTime(c.start_at), c.end_at != null ? formatTime(c.end_at) : '',
    STATUS_VI[c.status], c.tech_note, c.director_note, c.deck, c.color,
  ]);
}

export function cueLength(c: Cue) {
  const end = c.end_at != null && c.end_at > 0 ? Math.min(c.end_at, c.duration || c.end_at) : c.duration;
  return Math.max(0, end - (c.start_at || 0));
}

export async function exportCueSheet(store: Store, projectId: number, file: string) {
  const p = store.getProject(projectId);
  const cues = store.listCues(projectId);
  const rows = cueRows(cues);
  if (path.extname(file).toLowerCase() === '.csv') {
    const csv = Papa.unparse([SHEET_HEADERS, ...rows]);
    fs.writeFileSync(file, '﻿' + csv, 'utf8'); // BOM so Excel shows Vietnamese correctly
    return;
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KIMCHI EVENT AUDIO PRO';
  const ws = wb.addWorksheet('Tiết mục');
  ws.addRow([`${p?.name ?? ''}`]).font = { bold: true, size: 14 };
  ws.addRow([`Khách hàng: ${p?.client ?? ''}   Ngày: ${p?.event_date ?? ''}   Địa điểm: ${p?.venue ?? ''}   Kỹ thuật: ${p?.tech_lead ?? ''}`]);
  ws.addRow([]);
  const header = ws.addRow(SHEET_HEADERS);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  });
  for (const r of rows) ws.addRow(r);
  const widths = [6, 34, 24, 14, 32, 10, 12, 10, 10, 12, 30, 30, 6, 10];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  await wb.xlsx.writeFile(file);
}
