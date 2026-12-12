import { useEffect, useState } from 'react';
import { useApp, guard, confirmDialog } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import type { HistoryEntry } from '../../shared/types';

export function HistoryView() {
  const t = useT();
  const pid = useApp((s) => s.projectId);
  const [onlyProject, setOnlyProject] = useState(true);
  const [rows, setRows] = useState<HistoryEntry[]>([]);
  const load = async () => setRows(await api.listHistory(500, onlyProject ? pid : null));
  useEffect(() => {
    void load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [onlyProject, pid]);
  return (
    <div className="view">
      <div className="view-head">
        <h2>{t('Lịch sử phát', 'Play history')}</h2>
        <label className="check"><input type="checkbox" checked={onlyProject} onChange={(e) => setOnlyProject(e.target.checked)} /> {t('Chỉ dự án đang mở', 'Open project only')}</label>
        <button className="btn" onClick={async () => {
          const f = await api.pickSaveFile('lich-su-phat.csv', [{ name: 'CSV', extensions: ['csv'] }]);
          if (f) await guard(() => api.exportHistory(f, onlyProject ? pid : null), t('Đã xuất', 'Exported'));
        }}>{t('Xuất CSV', 'Export CSV')}</button>
        <button className="btn danger" onClick={async () => {
          if (await confirmDialog(t('Xóa toàn bộ lịch sử?', 'Clear all history?'), undefined, t('Xóa', 'Clear'), true)) {
            await api.clearHistory();
            await load();
          }
        }}>{t('Xóa lịch sử', 'Clear')}</button>
      </div>
      <div className="table-wrap">
        <table className="table compact">
          <thead><tr><th>{t('Thời điểm', 'Time')}</th><th>Deck</th><th>{t('Bài / tiết mục', 'Title')}</th><th>{t('Dự án', 'Project')}</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.id}><td className="mono small">{r.played_at}</td><td><span className="tag">{r.deck}</span></td><td>{r.title}</td><td className="small">{r.project_name}</td></tr>)}
            {!rows.length && <tr><td colSpan={4} className="empty">{t('Chưa có lịch sử.', 'No history.')}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
