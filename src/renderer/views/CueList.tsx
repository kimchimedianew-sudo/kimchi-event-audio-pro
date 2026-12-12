import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext, PointerSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useApp, refreshCues, guard, confirmDialog, promptDialog, toast, currentProject, refreshProjects } from '../store';
import { api, baseName } from '../api';
import { useT } from '../i18n';
import { EditText, useEngine } from '../components/ui';
import { CueEditor } from './CueEditor';
import { LibraryPicker, TemplatesManager, addTracksToProject, useTemplates } from '../components/LibraryShared';
import { guardNotPlaying, playCue, preview } from '../controller';
import type { Cue, CueStatus } from '../../shared/types';
import { CUE_COLORS, CUE_TYPES, formatTime, pad2, parseTime } from '../../shared/defaults';

export function CueListView() {
  const t = useT();
  const pid = useApp((s) => s.projectId);
  const cues = useApp((s) => s.cues);
  const sel = useApp((s) => s.selectedCueIds);
  const armed = useApp((s) => s.armedCueId);
  const locked = useApp((s) => s.showMode);
  const editId = useApp((s) => s.editCueId);
  const focusTick = useApp((s) => s.searchFocusTick);
  const snap = useEngine();
  const searchRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<CueStatus | ''>('');
  const [drag, setDrag] = useState(false);
  const [picker, setPicker] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [trackDropAt, setTrackDropAt] = useState<number | 'end' | null>(null);
  const templates = useTemplates();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  useEffect(() => {
    if (focusTick) searchRef.current?.focus();
  }, [focusTick]);

  const filtering = !!q || !!statusFilter;
  const shown = useMemo(() => cues.filter((c) => {
    if (statusFilter && c.status !== statusFilter) return false;
    if (q) {
      const s = `${c.title} ${c.performer} ${c.cue_type} ${c.original_name} ${c.tech_note} ${c.director_note}`.toLowerCase();
      return q.toLowerCase().split(/\s+/).every((w) => s.includes(w));
    }
    return true;
  }), [cues, q, statusFilter]);

  const addFiles = async (paths: string[]) => {
    if (!pid || !paths.length) return;
    toast(t(`Đang thêm ${paths.length} file…`, `Adding ${paths.length} files…`));
    const after = sel.length ? sel[sel.length - 1] : null;
    const r = await guard(() => api.addCuesFromFiles(pid, paths, after));
    if (!r) return;
    await refreshCues();
    const conv = r.items.filter((c) => c.needs_conversion).length;
    toast(`${t('Đã thêm', 'Added')} ${r.items.length} ${t('tiết mục', 'cues')}${conv ? ` · ${conv} ${t('file video đang được chuyển sang âm thanh', 'videos converting to audio')}` : ''}`, 'ok');
    for (const e of r.errors) toast(`${e.file}: ${e.error}`, 'error');
  };

  useEffect(() => {
    const h = async () => {
      if (useApp.getState().view !== 'cues' || locked || !pid) return;
      await addFiles(await api.pickFiles({ kind: 'media', multi: true }));
    };
    window.addEventListener('kea:add-files', h);
    return () => window.removeEventListener('kea:add-files', h);
  });

  if (!pid) {
    return (
      <div className="view">
        <h2>{t('Danh sách tiết mục', 'Cue list')}</h2>
        <p className="muted">{t('Hãy mở hoặc tạo một dự án sự kiện trước.', 'Open or create an event project first.')}</p>
        <button className="btn primary" onClick={() => useApp.setState({ view: 'projects' })}>{t('Đến Dự án sự kiện', 'Go to projects')}</button>
      </div>
    );
  }

  const update = async (id: number, patch: Partial<Cue>) => {
    const r = await guard(() => api.updateCue(id, patch));
    if (r) useApp.setState((s) => ({ cues: s.cues.map((c) => (c.id === id ? r : c)) }));
  };
  const setStatus = async (status: CueStatus) => {
    for (const id of sel) await api.updateCue(id, { status });
    await refreshCues();
  };
  const onDragEnd = async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const oldI = cues.findIndex((c) => c.id === e.active.id);
    const newI = cues.findIndex((c) => c.id === e.over!.id);
    const next = arrayMove(cues, oldI, newI);
    useApp.setState({ cues: next.map((c, i) => ({ ...c, sort: i })) });
    await guard(() => api.reorderCues(pid, next.map((c) => c.id)));
    await refreshCues();
  };
  const select = (c: Cue, e: React.MouseEvent) => {
    if (e.shiftKey && sel.length) {
      const a = cues.findIndex((x) => x.id === sel[0]);
      const b = cues.findIndex((x) => x.id === c.id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      useApp.setState({ selectedCueIds: cues.slice(lo, hi + 1).map((x) => x.id) });
    } else if (e.ctrlKey || e.metaKey) {
      useApp.setState({ selectedCueIds: sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id] });
    } else {
      // selecting only arms the cue (stand-by); it never starts playback
      useApp.setState({ selectedCueIds: [c.id], armedCueId: c.id });
    }
  };
  const playingCueId = snap.A.status === 'playing' || snap.A.status === 'paused' ? snap.A.item?.cueId : undefined;
  const playingB = snap.B.status === 'playing' ? snap.B.item?.cueId : undefined;
  const total = cues.filter((c) => c.status !== 'cancelled').reduce((a, c) => a + Math.max(0, (c.end_at ?? c.duration) - c.start_at), 0);
  const project = currentProject();

  return (
    <div className={'view cues' + (drag ? ' dragging' : '')}
      onDragOver={(e) => {
        if (locked || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDrag(false);
      }}
      onDrop={(e) => {
        setDrag(false);
        if (locked || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void addFiles([...e.dataTransfer.files].map((f) => window.kea.pathForFile(f)).filter(Boolean));
      }}>
      <div className="view-head">
        <h2 className="ellipsis">{project?.name}</h2>
        <span className="muted small">{cues.length} {t('tiết mục', 'cues')} · {formatTime(total)}</span>
        <input ref={searchRef} className="input search" placeholder={t('Tìm nhanh (Ctrl/Cmd+F)…', 'Quick search (Ctrl/Cmd+F)…')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="cue-search" />
        <select className="input sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as CueStatus | '')}>
          <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
          <option value="ready">{t('Sẵn sàng', 'Ready')}</option>
          <option value="played">{t('Đã chạy', 'Played')}</option>
          <option value="postponed">{t('Tạm hoãn', 'Postponed')}</option>
          <option value="cancelled">{t('Đã hủy', 'Cancelled')}</option>
        </select>
      </div>

      {!locked && (
        <div className="toolbar">
          <button className={'btn lib-add' + (picker ? ' on' : '')} data-testid="add-from-library" onClick={() => setPicker(!picker)}>+ {t('THÊM NHẠC TỪ THƯ VIỆN', 'ADD FROM LIBRARY')}</button>
          <button className="btn primary" data-testid="add-files" onClick={async () => addFiles(await api.pickFiles({ kind: 'media', multi: true }))}>+ {t('Thêm file (Ctrl/Cmd+O)', 'Add files (Ctrl/Cmd+O)')}</button>
          <select className="input sm" value="" data-testid="apply-template" title={t('Thêm toàn bộ bài của một bộ nhạc mẫu', 'Add all tracks of a template')}
            onFocus={() => void templates.reload()}
            onChange={async (e) => {
              const v = e.target.value;
              if (v === 'manage') return setTplOpen(true);
              const id = Number(v);
              if (!id) return;
              const after = sel.length ? sel[sel.length - 1] : null;
              const r = await guard(() => api.applyTemplate(pid, id, after));
              if (r) {
                await refreshCues();
                await refreshProjects();
                toast(`${t('Đã thêm', 'Added')} ${r.length} ${t('tiết mục từ bộ nhạc mẫu', 'cues from template')}`, 'ok');
              }
            }}>
            <option value="">{t('Bộ nhạc mẫu…', 'Templates…')}</option>
            {templates.list.map((tp) => <option key={tp.id} value={tp.id}>{t('Thêm: ', 'Add: ')}{tp.name} ({tp.items.length})</option>)}
            <option value="manage">⚙ {t('Quản lý bộ nhạc mẫu…', 'Manage templates…')}</option>
          </select>
          <button className="btn" onClick={async () => {
            const c = await guard(() => api.addEmptyCue(pid, sel[sel.length - 1] ?? null));
            await refreshCues();
            if (c) useApp.setState({ selectedCueIds: [c.id], editCueId: c.id });
          }}>{sel.length ? t('Chèn tiết mục sau dòng chọn', 'Insert after selection') : t('Thêm tiết mục trống', 'Add empty cue')}</button>
          <button className="btn" onClick={async () => {
            const [f] = await api.pickFiles({ kind: 'sheet' });
            if (!f) return;
            const r = await guard(() => api.importCueSheet(pid, f));
            if (!r) return;
            await refreshCues();
            toast(`${t('Đã nhập', 'Imported')} ${r.items.length} ${t('tiết mục', 'cues')}`, 'ok');
            for (const e of r.errors.slice(0, 6)) toast(`${e.file}: ${e.error}`, 'warn', 7000);
          }}>{t('Nhập Excel/CSV', 'Import Excel/CSV')}</button>
          <button className="btn" onClick={async () => {
            const dest = await api.pickSaveFile(`${(project?.name ?? 'tiet-muc').replace(/[\\/:*?"<>|]/g, '_')}.xlsx`, [{ name: 'Excel', extensions: ['xlsx'] }, { name: 'CSV', extensions: ['csv'] }]);
            if (dest) await guard(() => api.exportCueSheet(pid, dest), t('Đã xuất danh sách', 'Exported'));
          }}>{t('Xuất Excel/CSV', 'Export Excel/CSV')}</button>
          <button className="btn" onClick={() => useApp.setState({ view: 'preshow' })}>{t('Kiểm tra file', 'Check files')}</button>
        </div>
      )}

      {sel.length > 0 && (
        <div className="selbar">
          <span>{sel.length} {t('đã chọn', 'selected')}</span>
          <button className="btn sm" onClick={() => void setStatus('played')}>✓ {t('Đã chạy', 'Played')}</button>
          <button className="btn sm" onClick={() => void setStatus('ready')}>{t('Sẵn sàng', 'Ready')}</button>
          <button className="btn sm" onClick={() => void setStatus('postponed')}>{t('Tạm hoãn', 'Postpone')}</button>
          <button className="btn sm" onClick={() => void setStatus('cancelled')}>{t('Hủy', 'Cancel')}</button>
          {!locked && <>
            <span className="colors">
              {CUE_COLORS.map((col) => (
                <button key={col || 'none'} className="color-dot" style={{ background: col || 'transparent' }} title={col || t('Không màu', 'No color')}
                  onClick={async () => {
                    for (const id of sel) await api.updateCue(id, { color: col });
                    await refreshCues();
                  }} />
              ))}
            </span>
            {sel.length === 1 && <button className="btn sm" onClick={async () => {
              const c = await guard(() => api.duplicateCue(sel[0]));
              await refreshCues();
              if (c) useApp.setState({ selectedCueIds: [c.id] });
            }}>{t('Sao chép', 'Duplicate')}</button>}
            <button className="btn sm danger" onClick={async () => {
              const paths = cues.filter((c) => sel.includes(c.id)).map((c) => c.file_path);
              if (!(await guardNotPlaying(paths))) return;
              if (!(await confirmDialog(t('Xóa tiết mục?', 'Delete cues?'), `${sel.length} ${t('tiết mục sẽ bị xóa khỏi danh sách (file nhạc không bị xóa).', 'cues will be removed (audio files are kept).')}`, t('Xóa', 'Delete'), true))) return;
              await guard(() => api.deleteCues(sel));
              useApp.setState({ selectedCueIds: [] });
              await refreshCues();
              await refreshProjects();
            }}>{t('Xóa', 'Delete')}</button>
          </>}
        </div>
      )}

      <div className="cues-body">
      <div className={'table-wrap' + (trackDropAt != null ? ' track-drop' : '')}
        onDragOver={(e) => {
          if (locked || !e.dataTransfer.types.includes('text/track-ids')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          const row = (e.target as HTMLElement).closest('tr[data-cue-id]') as HTMLElement | null;
          setTrackDropAt(row ? Number(row.dataset.cueId) : 'end');
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setTrackDropAt(null);
        }}
        onDrop={async (e) => {
          const raw = e.dataTransfer.getData('text/track-ids');
          setTrackDropAt(null);
          if (locked || !raw) return;
          e.preventDefault();
          e.stopPropagation();
          const row = (e.target as HTMLElement).closest('tr[data-cue-id]') as HTMLElement | null;
          await addTracksToProject(raw.split(',').map(Number).filter(Boolean), row ? Number(row.dataset.cueId) : null,
            (n) => `${t('Đã chèn', 'Inserted')} ${n} ${t('bài từ thư viện', 'library tracks')}`);
        }}>
        <table className="table cue-table fixed">
          <thead>
            <tr>
              <th style={{ width: 22 }}></th>
              <th style={{ width: 44 }}>STT</th>
              <th style={{ width: 40 }} title={t('Nút phát nhanh', 'Quick play')}>▶</th>
              <th style={{ width: '24%' }}>{t('Tên tiết mục', 'Cue')}</th>
              <th style={{ width: '14%' }}>{t('Biểu diễn / Bộ phận', 'Performer')}</th>
              <th style={{ width: 96 }}>{t('Loại', 'Type')}</th>
              <th style={{ width: '14%' }}>{t('File gốc', 'Source file')}</th>
              <th style={{ width: 66 }}>{t('Thời lượng', 'Length')}</th>
              <th style={{ width: 58 }}>{t('Âm lượng %', 'Vol %')}</th>
              <th style={{ width: 70 }}>{t('Bắt đầu', 'In')}</th>
              <th style={{ width: 70 }}>{t('Kết thúc', 'Out')}</th>
              <th style={{ width: 88 }}>{t('Trạng thái', 'Status')}</th>
              <th style={{ width: '16%' }}>{t('Ghi chú kỹ thuật', 'Tech note')}</th>
              <th style={{ width: 92 }}></th>
            </tr>
          </thead>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(e)}>
            <SortableContext items={shown.map((c) => c.id)} strategy={verticalListSortingStrategy}>
              <tbody>
                {shown.map((c) => (
                  <CueRow key={c.id} c={c} index={cues.indexOf(c)} selected={sel.includes(c.id)} armed={armed === c.id} dropMark={trackDropAt === c.id}
                    playing={playingCueId === c.id || playingB === c.id} locked={locked} dndDisabled={locked || filtering}
                    onSelect={select} onUpdate={update} />
                ))}
                {!shown.length && (
                  <tr><td colSpan={14} className="empty">
                    {cues.length ? t('Không có tiết mục phù hợp.', 'No matching cues.') : t('Kéo thả file nhạc hoặc video của chương trình vào đây, hoặc bấm "Thêm file". Video sẽ tự chuyển sang MP3 320 kbps.', 'Drop the show audio/video files here or click "Add files". Videos are converted to MP3 320 kbps automatically.')}
                  </td></tr>
                )}
              </tbody>
            </SortableContext>
          </DndContext>
        </table>
      </div>
      {picker && !locked && <LibraryPicker onClose={() => setPicker(false)} />}
      </div>
      {filtering && !locked && <div className="hint">{t('Đang lọc: tạm tắt kéo thả sắp xếp.', 'Filtering: drag-reorder disabled.')}</div>}
      {drag && <div className="drop-overlay">{t('Thả file để thêm tiết mục', 'Drop files to add cues')}</div>}
      {tplOpen && <TemplatesManager onClose={() => { setTplOpen(false); void templates.reload(); }} />}
      {editId != null && <CueEditor cueId={editId} onClose={() => useApp.setState({ editCueId: null })} />}
    </div>
  );
}

function CueRow({ c, index, selected, armed, playing, locked, dndDisabled, onSelect, onUpdate, dropMark }: {
  c: Cue; index: number; selected: boolean; armed: boolean; playing: boolean; locked: boolean; dndDisabled: boolean; dropMark?: boolean;
  onSelect: (c: Cue, e: React.MouseEvent) => void; onUpdate: (id: number, p: Partial<Cue>) => Promise<void>;
}) {
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: c.id, disabled: dndDisabled });
  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.6 : 1,
    boxShadow: c.color ? `inset 4px 0 0 ${c.color}` : undefined,
  };
  const len = Math.max(0, (c.end_at ?? c.duration) - c.start_at);
  const statusLabel: Record<CueStatus, string> = {
    ready: t('Sẵn sàng', 'Ready'), played: t('Đã chạy', 'Played'), cancelled: t('Đã hủy', 'Cancelled'), postponed: t('Tạm hoãn', 'Postponed'),
  };
  const cls = ['cue-row', `st-${c.status}`, selected ? 'sel' : '', armed ? 'armed' : '', playing ? 'playing' : '', c.needs_conversion ? 'conv' : '', dropMark ? 'drop-after' : ''].join(' ');
  return (
    <tr ref={setNodeRef} style={style} className={cls} data-cue-id={c.id} onClick={(e) => onSelect(c, e)}
      onDoubleClick={() => !locked && useApp.setState({ editCueId: c.id })}>
      <td className="handle" {...(dndDisabled ? {} : { ...attributes, ...listeners })} title={dndDisabled ? '' : t('Kéo để sắp xếp', 'Drag to reorder')}>{dndDisabled ? '' : '⋮⋮'}</td>
      <td className="mono stt">{armed && <span className="armed-dot">▸</span>}{pad2(index + 1)}</td>
      <td onClick={(e) => e.stopPropagation()}>
        <button className="btn sm play qp" data-testid={'play-cue-' + c.id} title={t('Phát ngay', 'Play now')} onClick={() => void playCue(c)}>▶</button>
      </td>
      <td>{locked ? <b>{c.title}</b> : <EditText className="cell-input bold" value={c.title} onCommit={(v) => void onUpdate(c.id, { title: v })} />}
        {c.deck === 'B' && <span className="tag b">B</span>}{c.loop ? <span className="tag">LOOP</span> : null}
        {c.track_uid ? <span className="tag lib" title={t('Bài từ thư viện nhạc', 'From the music library')}>♪</span> : null}
      </td>
      <td>{locked ? c.performer : <EditText className="cell-input" value={c.performer} onCommit={(v) => void onUpdate(c.id, { performer: v })} />}</td>
      <td>{locked ? c.cue_type : (
        <select className="cell-input" value={c.cue_type} onChange={(e) => void onUpdate(c.id, { cue_type: e.target.value })}>
          <option value=""></option>
          {[...new Set([...CUE_TYPES, c.cue_type].filter(Boolean))].map((x) => <option key={x}>{x}</option>)}
        </select>)}
      </td>
      <td className="small ellipsis" title={c.file_path || c.source_path}>
        {c.needs_conversion ? <span className="warn-text">⟳ {t('Cần chuyển đổi', 'Needs conversion')} · </span> : null}
        {!c.file_path && !c.needs_conversion ? <span className="muted">{t('(chưa có file)', '(no file)')}</span> : c.original_name || baseName(c.file_path)}
      </td>
      <td className="mono">{formatTime(len)}</td>
      <td>{locked ? Math.round(c.volume * 100) + '%' : (
        <EditText className="cell-input mono" value={String(Math.round(c.volume * 100))}
          onCommit={(v) => {
            const n = parseFloat(v);
            if (isFinite(n)) void onUpdate(c.id, { volume: Math.max(0, Math.min(150, n)) / 100 });
          }} />)}
      </td>
      <td>{locked ? formatTime(c.start_at) : <EditText className="cell-input mono" value={formatTime(c.start_at)} onCommit={(v) => {
        const n = parseTime(v);
        if (n != null) void onUpdate(c.id, { start_at: Math.min(n, c.duration || n) });
      }} />}</td>
      <td>{locked ? (c.end_at != null ? formatTime(c.end_at) : '') : <EditText className="cell-input mono" value={c.end_at != null ? formatTime(c.end_at) : ''} placeholder={formatTime(c.duration)} onCommit={(v) => {
        const n = parseTime(v);
        void onUpdate(c.id, { end_at: n != null && n > c.start_at ? n : null });
      }} />}</td>
      <td><span className={'status st-' + c.status}>{statusLabel[c.status]}</span></td>
      <td>{locked ? <span className="small">{c.tech_note}</span> : <EditText className="cell-input" value={c.tech_note} onCommit={(v) => void onUpdate(c.id, { tech_note: v })} />}</td>
      <td className="actions" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <button className="btn sm" title={t('Nghe thử (tai nghe)', 'Preview (headphones)')} disabled={!c.file_path} onClick={() => void preview('cue:' + c.id, c.title, c.file_path, c.start_at)}>🎧</button>
        {!locked && <button className="btn sm" title={t('Thiết lập Cue', 'Cue settings')} data-testid={'edit-cue-' + c.id} onClick={() => useApp.setState({ editCueId: c.id })}>⚙</button>}
        {!locked && c.needs_conversion && (
          <button className="btn sm" title={t('Chuyển đổi lại', 'Convert again')} onClick={async () => {
            const s = useApp.getState().settings!;
            await guard(() => api.enqueueConvert([{ input: c.source_path, format: s.convertFormat, replaceCueId: c.id }]), t('Đã đưa vào hàng chờ chuyển đổi', 'Queued for conversion'));
          }}>⟳</button>
        )}
      </td>
    </tr>
  );
}

export async function renameCueFilePrompt(c: Cue, t: (a: string, b: string) => string) {
  if (!(await guardNotPlaying([c.file_path]))) return;
  const n = await promptDialog(t('Đổi tên file vật lý', 'Rename physical file'), baseName(c.file_path).replace(/\.[^.]+$/, ''),
    t('Chỉ áp dụng cho bản sao trong thư mục dữ liệu của phần mềm. File gốc của bạn không bị thay đổi.', 'Only applies to the copy in the app data folder. Your original file is not changed.'));
  if (!n?.trim()) return;
  await guard(() => api.renameCueFile(c.id, n.trim()), t('Đã đổi tên file', 'File renamed'));
  await refreshCues();
}
