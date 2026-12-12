import { useEffect, useMemo, useState } from 'react';
import { useApp, refreshCues, refreshLibrary, refreshProjects, guard, confirmDialog, promptDialog, toast } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { Modal } from './ui';
import { preview } from '../controller';
import type { Category, MusicTemplate, StyleGroup, TemplateItem, Track } from '../../shared/types';
import { formatTime } from '../../shared/defaults';

export type GroupTab = '' | StyleGroup;
export type CatSel = 'all' | 'fav' | 'none' | number;

/** TẤT CẢ / CỔ ĐIỂN / HIỆN ĐẠI tabs. */
export function GroupTabs({ value, onChange, counts }: { value: GroupTab; onChange: (g: GroupTab) => void; counts?: Record<string, number> }) {
  const t = useT();
  const items: [GroupTab, string][] = [['', t('TẤT CẢ', 'ALL')], ['traditional', t('CỔ ĐIỂN', 'CLASSIC')], ['modern', t('HIỆN ĐẠI', 'MODERN')]];
  return (
    <div className="group-tabs" role="tablist">
      {items.map(([g, label]) => (
        <button key={g || 'all'} role="tab" aria-selected={value === g} data-testid={'group-tab-' + (g || 'all')}
          className={'gtab' + (value === g ? ' on' : '') + (g ? ' ' + g : '')} onClick={() => onChange(g)}>
          {label}{counts && <span className="gcount">{counts[g || 'all'] ?? 0}</span>}
        </button>
      ))}
    </div>
  );
}

export function GroupBadge({ g }: { g: Track['style_group'] }) {
  const t = useT();
  if (!g) return null;
  return <span className={'gbadge ' + g}>{g === 'traditional' ? t('Cổ điển', 'Classic') : t('Hiện đại', 'Modern')}</span>;
}

export function matchesTrack(x: Track, f: { group: GroupTab; cat: CatSel; q: string }) {
  if (f.group && x.style_group !== f.group) return false;
  if (f.cat === 'fav' && !x.favorite) return false;
  if (f.cat === 'none' && x.category_ids.length) return false;
  if (typeof f.cat === 'number' && !x.category_ids.includes(f.cat)) return false;
  if (f.q) {
    const s = (x.title + ' ' + x.artist + ' ' + x.original_name + ' ' + x.notes).toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every((w) => s.includes(w))) return false;
  }
  return true;
}

export function catLabel(c: Category | undefined, lang: string) {
  return c ? (lang === 'en' && c.name_en ? c.name_en : c.name_vi) : '';
}

/** Adds library tracks to the open project (never starts playback). after = null → end of the list. */
export async function addTracksToProject(trackIds: number[], after: number | null, msg: (n: number) => string) {
  const pid = useApp.getState().projectId;
  if (!pid || !trackIds.length) return;
  const r = await guard(() => api.addCuesFromTracks(pid, trackIds, after));
  if (!r) return;
  await refreshCues();
  await refreshProjects();
  toast(msg(r.length), 'ok');
}

// ---------------------------------------------------------------------------------------------------------------
/** Docked panel inside the cue list: browse the library, preview, multi-select, add / insert, or drag rows into the list. */
export function LibraryPicker({ onClose }: { onClose: () => void }) {
  const t = useT();
  const tracks = useApp((s) => s.tracks);
  const cats = useApp((s) => s.categories);
  const lang = useApp((s) => s.settings!.language);
  const selCues = useApp((s) => s.selectedCueIds);
  const [group, setGroup] = useState<GroupTab>('');
  const [cat, setCat] = useState<CatSel>('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<number[]>([]);
  useEffect(() => {
    if (!tracks.length) void refreshLibrary();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const list = tracks.filter((x) => matchesTrack(x, { group, cat, q }));
  const counts = { all: tracks.length, traditional: tracks.filter((x) => x.style_group === 'traditional').length, modern: tracks.filter((x) => x.style_group === 'modern').length };
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const added = (n: number) => `${t('Đã thêm', 'Added')} ${n} ${t('bài vào chương trình', 'tracks to the program')}`;
  const after = selCues.length ? selCues[selCues.length - 1] : null;

  return (
    <aside className="lib-picker" data-testid="lib-picker">
      <div className="lp-head">
        <b>{t('Thư viện nhạc', 'Music library')}</b>
        <button className="btn sm ghost" onClick={onClose} title={t('Đóng', 'Close')}>✕</button>
      </div>
      <GroupTabs value={group} onChange={(g) => { setGroup(g); setSel([]); }} counts={counts} />
      <div className="lp-filters">
        <select className="input sm" value={String(cat)} data-testid="lp-cat" onChange={(e) => {
          const v = e.target.value;
          setCat(v === 'all' || v === 'fav' || v === 'none' ? v : Number(v));
        }}>
          <option value="all">{t('Mọi mục đích sử dụng', 'All purposes')}</option>
          <option value="fav">★ {t('Yêu thích', 'Favorites')}</option>
          {cats.map((c) => {
            const n = tracks.filter((x) => x.category_ids.includes(c.id) && (!group || x.style_group === group)).length;
            return <option key={c.id} value={c.id}>{catLabel(c, lang)}{n ? ` (${n})` : ''}</option>;
          })}
        </select>
        <input className="input sm" placeholder={t('Tìm tên bài…', 'Search…')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="lp-search" />
      </div>
      <div className="lp-list">
        {list.map((x) => (
          <div key={x.id} className={'lp-row' + (sel.includes(x.id) ? ' sel' : '') + (x.file_missing ? ' missing' : '')} draggable
            data-testid={'lp-track-' + x.id}
            title={t('Kéo vào danh sách tiết mục để chèn', 'Drag into the cue list to insert')}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/track-ids', (sel.includes(x.id) ? sel : [x.id]).join(','));
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => toggle(x.id)}>
            <input type="checkbox" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} onClick={(e) => e.stopPropagation()} />
            <div className="lp-title">
              <div className="ellipsis">{x.favorite ? <span className="fav on">★</span> : null}{x.title}</div>
              <div className="lp-meta"><GroupBadge g={x.style_group} /> <span className="mono">{formatTime(x.duration)}</span></div>
            </div>
            <button className="btn sm" title={t('Nghe thử (tai nghe)', 'Preview (headphones)')} onClick={(e) => {
              e.stopPropagation();
              void preview('track:' + x.id, x.title, x.file_path);
            }}>🎧</button>
          </div>
        ))}
        {!list.length && <div className="empty small">{group === 'modern' && !counts.modern
          ? t('Chưa có nhạc hiện đại. Thêm nhạc trong mục Thư viện (chọn tab HIỆN ĐẠI rồi Nhập nhạc).', 'No modern music yet. Add some in the Library (MODERN tab → Import).')
          : t('Không có bài phù hợp.', 'No matching tracks.')}</div>}
      </div>
      <div className="lp-foot">
        <span className="small muted">{sel.length ? `${sel.length} ${t('bài đã chọn', 'selected')}` : t('Chọn bài, hoặc kéo thả vào danh sách', 'Select, or drag into the list')}</span>
        <div className="lp-actions">
          <button className="btn sm primary" disabled={!sel.length} data-testid="lp-add-end" onClick={async () => {
            await addTracksToProject(sel, null, added);
            setSel([]);
          }}>{t('Thêm vào cuối', 'Add to end')}</button>
          <button className="btn sm" disabled={!sel.length || after == null} data-testid="lp-insert" onClick={async () => {
            await addTracksToProject(sel, after, added);
            setSel([]);
          }}>{t('Chèn sau dòng đang chọn', 'Insert after selection')}</button>
        </div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------------------------------------------
type DraftItem = Partial<TemplateItem> & { k: string };

/** Create / edit / delete music templates (bộ nhạc mẫu). */
export function TemplatesManager({ onClose }: { onClose: () => void }) {
  const t = useT();
  const tracks = useApp((s) => s.tracks);
  const pid = useApp((s) => s.projectId);
  const [list, setList] = useState<MusicTemplate[]>([]);
  const [cur, setCur] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [items, setItems] = useState<DraftItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<GroupTab>('');
  const byUid = useMemo(() => new Map(tracks.map((x) => [x.uid, x])), [tracks]);

  const load = async (select?: number | null) => {
    const l = (await guard(() => api.listTemplates())) ?? [];
    setList(l);
    const id = select !== undefined ? select : cur ?? l[0]?.id ?? null;
    const tp = l.find((x) => x.id === id) ?? null;
    setCur(tp?.id ?? null);
    setName(tp?.name ?? '');
    setItems((tp?.items ?? []).map((it) => ({ ...it, k: String(it.id) })));
    setDirty(false);
  };
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (id: number) => {
    if (dirty && !(await confirmDialog(t('Bỏ thay đổi chưa lưu?', 'Discard unsaved changes?'), '', t('Bỏ', 'Discard'), true))) return;
    await load(id);
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const n = [...items];
    [n[i], n[j]] = [n[j], n[i]];
    setItems(n);
    setDirty(true);
  };
  const save = async () => {
    if (cur == null) return;
    await guard(async () => {
      await api.renameTemplate(cur, name);
      await api.setTemplateItems(cur, items.map(({ track_uid, title, cue_type, tech_note }) => ({ track_uid, title, cue_type, tech_note })));
    }, t('Đã lưu bộ nhạc mẫu', 'Template saved'));
    await load(cur);
  };
  const candidates = tracks.filter((x) => matchesTrack(x, { group, cat: 'all', q })).slice(0, 200);

  return (
    <Modal title={t('Bộ nhạc mẫu', 'Music templates')} onClose={onClose} wide footer={<>
      <span className="small muted" style={{ marginRight: 'auto' }}>{t('Bộ nhạc mẫu chỉ lưu liên kết tới bài trong thư viện, không sao chép file.', 'Templates link to library tracks; no files are copied.')}</span>
      <button className="btn" onClick={onClose}>{t('Đóng', 'Close')}</button>
      <button className="btn primary" disabled={!dirty || cur == null} data-testid="tpl-save" onClick={() => void save()}>{t('Lưu', 'Save')}</button>
    </>}>
      <div className="tpl-grid">
        <div className="tpl-list">
          {list.map((tp) => (
            <button key={tp.id} className={'cat' + (tp.id === cur ? ' active' : '')} onClick={() => void pick(tp.id)}>
              <span className="ellipsis">{tp.name}</span><span className="count">{tp.items.length}</span>
            </button>
          ))}
          {!list.length && <div className="small muted">{t('Chưa có bộ nhạc mẫu.', 'No templates yet.')}</div>}
          <button className="btn sm" data-testid="tpl-new" onClick={async () => {
            const n = await promptDialog(t('Bộ nhạc mẫu mới', 'New template'), '', t('Tên, ví dụ: Bộ nhạc lễ khánh thành', 'Name, e.g. Opening ceremony set'));
            if (!n?.trim()) return;
            const tp = await guard(() => api.createTemplate(n, []));
            if (tp) await load(tp.id);
          }}>+ {t('Tạo bộ mới', 'New template')}</button>
          {pid && <button className="btn sm" data-testid="tpl-from-project" onClick={async () => {
            const pname = useApp.getState().projects.find((p) => p.id === pid)?.name ?? '';
            const n = await promptDialog(t('Lưu dự án đang mở thành bộ nhạc mẫu', 'Save open project as template'), pname, t('Tên bộ nhạc mẫu', 'Template name'));
            if (!n?.trim()) return;
            const tp = await guard(() => api.templateFromProject(pid, n), t('Đã tạo bộ nhạc mẫu từ dự án', 'Template created from project'));
            if (tp) await load(tp.id);
          }}>{t('Lưu từ dự án đang mở', 'From open project')}</button>}
        </div>

        {cur != null ? (
          <div className="tpl-edit">
            <div className="row">
              <input className="input" value={name} data-testid="tpl-name" onChange={(e) => { setName(e.target.value); setDirty(true); }} />
              <button className="btn sm danger" onClick={async () => {
                if (!(await confirmDialog(t('Xóa bộ nhạc mẫu?', 'Delete template?'), t('Các dự án đã tạo và bài trong thư viện không bị ảnh hưởng.', 'Existing projects and library tracks are not affected.'), t('Xóa', 'Delete'), true))) return;
                await guard(() => api.deleteTemplate(cur));
                await load(null);
              }}>{t('Xóa bộ', 'Delete')}</button>
            </div>
            <div className="tpl-items" data-testid="tpl-items">
              {items.map((it, i) => {
                const tr = it.track_uid ? byUid.get(it.track_uid) : null;
                return (
                  <div key={it.k} className="tpl-item">
                    <span className="mono muted">{String(i + 1).padStart(2, '0')}</span>
                    <span className="ellipsis grow">
                      {it.track_uid ? (tr ? <>{it.title || tr.title} <GroupBadge g={tr.style_group} /></> : <span className="warn-text">{t('Bài không còn trong thư viện', 'Track no longer in library')}</span>)
                        : <><span className="tag">{t('Dòng trống', 'Placeholder')}</span> {it.title}</>}
                    </span>
                    <button className="mini" onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                    <button className="mini" onClick={() => move(i, 1)} disabled={i === items.length - 1}>↓</button>
                    <button className="mini" onClick={() => { setItems(items.filter((_, j) => j !== i)); setDirty(true); }}>✕</button>
                  </div>
                );
              })}
              {!items.length && <div className="small muted">{t('Thêm bài từ danh sách bên dưới.', 'Add tracks from the list below.')}</div>}
            </div>
            <div className="row">
              <button className="btn sm" onClick={async () => {
                const n = await promptDialog(t('Dòng trống (tiết mục chưa có nhạc)', 'Placeholder row'), t('Tiết mục văn nghệ', 'Performance'));
                if (!n?.trim()) return;
                setItems([...items, { k: 'n' + Date.now(), track_uid: null, title: n.trim() }]);
                setDirty(true);
              }}>+ {t('Dòng trống (tiết mục biểu diễn)', 'Placeholder row')}</button>
            </div>
            <div className="tpl-add">
              <GroupTabs value={group} onChange={setGroup} />
              <input className="input sm" placeholder={t('Tìm bài để thêm…', 'Find a track to add…')} value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="tpl-cands">
                {candidates.map((x) => (
                  <div key={x.id} className="tpl-item">
                    <span className="ellipsis grow">{x.title} <GroupBadge g={x.style_group} /></span>
                    <span className="mono small">{formatTime(x.duration)}</span>
                    <button className="btn sm" onClick={() => void preview('track:' + x.id, x.title, x.file_path)}>🎧</button>
                    <button className="btn sm primary" data-testid={'tpl-add-' + x.id} onClick={() => { setItems([...items, { k: 'n' + Date.now() + x.id, track_uid: x.uid, title: '' }]); setDirty(true); }}>+</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : <div className="muted">{t('Chọn hoặc tạo một bộ nhạc mẫu.', 'Select or create a template.')}</div>}
      </div>
    </Modal>
  );
}

/** Select of templates; used in the new-project dialog and the cue list toolbar. */
export function useTemplates() {
  const [list, setList] = useState<MusicTemplate[]>([]);
  const reload = async () => setList((await api.listTemplates().catch(() => [])) as MusicTemplate[]);
  useEffect(() => {
    void reload();
  }, []);
  return { list, reload };
}
