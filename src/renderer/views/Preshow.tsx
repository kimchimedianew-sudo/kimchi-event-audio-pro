import { useState } from 'react';
import { useApp } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { engine } from '../controller';
import type { CheckItem } from '../../shared/types';

export function PreshowView() {
  const t = useT();
  const pid = useApp((s) => s.projectId);
  const [items, setItems] = useState<CheckItem[] | null>(null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    setRunning(true);
    setItems(null);
    try {
      const s = useApp.getState().settings!;
      const info = useApp.getState().info!;
      const e = engine();
      const out: CheckItem[] = [];
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      // program device
      if (e.deviceLost === 'program') out.push({ level: 'error', key: 'prog', title: 'Program Output', detail: t('Thiết bị đã mất kết nối', 'Device disconnected') });
      else if (!s.programDeviceId) out.push({ level: 'warn', key: 'prog', title: 'Program Output', detail: t('Đang dùng thiết bị mặc định của hệ thống — nên chọn cụ thể card âm thanh/đầu ra ra mixer', 'Using the system default — choose the specific interface feeding the mixer') });
      else if (!devs.some((d) => d.deviceId === s.programDeviceId)) out.push({ level: 'error', key: 'prog', title: 'Program Output', detail: t('Không tìm thấy thiết bị: ', 'Device not found: ') + s.programDeviceLabel });
      else out.push({ level: 'ok', key: 'prog', title: 'Program Output', detail: s.programDeviceLabel });
      // preview device
      const pv = e.canPreview(devs);
      out.push(pv.ok
        ? { level: 'ok', key: 'prev', title: t('Thiết bị nghe thử', 'Preview device'), detail: s.previewDeviceLabel }
        : { level: 'warn', key: 'prev', title: t('Thiết bị nghe thử', 'Preview device'), detail: pv.reason === 'SAME_DEVICE' ? t('Trùng với loa sân khấu — nghe thử bị chặn', 'Same as Program — preview blocked') : pv.reason === 'PREVIEW_DEVICE_MISSING' ? t('Không tìm thấy tai nghe đã chọn', 'Selected headphones not found') : t('Chưa chọn tai nghe nghe thử', 'No preview device selected') });
      // volumes
      const snap = e.getSnapshot();
      if (snap.muted) out.push({ level: 'error', key: 'vol', title: t('Âm lượng tổng', 'Master volume'), detail: t('Đang MUTE', 'MUTED') });
      else if (s.masterVolume < 0.3) out.push({ level: 'warn', key: 'vol', title: t('Âm lượng tổng', 'Master volume'), detail: `${Math.round(s.masterVolume * 100)}% — ${t('khá nhỏ', 'quite low')}` });
      else if (s.masterVolume > 1) out.push({ level: 'warn', key: 'vol', title: t('Âm lượng tổng', 'Master volume'), detail: `${Math.round(s.masterVolume * 100)}%` });
      else out.push({ level: 'ok', key: 'vol', title: t('Âm lượng tổng', 'Master volume'), detail: `${Math.round(s.masterVolume * 100)}%` });
      out.push(info.ffmpeg.ok ? { level: 'ok', key: 'ff', title: 'FFmpeg', detail: info.ffmpeg.version } : { level: 'warn', key: 'ff', title: 'FFmpeg', detail: t('Không có — không chuyển đổi/kiểm tra giải mã được', 'Missing — conversion/decode checks unavailable') });
      const jobs = useApp.getState().jobs.filter((j) => j.status === 'running' || j.status === 'queued');
      if (jobs.length) out.push({ level: 'warn', key: 'jobs', title: t('Chuyển đổi', 'Conversion'), detail: `${jobs.length} ${t('file đang chờ/đang chuyển đổi', 'files still converting')}` });
      setItems(out);
      if (pid) {
        const files = await api.preshowFiles(pid);
        setItems([...out, ...files]);
      } else setItems([...out, { level: 'warn', key: 'proj', title: t('Dự án', 'Project'), detail: t('Chưa mở dự án nào', 'No project open') }]);
    } finally {
      setRunning(false);
    }
  };

  const errs = items?.filter((i) => i.level === 'error') ?? [];
  const warns = items?.filter((i) => i.level === 'warn') ?? [];
  const oks = items?.filter((i) => i.level === 'ok') ?? [];
  const overall = !items ? null : errs.length ? 'error' : warns.length ? 'warn' : 'ok';

  return (
    <div className="view preshow">
      <div className="view-head">
        <h2>PRE-SHOW CHECK</h2>
        <button className="btn primary" disabled={running} onClick={() => void run()} data-testid="run-preshow">{running ? t('Đang kiểm tra (giải mã toàn bộ file)…', 'Checking (decoding every file)…') : t('Chạy kiểm tra', 'Run check')}</button>
      </div>
      <p className="muted small">{t('Kiểm tra: file tồn tại, giải mã được, video chưa chuyển đổi, âm lượng bất thường/méo tiếng, tiết mục chưa có nhạc, thiết bị Program/Preview, âm lượng tổng, dung lượng lưu trữ, tình trạng sao lưu.', 'Checks files exist and decode, unconverted videos, abnormal loudness/clipping, cues without audio, Program/Preview devices, master volume, disk space and backups.')}</p>
      {overall && (
        <div className={'overall ' + overall} data-testid="preshow-overall">
          {overall === 'ok' ? t('SẴN SÀNG', 'READY') : overall === 'warn' ? t('CẢNH BÁO', 'WARNINGS') : t('LỖI CẦN XỬ LÝ', 'ERRORS TO FIX')}
          <span>{errs.length} {t('lỗi', 'errors')} · {warns.length} {t('cảnh báo', 'warnings')} · {oks.length} OK</span>
        </div>
      )}
      {items && (
        <div className="checks">
          {[...errs, ...warns, ...oks].map((i, n) => (
            <div key={n} className={'check-item ' + i.level}>
              <span className="check-icon">{i.level === 'ok' ? '✓' : i.level === 'warn' ? '!' : '✕'}</span>
              <span className="check-title">{i.title}</span>
              <span className="check-detail">{i.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
