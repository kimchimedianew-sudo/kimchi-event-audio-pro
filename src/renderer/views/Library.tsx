import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, refreshLibrary, refreshCues, guard, confirmDialog, promptDialog, toast } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { Field, Modal, fmtBytes } from '../components/ui';
import { GroupBadge, GroupTabs, TemplatesManager, addTracksToProject, catLabel, type CatSel, type GroupTab } from '../components/LibraryShared';
import { playTrack, preview, guardNotPlaying } from '../controller';
import type { StyleGroup, Track } from '../../shared/types';
import { MODERN_STYLES, TRADITIONAL_STYLES, formatTime } from '../../shared/defaults';

type SortMode = 'manual' | 'name' | 'duration' | 'newest';

export function LibraryView() {
  const t = useT();
  const cats = useApp((s) => s.categories);
  const tracks = useApp((s) => s.tracks);
  const lang = useApp((s) => s.settings!.language);
  const locked = useApp((s) => s.showMode);
  const pid = useApp((s) => s.projectId);
  const focusTick = useApp((s) => s.searchFocusTick);
  const searchRef = useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState<CatSel>('all');
  const [group, setGroup] = useState<GroupTab>('');
  const [sortMode, setSortMode] = useState<SortMode>('manual');
  const [tplOpen, setTplOpen] = useState(false);
  const [dropOn, setDropOn] = useState<number | null>(null);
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

  const inGroup = (x: Track) => !group || x.style_group === group;
  const list = tracks.filter((x) => {
    if (!inGroup(x)) return false;
    if (cat === 'fav' && !x.favorite) return false;
    if (cat === 'none' && x.category_ids.length) return false;
    if (typeof cat === 'number' && !x.category_ids.includes(cat)) return false;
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
  if (sortMode === 'name') list.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
  else if (sortMode === 'duration') list.sort((a, b) => a.duration - b.duration);
  else if (sortMode === 'newest') list.sort((a, b) => b.id - a.id);
  const counts = { all: tracks.length, traditional: tracks.filter((x) => x.style_group === 'traditional').length, modern: tracks.filter((x) => x.style_group === 'modern').length };

  const reportDuplicates = (d: { file: string; existing: string }[] | undefined) => {
    if (!d?.length) return;
    toast(`${d.length} ${t('file trùng với bài đã có trong thư viện nên được bỏ qua', 'duplicates skipped (already in the library)')}: ${d.slice(0, 3).map((x) => `${x.file} = ${x.existing}`).join('; ')}${d.length > 3 ? '…' : ''}`, 'warn', 8000);
  };
  const importFiles = async (paths: string[]) => {
    if (!paths.length) return;
    const catIds = typeof cat === 'number' ? [cat] : [];
    toast(t(`Đang nhập ${paths.length} file…`, `Importing ${paths.length} files…`));
    const r = await guard(() => api.importTracks(paths, catIds, group));
    if (!r) return;
    await refreshLibrary();
    const conv = paths.length - r.items.length - r.errors.length - (r.duplicates?.length ?? 0);
    toast(`${t('Đã thêm', 'Added')} ${r.items.length} ${t('bài', 'tracks')}${conv > 0 ? ` · ${conv} ${t('file video đang chuyển đổi', 'videos converting')}` : ''}`, 'ok');
    reportDuplicates(r.duplicates);
    for (const e of r.errors) toast(`${e.file}: ${e.error}`, 'error');
  };
  const importFolder = async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    toast(t('Đang nhập thư mục…', 'Importing folder…'));
    const r = await guard(() => api.importTrackFolder(dir, typeof cat === 'number' ? [cat] : [], group));
    if (!r) return;
    await refreshLibrary();
    toast(`${t('Đã thêm', 'Added')} ${r.added} ${t('bài', 'tracks')}${r.converting > 0 ? ` · ${r.converting} ${t('file video đang chuyển đổi', 'videos converting')}` : ''}`, 'ok');
    reportDuplicates(r.duplicates);
    for (const e of r.errors.slice(0, 5)) toast(`${e.file}: ${e.error}`, 'error');
  };
  const libMenu = async (v: string) => {
    if (v === 'export' || v === 'backup') {
      const dest = await api.pickSaveFile(`thu-vien-nhac-${new Date().toISOString().slice(0, 10)}.kealib`, [{ name: 'Kimchi library', extensions: ['kealib'] }]);
      if (!dest) return;
      toast(t('Đang đóng gói thư viện…', 'Packing library…'));
      const r = await guard(() => api.exportLibraryPack(dest, v === 'export' && sel.length ? { trackIds: sel, includeBuiltinFiles: true } : { includeBuiltinFiles: false }));
      if (r) toast(`${t('Đã xuất', 'Exported')} ${r.tracks} ${t('bài', 'tracks')} · ${fmtBytes(r.bytes)}`, 'ok');
    } else if (v === 'import') {
      const [f] = await api.pickFiles({ kind: 'libpack' });
      if (!f) return;
      toast(t('Đang nhập gói thư viện…', 'Importing library pack…'));
      const r = await guard(() => api.importLibraryPack(f));
      if (!r) return;
      await refreshLibrary();
      toast(`${t('Đã thêm', 'Added')} ${r.added} ${t('bài', 'tracks')}${r.templates ? ` · ${r.templates} ${t('bộ nhạc mẫu', 'templates')}` : ''}${r.duplicates.length ? ` · ${r.duplicates.length} ${t('bài đã có, bỏ qua', 'already present, skipped')}` : ''}`, 'ok');
      for (const e of r.errors.slice(0, 5)) toast(`${e.file}: ${e.error}`, 'error');
    }
  };
  const setFav = async (x: Track) => {
    await api.updateTrack(x.id, { favorite: x.favorite ? 0 : 1 });
    await refreshLibrary();
  };
  /** Manual order: moves the dragged tracks in front of the target row. */
  const reorderBefore = async (ids: number[], targetId: number) => {
    if (ids.includes(targetId)) return;
    const order = tracks.map((x) => x.id).filter((id) => !ids.includes(id));
    order.splice(order.indexOf(targetId), 0, ...ids);
    await guard(() => api.reorderTracks(order));
    await refreshLibrary();
  };
  const rowMenu = async (x: Track, v: string) => {
    if (v === 'edit') setEdit(x);
    else if (v === 'toModern' || v === 'toClassic') {
      await guard(() => api.updateTrack(x.id, { style_group: v === 'toModern' ? 'modern' : 'traditional' }), v === 'toModern' ? t('Đã chuyển sang Hiện đại', 'Moved to Modern') : t('Đã chuyển sang Cổ điển', 'Moved to Classic'));
      await refreshLibrary();
    } else if (v === 'deckB') void playTrack(x, 'B');
    else if (v === 'rename') {
      const n = await promptDialog(t('Đổi tên hiển thị', 'Rename'), x.title, t('Chỉ đổi tên trong phần mềm, file âm thanh không thay đổi', 'Only the display name changes; the audio file is untouched'));
      if (n?.trim()) {
        await guard(() => api.updateTrack(x.id, { title: n.trim() }));
        await refreshLibrary();
      }
    } else if (v === 'top' || v === 'bottom') {
      const order = tracks.map((y) => y.id).filter((id) => id !== x.id);
      if (v === 'top') order.unshift(x.id);
      else order.push(x.id);
      await guard(() => api.reorderTracks(order));
      setSortMode('manual');
      await refreshLibrary();
    } else if (v === 'delete') {
      if (!(await guardNotPlaying([x.file_path]))) return;
      if (!(await confirmDialog(t('Xóa khỏi thư viện?', 'Remove from library?'),
        x.source === 'builtin'
          ? t('Bài mặc định sẽ được ẩn khỏi thư viện (không xóa khỏi bộ cài). Các dự án đang dùng bài này vẫn phát bình thường.', 'The built-in track is hidden from the library. Projects using it keep working.')
          : t('Các dự án đang dùng bài này vẫn giữ file. File trong thư mục dữ liệu chỉ bị xóa khi không còn dự án nào dùng.', 'Projects using this track keep it. The copy is deleted only when nothing uses it.'),
        t('Xóa', 'Delete'), true))) return;
      await guard(() => api.deleteTracks([x.id], true));
      await refreshLibrary();
    }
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
        <button className={'cat' + (cat === 'all' ? ' active' : '')} onClick={() => setCat('all')}>{t('Tất cả danh mục', 'All categories')} <span>{tracks.filter(inGroup).length}</span></button>
        <button className={'cat' + (cat === 'fav' ? ' active' : '')} data-testid="cat-fav" onClick={() => setCat('fav')}>★ {t('Yêu thích', 'Favorites')} <span>{tracks.filter((x) => inGroup(x) && x.favorite).length}</span></button>
        <button className={'cat' + (cat === 'none' ? ' active' : '')} onClick={() => setCat('none')}>{t('Chưa gán danh mục', 'No category')} <span>{tracks.filter((x) => inGroup(x) && !x.category_ids.length).length}</span></button>
        <div className="cat-list">
          {cats.map((c, i) => (
            <div key={c.id} className={'cat' + (cat === c.id ? ' active' : '') + (c.key === 'pending' ? ' pending' : '')} data-testid={c.key ? 'cat-' + c.key : undefined} onClick={() => setCat(c.id)}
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
                <span className="count">{tracks.filter((x) => inGroup(x) && x.category_ids.includes(c.id)).length || ''}</span>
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
          <h2>{t('Thư viện nhạc', 'Music library')}{typeof cat === 'number' ? ' · ' + catName(cat) : cat === 'fav' ? ' · ★' : ''}</h2>
          <input ref={searchRef} className="input search" placeholder={t('Tìm kiếm (Ctrl/Cmd+F)…', 'Search (Ctrl/Cmd+F)…')} value={q} onChange={(e) => setQ(e.target.value)} />
          {!locked && <button className="btn primary" data-testid="lib-import" onClick={async () => importFiles(await api.pickFiles({ kind: 'media', multi: true }))}>+ {t('Nhập nhạc', 'Import')}</button>}
          {!locked && <button className="btn" onClick={() => void importFolder()}>{t('Nhập thư mục', 'Import folder')}</button>}
          <button className="btn" data-testid="open-templates" onClick={() => setTplOpen(true)}>{t('Bộ nhạc mẫu', 'Templates')}</button>
          {!locked && <select className="input sm" value="" onChange={(e) => void libMenu(e.target.value)} title={t('Sao lưu / cập nhật thư viện', 'Backup / update library')}>
            <option value="">⋯ {t('Sao lưu & cập nhật', 'Backup & update')}</option>
            <option value="backup">{t('Sao lưu thư viện bổ sung (.kealib)', 'Back up added music (.kealib)')}</option>
            <option value="export">{sel.length ? t(`Xuất gói cập nhật từ ${sel.length} bài đã chọn`, `Export update pack from ${sel.length} selected`) : t('Xuất gói cập nhật (chọn bài trước để xuất một phần)', 'Export update pack')}</option>
            <option value="import">{t('Nhập gói thư viện / gói cập nhật…', 'Import library / update pack…')}</option>
          </select>}
        </div>
        <GroupTabs value={group} onChange={(g) => { setGroup(g); setSub(''); setSel([]); }} counts={counts} />
        <div className="filters">
          <select className="input sm" value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)} title={t('Sắp xếp', 'Sort')}>
            <option value="manual">{t('Thứ tự thư viện (kéo để sắp xếp)', 'Library order (drag to sort)')}</option>
            <option value="name">{t('Theo tên', 'By name')}</option>
            <option value="duration">{t('Theo thời lượng', 'By length')}</option>
            <option value="newest">{t('Mới thêm', 'Newest')}</option>
          </select>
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
          <table className="table lib-table fixed-lib">
            <thead>
              <tr>
                <th style={{ width: 28 }}><input type="checkbox" checked={sel.length > 0 && sel.length === list.length} onChange={(e) => setSel(e.target.checked ? list.map((x) => x.id) : [])} /></th>
                <th style={{ width: 28 }} title={t('Yêu thích', 'Favorite')}>★</th>
                <th>{t('Tên bài nhạc', 'Title')}</th>
                <th style={{ width: 140 }}>{t('Phong cách', 'Style')}</th>
                <th style={{ width: 70 }}>{t('Thời lượng', 'Length')}</th>
                <th style={{ width: 190 }}>{t('Mục đích sử dụng', 'Purpose')}</th>
                <th style={{ width: 215 }}></th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id} data-testid={'track-' + x.id}
                  className={(sel.includes(x.id) ? 'sel ' : '') + (x.file_missing ? 'missing ' : '') + (dropOn === x.id ? 'drop-before' : '')} draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/track-ids', (sel.includes(x.id) ? sel : [x.id]).join(','))}
                  onDragOver={(e) => {
                    if (locked || sortMode !== 'manual' || !e.dataTransfer.types.includes('text/track-ids')) return;
                    e.preventDefault();
                    setDropOn(x.id);
                  }}
                  onDragLeave={() => setDropOn(null)}
                  onDrop={(e) => {
                    setDropOn(null);
                    const ids = e.dataTransfer.getData('text/track-ids').split(',').map(Number).filter(Boolean);
                    if (!ids.length || sortMode !== 'manual') return;
                    e.preventDefault();
                    e.stopPropagation();
                    void reorderBefore(ids, x.id);
                  }}
                  onClick={(e) => (e.ctrlKey || e.metaKey ? toggle(x.id) : undefined)}>
                  <td><input type="checkbox" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} /></td>
                  <td><button className={'fav' + (x.favorite ? ' on' : '')} data-testid={'fav-' + x.id} title={t('Yêu thích', 'Favorite')} onClick={() => void setFav(x)}>{x.favorite ? '★' : '☆'}</button></td>
                  <td className="ellipsis" title={t('Tên file gốc: ', 'Original file: ') + (x.original_name || '')}>
                    {x.file_missing && <span className="err-text" title={t('Thiếu file', 'Missing file')}>⚠ </span>}{x.title}
                  </td>
                  <td><GroupBadge g={x.style_group} />
                    {x.source === 'builtin' && <span className="tag builtin" title={t('Nhạc mặc định có sẵn trong bộ cài', 'Built-in music shipped with the installer')}>{t('Mặc định', 'Built-in')}</span>}
                    {x.sub_style && <span className="small muted"> {x.sub_style}</span>}</td>
                  <td className="mono">{formatTime(x.duration)}</td>
                  <td className="small ellipsis">{x.category_ids.map(catName).join(', ')}</td>
                  <td className="actions">
                    <button className="btn sm" title={t('Nghe thử (tai nghe)', 'Preview (headphones)')} onClick={() => void preview('track:' + x.id, x.title, x.file_path)}>🎧</button>
                    <button className="btn sm play" title={t('Phát trên Deck A (loa sân khấu)', 'Play on Deck A (stage)')} onClick={() => void playTrack(x, 'A')}>▶</button>
                    {pid && !locked && <button className="btn sm" data-testid={'add-to-project-' + x.id} title={t('Thêm vào cuối dự án đang mở', 'Add to the end of the open project')}
                      onClick={() => void addTracksToProject([x.id], null, () => t('Đã thêm vào dự án', 'Added to project'))}>+ {t('Dự án', 'Project')}</button>}
                    {!locked && <select className="input sm menu" value="" data-testid={'menu-' + x.id} onChange={(e) => void rowMenu(x, e.target.value)} title={t('Chỉnh sửa', 'Edit')}>
                      <option value="">⋯</option>
                      <option value="edit">{t('Sửa thông tin…', 'Edit details…')}</option>
                      <option value="rename">{t('Đổi tên hiển thị…', 'Rename…')}</option>
                      {x.style_group !== 'modern' && <option value="toModern">{t('Chuyển sang Hiện đại', 'Move to Modern')}</option>}
                      {x.style_group !== 'traditional' && <option value="toClassic">{t('Chuyển sang Cổ điển', 'Move to Classic')}</option>}
                      <option value="deckB">{t('Phát trên Deck B (nhạc nền)', 'Play on Deck B (background)')}</option>
                      <option value="top">{t('Đưa lên đầu thư viện', 'Move to top')}</option>
                      <option value="bottom">{t('Đưa xuống cuối thư viện', 'Move to bottom')}</option>
                      <option value="delete">{t('Xóa khỏi thư viện', 'Remove from library')}</option>
                    </select>}
                  </td>
                </tr>
              ))}
              {!list.length && (
                <tr><td colSpan={7} className="empty">
                  {group === 'modern' && !counts.modern
                    ? t('Thư viện NHẠC HIỆN ĐẠI – MODERN EVENT MUSIC chưa có bài nào. Bấm "Nhập nhạc" khi đang ở tab HIỆN ĐẠI để thêm, hoặc chuyển bài từ Cổ điển bằng menu ⋯.', 'MODERN EVENT MUSIC is empty. Click "Import" while on the MODERN tab, or move tracks from Classic with the ⋯ menu.')
                    : tracks.length ? t('Không có bài phù hợp bộ lọc.', 'No tracks match the filters.') : t('Thư viện trống. Kéo thả file nhạc vào đây hoặc bấm "Nhập nhạc". Chỉ sử dụng nhạc cá nhân hoặc nhạc đã được cấp phép hợp pháp.', 'Library is empty. Drop audio files here or click "Import". Use only your own or properly licensed music.')}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {drag && <div className="drop-overlay">{t('Thả file để nhập vào thư viện', 'Drop files to import')}{typeof cat === 'number' ? ` → ${catName(cat)}` : ''}</div>}
      </div>

      {edit && <TrackEditor track={edit} onClose={() => setEdit(null)} />}
      {tplOpen && <TemplatesManager onClose={() => setTplOpen(false)} />}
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
            <option value="traditional">{t('Cổ điển – Classic event music', 'Classic event music')}</option>
            <option value="modern">{t('Hiện đại – Modern event music', 'Modern event music')}</option>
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
      <div className="small muted">{t('Nguồn', 'Source')}: {track.source === 'builtin' ? t('Thư viện mặc định (trong bộ cài)', 'Built-in (installer)') : t('Thư viện bổ sung (người dùng nhập)', 'Added by user')} · {t('Tên file gốc', 'Original file name')}: <b>{track.original_name || '—'}</b> · ID: <span className="mono">{track.uid}</span>{track.hash ? <> · SHA-256: <span className="mono">{track.hash.slice(0, 12)}…</span></> : null}</div>
      <div className="small muted">{t('File', 'File')}: {track.file_path} <button className="btn sm ghost" onClick={() => void api.showInFolder(track.file_path)}>{t('Mở thư mục', 'Show')}</button></div>
    </Modal>
  );
}
