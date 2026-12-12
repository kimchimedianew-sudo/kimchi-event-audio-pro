import { useEffect, useState } from 'react';
import { useApp, openProject } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import type { HistoryEntry } from '../../shared/types';
import { formatTime } from '../../shared/defaults';

export function HomeView() {
  const t = useT();
  const projects = useApp((s) => s.projects);
  const pid = useApp((s) => s.projectId);
  const cues = useApp((s) => s.cues);
  const tracks = useApp((s) => s.tracks);
  const info = useApp((s) => s.info);
  const [hist, setHist] = useState<HistoryEntry[]>([]);
  useEffect(() => {
    void api.listHistory(8).then(setHist);
  }, []);
  const p = projects.find((x) => x.id === pid);
  const total = cues.reduce((a, c) => a + (c.status !== 'cancelled' ? Math.max(0, (c.end_at ?? c.duration) - c.start_at) : 0), 0);
  const counts = {
    ready: cues.filter((c) => c.status === 'ready').length,
    played: cues.filter((c) => c.status === 'played').length,
    other: cues.filter((c) => c.status === 'cancelled' || c.status === 'postponed').length,
    conv: cues.filter((c) => c.needs_conversion).length,
  };
  return (
    <div className="view home">
      <h2>{t('Trang chủ', 'Home')}</h2>
      <div className="cards">
        <div className="card">
          <div className="card-title">{t('Dự án đang mở', 'Open project')}</div>
          {p ? (
            <>
              <div className="card-big">{p.name}</div>
              <div className="muted">{[p.client, p.event_date, p.venue].filter(Boolean).join(' · ')}</div>
              <div className="stats">
                <span>{cues.length} {t('tiết mục', 'cues')}</span>
                <span>{counts.ready} {t('chờ', 'ready')}</span>
                <span>{counts.played} {t('đã chạy', 'played')}</span>
                <span>{counts.other} {t('hủy/hoãn', 'cancelled/postponed')}</span>
                <span>{t('Tổng', 'Total')} {formatTime(total)}</span>
              </div>
              {counts.conv > 0 && <div className="warn-text">{counts.conv} {t('file video/định dạng chưa chuyển đổi', 'files still need conversion')}</div>}
              <div className="btn-row">
                <button className="btn primary" onClick={() => useApp.setState({ view: 'cues' })}>{t('Mở danh sách tiết mục', 'Open cue list')}</button>
                <button className="btn" onClick={() => useApp.setState({ view: 'preshow' })}>{t('Kiểm tra trước show', 'Pre-show check')}</button>
              </div>
            </>
          ) : (
            <>
              <p className="muted">{t('Chưa mở dự án nào.', 'No project open.')}</p>
              <button className="btn primary" onClick={() => useApp.setState({ view: 'projects' })}>{t('Tạo / mở dự án', 'Create / open a project')}</button>
            </>
          )}
        </div>
        <div className="card">
          <div className="card-title">{t('Dự án gần đây', 'Recent projects')}</div>
          {projects.slice(0, 6).map((x) => (
            <button key={x.id} className="list-btn" onClick={() => void openProject(x.id)}>
              <span>{x.name}</span><span className="muted small">{x.event_date} · {x.cue_count ?? 0} {t('tiết mục', 'cues')}</span>
            </button>
          ))}
          {!projects.length && <p className="muted">{t('Chưa có dự án.', 'No projects yet.')}</p>}
        </div>
        <div className="card">
          <div className="card-title">{t('Phát gần đây', 'Recently played')}</div>
          {hist.map((h) => (
            <div key={h.id} className="hist-row"><span className="mono small">{h.played_at.slice(11, 19)}</span> <span className="tag">{h.deck}</span> {h.title}</div>
          ))}
          {!hist.length && <p className="muted">{t('Chưa có lịch sử.', 'No history yet.')}</p>}
        </div>
        <div className="card">
          <div className="card-title">{t('Hệ thống', 'System')}</div>
          <div className="kv"><span>{t('Phiên bản', 'Version')}</span><span>{info?.version}</span></div>
          <div className="kv"><span>{t('Nền tảng', 'Platform')}</span><span>{info?.platform} / {info?.arch}</span></div>
          <div className="kv"><span>{t('Thư viện', 'Library')}</span><span>{tracks.length} {t('bài', 'tracks')}</span></div>
          <div className="kv"><span>FFmpeg</span><span className={info?.ffmpeg.ok ? '' : 'err-text'}>{info?.ffmpeg.ok ? `${info.ffmpeg.version} (${info.ffmpeg.license})` : t('Không tìm thấy', 'Not found')}</span></div>
          <div className="kv"><span>{t('Dữ liệu', 'Data')}</span><span className="small ellipsis" title={info?.dataDir}>{info?.dataDir}</span></div>
        </div>
      </div>
      <div className="card tips">
        <div className="card-title">{t('Quy trình gợi ý', 'Suggested workflow')}</div>
        <ol>
          <li>{t('Tạo dự án sự kiện → kéo thả nhạc/video của chương trình vào Danh sách tiết mục (video tự chuyển sang MP3).', 'Create a project → drop the show audio/video into the cue list (videos convert to MP3 automatically).')}</li>
          <li>{t('Sắp xếp thứ tự, đặt âm lượng, điểm bắt đầu/kết thúc, fade, ghi chú lệnh đạo diễn.', 'Order cues, set volume, in/out points, fades and director notes.')}</li>
          <li>{t('Chạy "Kiểm tra trước show", chọn thiết bị Program và tai nghe Preview trong Cài đặt.', 'Run the pre-show check and choose Program and Preview devices in Settings.')}</li>
          <li>{t('Bật SHOW MODE khi vào chương trình: Space = Play/Pause, Enter = phát tiết mục đang chọn, Shift+Esc = PANIC.', 'Turn on SHOW MODE: Space = Play/Pause, Enter = fire selected cue, Shift+Esc = PANIC.')}</li>
        </ol>
      </div>
    </div>
  );
}
