import fs from 'node:fs';
import path from 'node:path';
import yazl from 'yazl';
import yauzl from 'yauzl';
import type { Category, LibraryImportResult, LibraryPackInfo, MusicTemplate, Track } from '../shared/types';
import { hashFile, newUid, uniquePath, type Store } from './store';

/**
 * Library pack (.kealib): a zip with manifest.json + media/. Used for
 *  - "Sao lưu thư viện" (backup of the user's library),
 *  - "Gói cập nhật thư viện" (sharing new music to other machines),
 * Imports are additive: a track whose uid or audio hash already exists is skipped, so importing twice never duplicates.
 */
const FORMAT = 'kimchi-event-audio-pro-library';

interface PackTrack {
  uid: string; title: string; artist: string; style_group: string; sub_style: string; country: string; mood: string;
  bpm: number | null; license_note: string; notes: string; original_name: string; duration: number; favorite: number;
  hash: string; categories: { key: string | null; name_vi: string; name_en: string }[]; file: string | null;
}
interface PackManifest {
  format: string;
  version: 1;
  exported_at: string;
  tracks: PackTrack[];
  templates: { name: string; key: string | null; items: MusicTemplate['items'] }[];
}

export async function exportLibraryPack(
  store: Store, dest: string, opts: { trackIds?: number[]; includeBuiltinFiles?: boolean; includeTemplates?: boolean },
): Promise<LibraryPackInfo> {
  await store.ensureHashes();
  const cats = new Map(store.listCategories().map((c) => [c.id, c] as [number, Category]));
  let tracks = store.listTracks();
  if (opts.trackIds?.length) tracks = tracks.filter((t) => opts.trackIds!.includes(t.id));
  const zip = new yazl.ZipFile();
  let bytes = 0;
  const out: PackTrack[] = [];
  tracks.forEach((t: Track, i) => {
    const withFile = fs.existsSync(t.file_path) && (t.source === 'user' || opts.includeBuiltinFiles);
    const file = withFile ? `media/${String(i + 1).padStart(4, '0')}${path.extname(t.file_path)}` : null;
    if (file) {
      zip.addFile(t.file_path, file, { compress: false });
      bytes += fs.statSync(t.file_path).size;
    }
    out.push({
      uid: t.uid, title: t.title, artist: t.artist, style_group: t.style_group, sub_style: t.sub_style, country: t.country,
      mood: t.mood, bpm: t.bpm, license_note: t.license_note, notes: t.notes, original_name: t.original_name,
      duration: t.duration, favorite: t.favorite, hash: t.hash,
      categories: t.category_ids.map((id) => cats.get(id)).filter(Boolean).map((c) => ({ key: c!.key, name_vi: c!.name_vi, name_en: c!.name_en })),
      file,
    });
  });
  const manifest: PackManifest = {
    format: FORMAT, version: 1, exported_at: new Date().toISOString(), tracks: out,
    templates: opts.includeTemplates === false ? [] : store.listTemplates().map((tp) => ({ name: tp.name, key: tp.key, items: tp.items })),
  };
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'manifest.json');
  zip.end();
  const tmp = dest + '.part';
  await new Promise<void>((resolve, reject) => {
    const ws = fs.createWriteStream(tmp);
    zip.outputStream.pipe(ws).on('close', () => resolve()).on('error', reject);
    zip.outputStream.on('error', reject);
  });
  fs.renameSync(tmp, dest);
  return { tracks: out.length, bytes };
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: false }, (err, z) => (err || !z ? reject(err ?? new Error('zip')) : resolve(z))),
  );
}
function readEntries(zip: yauzl.ZipFile): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const list: yauzl.Entry[] = [];
    zip.on('entry', (e: yauzl.Entry) => {
      list.push(e);
      zip.readEntry();
    });
    zip.on('end', () => resolve(list));
    zip.on('error', reject);
    zip.readEntry();
  });
}
function streamOf(zip: yauzl.ZipFile, e: yauzl.Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => zip.openReadStream(e, (err, s) => (err || !s ? reject(err ?? new Error('zip')) : resolve(s))));
}

export async function importLibraryPack(store: Store, file: string): Promise<LibraryImportResult & { templates: number }> {
  const zip = await openZip(file);
  const res: LibraryImportResult & { templates: number } = { added: 0, duplicates: [], errors: [], converting: 0, templates: 0 };
  try {
    const entries = await readEntries(zip);
    const me = entries.find((e) => e.fileName === 'manifest.json');
    if (!me) throw new Error('File không phải gói thư viện Kimchi Event Audio Pro');
    const chunks: Buffer[] = [];
    for await (const c of await streamOf(zip, me)) chunks.push(c as Buffer);
    const m = JSON.parse(Buffer.concat(chunks).toString('utf8')) as PackManifest;
    if (m.format !== FORMAT) throw new Error('Định dạng gói thư viện không hợp lệ');
    await store.ensureHashes();
    const byName = new Map(entries.map((e) => [e.fileName, e]));

    const catId = (c: PackTrack['categories'][number]): number => {
      const ex = (c.key ? store.categoryByKey(c.key) : null) ?? store.listCategories().find((x) => x.name_vi === c.name_vi);
      return ex ? ex.id : store.createCategory(c.name_vi, c.name_en).id;
    };

    for (const t of m.tracks) {
      try {
        const sameUid = store.getTrackByUid(t.uid);
        if (sameUid) {
          res.duplicates.push({ file: t.title, existing: sameUid.title });
          continue;
        }
        const sameHash = t.hash ? store.findTrackByHash(t.hash) : null;
        if (sameHash) {
          res.duplicates.push({ file: t.title, existing: sameHash.title });
          continue;
        }
        const entry = t.file ? byName.get(t.file) : undefined;
        if (!entry) {
          res.errors.push({ file: t.title, error: 'Gói không chứa file âm thanh của bài này' });
          continue;
        }
        const base = (t.original_name || t.title).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 150);
        const dest = uniquePath(store.dirs.mediaDir, path.extname(base) ? base : base + path.extname(t.file!));
        const s = await streamOf(zip, entry);
        await new Promise<void>((resolve, reject) => {
          const ws = fs.createWriteStream(dest);
          s.pipe(ws).on('close', () => resolve()).on('error', reject);
          s.on('error', reject);
        });
        const hash = await hashFile(dest);
        if (t.hash && hash !== t.hash) {
          fs.rmSync(dest, { force: true });
          res.errors.push({ file: t.title, error: 'File trong gói bị hỏng (mã hash không khớp)' });
          continue;
        }
        store.insertTrack({
          uid: t.uid || newUid(), source: 'user', title: t.title, artist: t.artist ?? '', file_path: dest,
          original_name: t.original_name ?? '', original_path: '', duration: t.duration ?? 0,
          style_group: (t.style_group === 'modern' || t.style_group === 'traditional') ? t.style_group : '',
          sub_style: t.sub_style ?? '', country: t.country ?? '', mood: t.mood ?? '', bpm: t.bpm ?? null,
          license_note: t.license_note ?? '', notes: t.notes ?? '', favorite: t.favorite ? 1 : 0, hash,
        }, (t.categories ?? []).map(catId));
        res.added++;
      } catch (e: any) {
        res.errors.push({ file: t.title, error: e.message });
      }
    }
    const names = new Set(store.listTemplates().map((x) => x.name));
    const keys = new Set(store.listTemplates().map((x) => x.key).filter(Boolean));
    for (const tp of m.templates ?? []) {
      if (names.has(tp.name) || (tp.key && keys.has(tp.key))) continue;
      store.createTemplate(tp.name, tp.items, tp.key);
      res.templates++;
    }
    return res;
  } finally {
    zip.close();
  }
}
