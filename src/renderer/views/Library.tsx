import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, refreshLibrary, refreshCues, guard, confirmDialog, promptDialog, toast } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { Field, Modal } from '../components/ui';
import { playTrack, preview, guardNotPlaying } from '../controller';
import type { StyleGroup, Track } from '../../shared/types';
import { MODERN_STYLES, TRADITIONAL_STYLES, formatTime } from '../../shared/defaults';

type CatFilter = 'all' | 'none' | number;

export function LibraryView() {
  const t = useT();
  const cats = useApp((s) => s.categories);
  const tracks = useApp((s) => s.tracks);
  const lang = useApp((s) => s.settings!.language);
  const locked = useApp((s) => s.showMode);
  const pid = useApp((s) => s.projectId);
  const focusTick = useApp((s) => s.searchFocusTick);
  const searchRef = useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState<CatFilter>('all');
  const [group, setGroup] = useState<StyleGroup | ''>('');
  const [sub, setSub] = useState('');
  const [country, setCountry] = useState('');
  const [mood, setMood] = useState('');
  const [bpmMin, setBpmMin] = useState('');
  const [bpmMax, setBpmMax] = useState('');
  const [durMax, setDurMax] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<number[]>([]);
  const [edit, setEdit] = useState<Track | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    if (focusTick) searchRef.current?.focus();
  }, [focusTick]);

  const catName = (id: number) => {
    const c = cats.find((x) => x.id === id);
    return c ? (lang === 'en' && c.name_en ? c.name_en : c.name_vi) : '';
  };
  const countries = useMemo(() => [...new Set(tracks.map((x) => x.country).filter(Boolean))].sort(), [tracks]);
  const moods = useMemo(() => [...new Set(tracks.map((x) => x.mood).filter(Boolean))].sort(), [tracks]);
  const subStyles = group === 'traditional' ? TRADITIONAL_STYLES : group === 'modern' ? MODERN_STYLES : [...TRADITIONAL_STYLES, ...MODERN_STYLES];

  const list = tracks.filter((x) => {
    if (cat === 'none' && x.category_ids.length) return false;
    if (typeof cat === 'number' && !x.category_ids.includes(cat)) return false;
    if (group && x.style_group !== group) return false;
    if (sub && x.sub_style !== sub) return false;
    if (country && x.country !== country) return false;
    if (mood && x.mood !== mood) return false;
    if (bpmMin && (x.bpm == null || x.bpm < Number(bpmMin))) return false;
    if (bpmMax && (x.bpm == null || x.bpm > Number(bpmMax))) return false;
    if (durMax && x.duration > Number(durMax) * 60) return false;
    if (q) {
      const s = (x.title + ' ' + x.artist + ' ' + x.original_name + ' ' + x.notes).toLowerCase();
      if (!q.toLowerCase().split(/\s+/).every((w) => s.includes(w))) return false;
    }
    return true;
  });

  const importFiles = async (paths: string[]) => {
    if (!paths.length) return;
    const catIds = typeof cat === 'number' ? [cat] : [];
    toast(t(`Đang nhập ${paths.length} file…`, `Importing ${paths.length} files…`));
    const r = await guard(() => api.importTracks(paths, catIds, group));
    if (!r) return;
    await refreshLibrary();
    toast(`${t('Đã thêm', 'Added')} ${r.items.length} ${t('bài', 'tracks')}${paths.length - r.items.length - r.errors.length > 0 ? ` · ${paths.length - r.items.length - r.errors.length} ${t('file video đang chuyển đổi', 'videos converting')}` : ''}`, 'ok');
    for (const e of r.errors) toast(`${e.file}: ${e.error}`, 'error');
  };

  useEffect(() => {
    const h = async () => {
      if (useApp.getState().view !== 'library' || locked) return;
      await importFiles(await api.pickFiles({ kind: 'media', multi: true }));
    };
    window.addEventListener('kea:add-files', h);
    return () => window.removeEventListener('kea:add-files', h);
  });

  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="view library">
      <div className="lib-cats">
        <div className="lib-cats-head">
          <b>{t('Danh mục', 'Categories')}</b>
          {!locked && <button className="btn sm" title={t('Tạo danh mục', 'New category')} onClick={async () => {
            const n = await promptDialog(t('Danh mục mới', 'New category'), '', t('Tên danh mục', 'Name'));
            if (n?.trim()) {
              await guard(() => api.createCategory(n));
              await refreshLibrary();
            }
          }}>+</button>}
        </div>
        <button className={'cat' + (cat === 'all' ? ' active' : '')} onClick={() => setCat('all')}>{t('Tất cả', 'All')} <span>{tracks.length}</span></button>
        <button className={'cat' + (cat === 'none' ? ' active' : '')} onClick={() => setCat('none')}>{t('Chưa phân loại', 'Uncategorized')} <span>{tracks.filter((x) => !x.category_ids.length).length}</span></button>
        <div className="cat-list">
          {cats.map((c, i) => (
            <div key={c.id} className={'cat' + (cat === c.id ? ' active' : '')} onClick={() => setCat(c.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                const id = Number(e.dataTransfer.getData('text/track-ids').split(',')[0]);
                if (!id) return;
                e.preventDefault();
                e.stopPropagation();
                const ids = e.dataTransfer.getData('text/track-ids').split(',').map(Number);
                for (const tid of ids) {
                  const tr = tracks.find((x) => x.id === tid);
                  if (tr && !tr.category_ids.includes(c.id)) await api.updateTrack(tid, { category_ids: [...tr.category_ids, c.id] });
                }
                await refreshLibrary();
                toast(t('Đã thêm vào danh mục ', 'Added to ') + catName(c.id), 'ok');
              }}>
              <span className="ellipsis">{lang === 'en' && c.name_en ? c.name_en : c.name_vi}</span>
              <span className="cat-tools">
                <span className="count">{tracks.filter((x) => x.category_ids.includes(c.id)).length}</span>
                {!locked && cat === c.id && <>
                  <button className="mini" title="↑" disabled={i === 0} onClick={(e) => {
                    e.stopPropagation();
                    const ids = cats.map((x) => x.id);
                    [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
                    void api.reorderCategories(ids).then(refreshLibrary);
                  }}>↑</button>
                  <button className="mini" title="↓" disabled={i === cats.length - 1} onClick={(e) => {
                    e.stopPropagation();
                    const ids = cats.map((x) => x.id);
                    [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]];
                    void api.reorderCategories(ids).then(refreshLibrary);
                  }}>↓</button>
                  <button className="mini" title={t('Đổi tên', 'Rename')} onClick={async (e) => {
                    e.stopPropagation();
                    const n = await promptDialog(t('Đổi tên danh mục', 'Rename category'), c.name_vi);
                    if (n?.trim()) await guard(() => api.updateCategory(c.id, lang === 'en' ? { name_en: n } : { name_vi: n }));
                    await refreshLibrary();
                  }}>✎</button>
                  <button className="mini" title={t('Xóa', 'Delete')} onClick={async (e) => {
                    e.stopPropagation();
                    if (!(await confirmDialog(t('Xóa danh mục?', 'Delete category?'), t('Các bài nhạc vẫn được giữ trong thư viện.', 'Tracks stay in the library.'), t('Xóa', 'Delete'), true))) return;
                    await guard(() => api.deleteCategory(c.id));
                    setCat('all');
                    await refreshLibrary();
                  }}>🗑</button>
                </>}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className={'lib-main' + (drag ? ' dragging' : '')}
        onDragOver={(e) => {
          if (locked || !e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          setDrag(false);
          if (locked || !e.dataTransfer.files.length) return;
          e.preventDefault();
          void importFiles([...e.dataTransfer.files].map((f) => window.kea.pathForFile(f)).filter(Boolean));
        }}>
        <div className="view-head">
          <h2>{typeof cat === 'number' ? catName(cat) : cat === 'none' ? t('Chưa phân loại', 'Uncategorized') : t('Thư viện nhạc', 'Music library')}</h2>
          <input ref={searchRef} className="input search" placeholder={t('Tìm kiếm (Ctrl/Cmd+F)…', 'Search (Ctrl/Cmd+F)…')} value={q} onChange={(e) => setQ(e.target.value)} />
          {!locked && <button className="btn primary" onClick={async () => importFiles(await api.pickFiles({ kind: 'media', multi: true }))}>+ {t('Nhập nhạc', 'Import')}</button>}
        </div>
        <div className="filters">
          <div className="seg">
            <button className={group === '' ? 'on' : ''} onClick={() => { setGroup(''); setSub(''); }}>{t('Tất cả', 'All')}</button>
            <button className={group === 'traditional' ? 'on' : ''} onClick={() => { setGroup('traditional'); setSub(''); }}>A · {t('Truyền thống', 'Traditional')}</button>
            <button className={group === 'modern' ? 'on' : ''} onClick={() => { setGroup('modern'); setSub(''); }}>B · {t('Hiện đại – FDI', 'Modern – FDI')}</button>
          </div>
          <select className="input sm" value={sub} onChange={(e) => setSub(e.target.value)}>
            <option value="">{t('Phong cách', 'Style')}</option>
            {subStyles.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="input sm" value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="">{t('Quốc gia', 'Country')}</option>
            {countries.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="input sm" value={mood} onChange={(e) => setMood(e.target.value)}>
            <option value="">{t('Cảm xúc', 'Mood')}</option>
            {moods.map((s) => <option key={s}>{s}</option>)}
          </select>
          <input className="input xs" placeholder="BPM ≥" value={bpmMin} onChange={(e) => setBpmMin(e.target.value.replace(/\D/g, ''))} />
          <input className="input xs" placeholder="BPM ≤" value={bpmMax} onChange={(e) => setBpmMax(e.target.value.replace(/\D/g, ''))} />
          <input className="input xs" placeholder={t('≤ phút', '≤ min')} value={durMax} onChange={(e) => setDurMax(e.target.value.replace(/[^\d.]/g, ''))} />
        </div>
        {sel.length > 0 && (
          <div className="selbar">
            <span>{sel.length} {t('bài đã chọn', 'selected')}</span>
            {pid && <button className="btn sm primary" onClick={async () => {
              const after = useApp.getState().selectedCueIds[0] ?? null;
              await guard(() => api.addCuesFromTracks(pid, sel, after), t('Đã thêm vào danh sách tiết mục', 'Added to cue list'));
              await refreshCues();
            }}>{t('Thêm vào dự án', 'Add to project')}</button>}
            {!locked && <select className="input sm" value="" onChange={async (e) => {
              const cid = Number(e.target.value);
              if (!cid) return;
              for (const id of sel) {
                const tr = tracks.find((x) => x.id === id);
                if (tr && !tr.category_ids.includes(cid)) await api.updateTrack(id, { category_ids: [...tr.category_ids, cid] });
              }
              await refreshLibrary();
              toast(t('Đã gán danh mục', 'Category assigned'), 'ok');
            }}>
              <option value="">{t('Gán danh mục…', 'Assign category…')}</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name_vi}</option>)}
            </select>}
            {!locked && typeof cat === 'number' && <button className="btn sm" onClick={async () => {
              for (const id of sel) {
                const tr = tracks.find((x) => x.id === id);
                if (tr) await api.updateTrack(id, { category_ids: tr.category_ids.filter((c) => c !== cat) });
              }
              await refreshLibrary();
            }}>{t('Bỏ khỏi danh mục này', 'Remove from category')}</button>}
            {!locked && <button className="btn sm danger" onClick={async () => {
              const paths = tracks.filter((x) => sel.includes(x.id)).map((x) => x.file_path);
              if (!(await guardNotPlaying(paths))) return;
              if (!(await confirmDialog(t('Xóa khỏi thư viện?', 'Remove from library?'), t('File đã sao chép vào thư mục dữ liệu sẽ bị xóa nếu không còn dự án nào dùng. File gốc của bạn không bị ảnh hưởng.', 'Copies in the app data folder are deleted if no project uses them. Your original files are untouched.'), t('Xóa', 'Delete'), true))) return;
              await guard(() => api.deleteTracks(sel, true));
              setSel([]);
              await refreshLibrary();
            }}>{t('Xóa', 'Delete')}</button>}
            <button className="btn sm ghost" onClick={() => setSel([])}>✕</button>
          </div>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 28 }}><input type="checkbox" checked={sel.length > 0 && sel.length === list.length} onChange={(e) => setSel(e.target.checked ? list.map((x) => x.id) : [])} /></th>
                <th>{t('Tên bài', 'Title')}</th><th>{t('Nghệ sĩ', 'Artist')}</th><th>{t('Thời lượng', 'Duration')}</th>
                <th>{t('Nhóm', 'Group')}</th><th>{t('Phong cách', 'Style')}</th><th>{t('Cảm xúc', 'Mood')}</th><th>{t('Quốc gia', 'Country')}</th><th>BPM</th>
                <th>{t('Danh mục', 'Categories')}</th><th style={{ width: 210 }}></th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id} className={(sel.includes(x.id) ? 'sel ' : '') + (x.file_missing ? 'missing' : '')} draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/track-ids', (sel.includes(x.id) ? sel : [x.id]).join(','))}
                  onClick={(e) => (e.ctrlKey || e.metaKey ? toggle(x.id) : undefined)}>
                  <td><input type="checkbox" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} /></td>
                  <td className="ellipsis" title={x.original_name}>{x.file_missing && <span className="err-text" title={t('Thiếu file', 'Missing file')}>⚠ </span>}{x.title}</td>
                  <td>{x.artist}</td><td className="mono">{formatTime(x.duration)}</td>
                  <td>{x.style_group === 'traditional' ? t('Truyền thống', 'Traditional') : x.style_group === 'modern' ? 'FDI' : ''}</td>
                  <td>{x.sub_style}</td><td>{x.mood}</td><td>{x.country}</td><td>{x.bpm ?? ''}</td>
                  <td className="small ellipsis">{x.category_ids.map(catName).join(', ')}</td>
                  <td className="actions">
                    <button className="btn sm" title={t('Nghe thử (tai nghe)', 'Preview (headphones)')} onClick={() => void preview('track:' + x.id, x.title, x.file_path)}>🎧</button>
                    <button className="btn sm play" title={t('Phát trên Deck A', 'Play on Deck A')} onClick={() => void playTrack(x, 'A')}>▶A</button>
                    <button className="btn sm" title={t('Phát trên Deck B (nhạc nền)', 'Play on Deck B (background)')} onClick={() => void playTrack(x, 'B')}>▶B</button>
                    {!locked && <button className="btn sm" onClick={() => setEdit(x)}>{t('Sửa', 'Edit')}</button>}
                  </td>
                </tr>
              ))}
              {!list.length && (
                <tr><td colSpan={11} className="empty">
                  {tracks.length ? t('Không có bài phù hợp bộ lọc.', 'No tracks match the filters.') : t('Thư viện trống. Kéo thả file nhạc vào đây hoặc bấm "Nhập nhạc". Chỉ sử dụng nhạc cá nhân hoặc nhạc đã được cấp phép hợp pháp.', 'Library is empty. Drop audio files here or click "Import". Use only your own or properly licensed music.')}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {drag && <div className="drop-overlay">{t('Thả file để nhập vào thư viện', 'Drop files to import')}{typeof cat === 'number' ? ` → ${catName(cat)}` : ''}</div>}
      </div>

      {edit && <TrackEditor track={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function TrackEditor({ track, onClose }: { track: Track; onClose: () => void }) {
  const t = useT();
  const cats = useApp((s) => s.categories);
  const [f, setF] = useState<Track>(track);
  const subStyles = f.style_group === 'traditional' ? TRADITIONAL_STYLES : f.style_group === 'modern' ? MODERN_STYLES : [...TRADITIONAL_STYLES, ...MODERN_STYLES];
  const save = async () => {
    const r = await guard(() => api.updateTrack(f.id, {
      title: f.title, artist: f.artist, style_group: f.style_group, sub_style: f.sub_style, country: f.country, mood: f.mood,
      bpm: f.bpm, license_note: f.license_note, notes: f.notes, category_ids: f.category_ids,
    }));
    if (r) {
      await refreshLibrary();
      onClose();
    }
  };
  return (
    <Modal title={t('Thông tin bài nhạc', 'Track details')} onClose={onClose} wide footer={<>
      <button className="btn" onClick={onClose}>{t('Hủy', 'Cancel')}</button>
      <button className="btn primary" onClick={() => void save()}>{t('Lưu', 'Save')}</button>
    </>}>
      <div className="form-grid">
        <Field label={t('Tên hiển thị', 'Display title')}><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label={t('Nghệ sĩ', 'Artist')}><input className="input" value={f.artist} onChange={(e) => setF({ ...f, artist: e.target.value })} /></Field>
        <Field label={t('Nhóm', 'Group')}>
          <select className="input" value={f.style_group} onChange={(e) => setF({ ...f, style_group: e.target.value as StyleGroup })}>
            <option value="">—</option>
            <option value="traditional">A · {t('Truyền thống', 'Traditional')}</option>
            <option value="modern">B · {t('Hiện đại – FDI', 'Modern – FDI')}</option>
          </select>
        </Field>
        <Field label={t('Phong cách', 'Style')}>
          <input className="input" list="substyles" value={f.sub_style} onChange={(e) => setF({ ...f, sub_style: e.target.value })} />
          <datalist id="substyles">{subStyles.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label={t('Quốc gia', 'Country')}><input className="input" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} placeholder="Việt Nam, Hàn Quốc, Nhật Bản…" /></Field>
        <Field label={t('Cảm xúc', 'Mood')}><input className="input" value={f.mood} onChange={(e) => setF({ ...f, mood: e.target.value })} placeholder={t('Trang trọng, Sôi động…', 'Solemn, Energetic…')} /></Field>
        <Field label="BPM"><input className="input" value={f.bpm ?? ''} onChange={(e) => setF({ ...f, bpm: e.target.value ? Number(e.target.value.replace(/[^\d.]/g, '')) : null })} /></Field>
        <Field label={t('Giấy phép / nguồn', 'License / source')}><input className="input" value={f.license_note} onChange={(e) => setF({ ...f, license_note: e.target.value })} /></Field>
      </div>
      <Field label={t('Ghi chú', 'Notes')}><textarea className="input" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="field-label">{t('Danh mục', 'Categories')}</div>
      <div className="check-grid">
        {cats.map((c) => (
          <label key={c.id} className="check">
            <input type="checkbox" checked={f.category_ids.includes(c.id)} onChange={(e) => setF({ ...f, category_ids: e.target.checked ? [...f.category_ids, c.id] : f.category_ids.filter((x) => x !== c.id) })} />
            {c.name_vi}
          </label>
        ))}
      </div>
      <div className="small muted">{t('File', 'File')}: {track.file_path} <button className="btn sm ghost" onClick={() => void api.showInFolder(track.file_path)}>{t('Mở thư mục', 'Show')}</button></div>
    </Modal>
  );
}
