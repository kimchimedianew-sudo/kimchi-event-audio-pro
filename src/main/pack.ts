import fs from 'node:fs';
import path from 'node:path';
import yazl from 'yazl';
import yauzl from 'yauzl';
import type { Cue, Pad, Project, SoundboardPage } from '../shared/types';
import { hashFile, uniquePath, type Store } from './store';

const FORMAT = 'kimchi-event-audio-pro-package';

interface Manifest {
  format: string;
  version: 1;
  exported_at: string;
  project: Project;
  cues: Cue[];
  pages: { page: SoundboardPage; pads: Pad[] }[];
  files: Record<string, string>; // archive name -> original absolute path at export time
  hashes?: Record<string, string>; // archive name -> SHA-256 (1.1+): lets the importer reuse audio it already has
}

/** Packs a project with every audio file it uses into one .keapack (zip) for moving to a backup computer. */
export async function exportPackage(store: Store, projectId: number, dest: string): Promise<{ files: number; bytes: number }> {
  const project = store.getProject(projectId);
  if (!project) throw new Error('Không tìm thấy dự án');
  const cues = store.listCues(projectId);
  const pages = store.db.all<SoundboardPage>('SELECT * FROM sb_pages WHERE project_id=? ORDER BY sort', [projectId])
    .map((page) => ({ page, pads: store.listPads(page.id) }));
  const files: Record<string, string> = {};
  const byPath = new Map<string, string>();
  const add = (p: string) => {
    if (!p || byPath.has(p) || !fs.existsSync(p)) return;
    const name = `media/${String(byPath.size + 1).padStart(3, '0')}_${path.basename(p)}`;
    byPath.set(p, name);
    files[name] = p;
  };
  cues.forEach((c) => add(c.file_path));
  pages.forEach((pg) => pg.pads.forEach((p) => add(p.file_path)));
  const hashes: Record<string, string> = {};
  for (const [name, p] of Object.entries(files)) hashes[name] = await hashFile(p);
  const manifest: Manifest = { format: FORMAT, version: 1, exported_at: new Date().toISOString(), project, cues, pages, files, hashes };

  const zip = new yazl.ZipFile();
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'manifest.json');
  let bytes = 0;
  for (const [name, p] of Object.entries(files)) {
    bytes += fs.statSync(p).size;
    zip.addFile(p, name, { compress: false }); // audio is already compressed; storing is faster and safer
  }
  zip.end();
  const tmp = dest + '.part';
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(tmp);
    zip.outputStream.pipe(out).on('close', () => resolve()).on('error', reject);
    zip.outputStream.on('error', reject);
  });
  fs.renameSync(tmp, dest);
  return { files: Object.keys(files).length, bytes };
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

export async function importPackage(store: Store, file: string): Promise<Project> {
  const zip = await openZip(file);
  try {
    const entries = await readEntries(zip);
    const me = entries.find((e) => e.fileName === 'manifest.json');
    if (!me) throw new Error('File không phải gói dự án Kimchi Event Audio Pro');
    const chunks: Buffer[] = [];
    for await (const c of await streamOf(zip, me)) chunks.push(c as Buffer);
    const manifest = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Manifest;
    if (manifest.format !== FORMAT) throw new Error('Định dạng gói không hợp lệ');

    const pathMap = new Map<string, string>(); // original path -> new local path
    await store.ensureHashes();
    for (const e of entries) {
      if (!e.fileName.startsWith('media/') || e.fileName.endsWith('/')) continue;
      // the same audio is already in this computer's library (e.g. built-in music): link to it instead of copying again
      const h = manifest.hashes?.[e.fileName];
      const known = h ? store.findTrackByHash(h) : null;
      if (known && fs.existsSync(known.file_path)) {
        const orig0 = manifest.files[e.fileName];
        if (orig0) pathMap.set(orig0, known.file_path);
        continue;
      }
      // never trust archive paths: only the base name is used
      const base = path.basename(e.fileName).replace(/^\d{3}_/, '');
      const dest = uniquePath(store.dirs.mediaDir, base);
      const s = await streamOf(zip, e);
      await new Promise<void>((resolve, reject) => {
        const out = fs.createWriteStream(dest);
        s.pipe(out).on('close', () => resolve()).on('error', reject);
        s.on('error', reject);
      });
      const orig = manifest.files[e.fileName];
      if (orig) pathMap.set(orig, dest);
    }
    const mapPath = (p: string) => (p ? pathMap.get(p) ?? p : p);

    return store.db.tx(() => {
      const p = store.createProject({ ...manifest.project, name: manifest.project.name });
      for (const c of manifest.cues) {
        store.insertCue({ ...c, id: undefined as any, project_id: p.id, file_path: mapPath(c.file_path) });
      }
      for (const pg of manifest.pages) {
        const np = store.createPage(pg.page.name, p.id, false);
        for (const pad of pg.pads) {
          store.db.run(
            'INSERT INTO sb_pads(page_id,idx,label,color,file_path,hotkey,volume,mode,overlap,duck) VALUES(?,?,?,?,?,?,?,?,?,?)',
            [np.id, pad.idx, pad.label, pad.color, mapPath(pad.file_path), pad.hotkey, pad.volume, pad.mode, pad.overlap, pad.duck],
          );
        }
      }
      return p;
    });
  } finally {
    zip.close();
  }
}
