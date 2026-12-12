import { useState } from 'react';
import { useApp, openProject, refreshProjects, guard, confirmDialog, promptDialog, toast } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { Field, Modal, fmtBytes } from '../components/ui';
import type { Project } from '../../shared/types';
import { useTemplates } from '../components/LibraryShared';

export function ProjectsView() {
  const t = useT();
  const projects = useApp((s) => s.projects);
  const pid = useApp((s) => s.projectId);
  const [edit, setEdit] = useState<Partial<Project> | null>(null);
  const [q, setQ] = useState('');
  const [tplId, setTplId] = useState(0);
  const templates = useTemplates();
  const list = projects.filter((p) => !q || (p.name + p.client + p.venue).toLowerCase().includes(q.toLowerCase()));

  const save = async () => {
    if (!edit) return;
    if (!edit.name?.trim()) return toast(t('Nhập tên chương trình', 'Enter a program name'), 'warn');
    const r = await guard(async () => (edit.id ? api.updateProject(edit.id, edit) : api.createProject(edit)));
    if (!r) return;
    setEdit(null);
    if (!edit.id && tplId) {
      const added = await guard(() => api.applyTemplate(r.id, tplId, null));
      if (added) toast(`${t('Đã thêm', 'Added')} ${added.length} ${t('tiết mục từ bộ nhạc mẫu', 'cues from the template')}`, 'ok');
    }
    await refreshProjects();
    if (!edit.id) await openProject(r.id);
  };

  return (
    <div className="view">
      <div className="view-head">
        <h2>{t('Dự án sự kiện', 'Event projects')}</h2>
        <input className="input search" placeholder={t('Tìm dự án…', 'Search projects…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" data-testid="new-project" onClick={() => {
          setTplId(0);
          void templates.reload();
          setEdit({ name: '', client: '', event_date: '', venue: '', tech_lead: '', notes: '' });
        }}>+ {t('Dự án mới', 'New project')}</button>
        <button className="btn" onClick={async () => {
          const [f] = await api.pickFiles({ kind: 'package' });
          if (!f) return;
          toast(t('Đang nhập gói dự án…', 'Importing package…'));
          const p = await guard(() => api.importPackage(f), t('Đã nhập gói dự án', 'Package imported'));
          if (p) {
            await refreshProjects();
            await openProject(p.id);
          }
        }}>{t('Nhập gói dự án (.keapack)', 'Import package (.keapack)')}</button>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>{t('Tên chương trình', 'Program')}</th><th>{t('Khách hàng', 'Client')}</th><th>{t('Ngày', 'Date')}</th>
            <th>{t('Địa điểm', 'Venue')}</th><th>{t('Kỹ thuật', 'Tech lead')}</th><th>{t('Tiết mục', 'Cues')}</th><th></th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id} className={p.id === pid ? 'sel' : ''} onDoubleClick={() => void openProject(p.id)}>
              <td><b>{p.name}</b></td><td>{p.client}</td><td>{p.event_date}</td><td>{p.venue}</td><td>{p.tech_lead}</td><td>{p.cue_count}</td>
              <td className="actions">
                <button className="btn sm primary" onClick={() => void openProject(p.id)}>{t('Mở', 'Open')}</button>
                <button className="btn sm" onClick={() => setEdit(p)}>{t('Sửa', 'Edit')}</button>
                <button className="btn sm" onClick={async () => {
                  const name = await promptDialog(t('Nhân bản dự án', 'Duplicate project'), p.name + ' (bản sao)', t('Tên dự án mới (trạng thái tiết mục được đặt lại "Sẵn sàng")', 'New name (cue statuses reset to Ready)'));
                  if (!name) return;
                  const np = await guard(() => api.duplicateProject(p.id, name), t('Đã nhân bản', 'Duplicated'));
                  if (np) await refreshProjects();
                }}>{t('Nhân bản', 'Duplicate')}</button>
                <button className="btn sm" onClick={async () => {
                  const dest = await api.pickSaveFile(p.name.replace(/[\\/:*?"<>|]/g, '_') + '.keapack', [{ name: 'Kimchi package', extensions: ['keapack'] }]);
                  if (!dest) return;
                  toast(t('Đang đóng gói…', 'Packing…'));
                  const r = await guard(() => api.exportPackage(p.id, dest));
                  if (r) toast(`${t('Đã đóng gói', 'Packed')} ${r.files} file · ${fmtBytes(r.bytes)}`, 'ok');
                }}>{t('Đóng gói', 'Package')}</button>
                <button className="btn sm danger" disabled={p.id === pid && !!useApp.getState().engine?.anythingPlaying()} onClick={async () => {
                  if (!(await confirmDialog(t('Xóa dự án?', 'Delete project?'), `${p.name} — ${t('danh sách tiết mục sẽ bị xóa. File nhạc trong thư mục dữ liệu vẫn được giữ.', 'the cue list will be deleted. Audio files are kept.')}`, t('Xóa', 'Delete'), true))) return;
                  await guard(() => api.deleteProject(p.id));
                  if (p.id === pid) await openProject(null, false);
                  await refreshProjects();
                }}>{t('Xóa', 'Delete')}</button>
              </td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={7} className="empty">{t('Chưa có dự án. Bấm "Dự án mới".', 'No projects. Click "New project".')}</td></tr>}
        </tbody>
      </table>

      {edit && (
        <Modal title={edit.id ? t('Sửa dự án', 'Edit project') : t('Dự án mới', 'New project')} onClose={() => setEdit(null)} footer={<>
          <button className="btn" onClick={() => setEdit(null)}>{t('Hủy', 'Cancel')}</button>
          <button className="btn primary" onClick={() => void save()} data-testid="save-project">{t('Lưu', 'Save')}</button>
        </>}>
          <div className="form-grid">
            <Field label={t('Tên chương trình *', 'Program name *')}><input className="input" autoFocus data-testid="project-name" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="FUKANG YEAR END PARTY 2026" /></Field>
            <Field label={t('Tên khách hàng', 'Client')}><input className="input" value={edit.client ?? ''} onChange={(e) => setEdit({ ...edit, client: e.target.value })} /></Field>
            <Field label={t('Ngày tổ chức', 'Event date')}><input className="input" type="date" value={edit.event_date ?? ''} onChange={(e) => setEdit({ ...edit, event_date: e.target.value })} /></Field>
            <Field label={t('Địa điểm', 'Venue')}><input className="input" value={edit.venue ?? ''} onChange={(e) => setEdit({ ...edit, venue: e.target.value })} /></Field>
            <Field label={t('Người phụ trách kỹ thuật', 'Technical lead')}><input className="input" value={edit.tech_lead ?? ''} onChange={(e) => setEdit({ ...edit, tech_lead: e.target.value })} /></Field>
          </div>
          {!edit.id && (
            <Field label={t('Bộ nhạc mẫu (tùy chọn)', 'Music template (optional)')}>
              <select className="input" value={tplId} data-testid="project-template" onChange={(e) => setTplId(Number(e.target.value))}>
                <option value={0}>{t('— Không dùng, tạo danh sách trống —', '— None, start empty —')}</option>
                {templates.list.map((tp) => <option key={tp.id} value={tp.id}>{tp.name} ({tp.items.length} {t('bài', 'items')})</option>)}
              </select>
            </Field>
          )}
          <Field label={t('Ghi chú chương trình', 'Program notes')}><textarea className="input" rows={4} value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        </Modal>
      )}
    </div>
  );
}
