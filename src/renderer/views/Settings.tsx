import { useEffect, useState } from 'react';
import { useApp, saveSettings, guard, confirmDialog, toast } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { Field, Slider, fmtBytes, pct } from '../components/ui';
import { applyEngineSettings, engine } from '../controller';
import { comboFromEvent, displayCombo } from '../hotkeys';
import type { BackupInfo, Pad, QuickSlot, Settings } from '../../shared/types';
import { DEFAULT_HOTKEYS, DEFAULT_QUICK_SLOTS } from '../../shared/defaults';

export function SettingsView() {
  const t = useT();
  const s = useApp((x) => x.settings)!;
  const info = useApp((x) => x.info)!;
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [disk, setDisk] = useState<{ free: number; total: number } | null>(null);

  const loadDevices = async () => setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput'));
  useEffect(() => {
    void loadDevices();
    void api.listBackups().then(setBackups);
    void api.diskFree().then(setDisk);
    navigator.mediaDevices.addEventListener('devicechange', loadDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', loadDevices);
  }, []);

  const save = async (patch: Partial<Settings>) => {
    const ns = await saveSettings(patch);
    applyEngineSettings(engine(), ns);
    return ns;
  };
  const devLabel = (id: string) => devices.find((d) => d.deviceId === id)?.label || '';

  return (
    <div className="view settings">
      <h2>{t('Cài đặt', 'Settings')}</h2>

      <section className="card">
        <h3>{t('Thiết bị âm thanh', 'Audio devices')}</h3>
        <div className="form-grid">
          <Field label={t('Program Output (loa sân khấu)', 'Program Output (stage)')}>
            <select className="input" value={s.programDeviceId} data-testid="program-device" onChange={async (e) => {
              const id = e.target.value;
              if (engine().anythingPlaying() && !(await confirmDialog(t('Đổi thiết bị khi đang phát?', 'Change device while playing?'), t('Âm thanh sẽ chuyển ngay sang thiết bị mới.', 'Audio will move to the new device immediately.'), t('Đổi', 'Change'), true))) return;
              await guard(async () => {
                await engine().setProgramDevice(id);
                await engine().reconnectProgram();
                await save({ programDeviceId: id, programDeviceLabel: id ? devLabel(id) : '' });
              });
            }}>
              <option value="">{t('Mặc định của hệ thống', 'System default')}</option>
              {devices.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 12)}</option>)}
            </select>
          </Field>
          <Field label={t('Preview Output (tai nghe nghe thử)', 'Preview Output (headphones)')} hint={t('Phải khác thiết bị Program. Nếu trùng, phần mềm sẽ chặn nghe thử.', 'Must differ from Program. If the same, preview is blocked.')}>
            <select className="input" value={s.previewDeviceId} onChange={async (e) => {
              const id = e.target.value;
              await engine().setPreviewDevice(id);
              await save({ previewDeviceId: id, previewDeviceLabel: id ? devLabel(id) : '' });
            }}>
              <option value="">{t('— Không dùng nghe thử —', '— No preview —')}</option>
              {devices.filter((d) => d.deviceId !== 'communications').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || d.deviceId.slice(0, 12)}</option>)}
            </select>
          </Field>
          <Field label={t('Độ trễ / ổn định', 'Latency / stability')} hint={t('Áp dụng sau khi khởi động lại phần mềm', 'Applies after restart')}>
            <select className="input" value={s.latencyHint} onChange={(e) => void save({ latencyHint: e.target.value as Settings['latencyHint'] })}>
              <option value="interactive">{t('Thấp (phản hồi nhanh nhất)', 'Low (fastest)')}</option>
              <option value="balanced">{t('Cân bằng (khuyến nghị)', 'Balanced (recommended)')}</option>
              <option value="playback">{t('Ổn định tối đa (máy yếu)', 'Max stability (slow PCs)')}</option>
            </select>
          </Field>
        </div>
        <div className="row">
          <button className="btn sm" onClick={() => void loadDevices()}>{t('Làm mới danh sách', 'Refresh list')}</button>
          {s.programDeviceId && !devices.some((d) => d.deviceId === s.programDeviceId) && <span className="err-text">{t('Thiết bị Program đã chọn hiện không kết nối:', 'Selected Program device not connected:')} {s.programDeviceLabel}</span>}
        </div>
      </section>

      <section className="card">
        <h3>{t('Phát nhạc', 'Playback')}</h3>
        <div className="form-grid four">
          <Field label={t('Fade In/Out thủ công (F8/F9), giây', 'Manual fade (F8/F9), s')}><input className="input" type="number" min={0.5} max={20} step={0.5} value={s.manualFadeSeconds} onChange={(e) => void save({ manualFadeSeconds: Number(e.target.value) })} /></Field>
          <Field label={t('Crossfade, giây', 'Crossfade, s')}><input className="input" type="number" min={0} max={15} step={0.5} value={s.crossfadeSeconds} onChange={(e) => void save({ crossfadeSeconds: Number(e.target.value) })} /></Field>
          <Field label={t('Cảnh báo sắp hết bài, giây', 'Ending warning, s')}><input className="input" type="number" min={3} max={120} value={s.warnSeconds} onChange={(e) => void save({ warnSeconds: Number(e.target.value) })} /></Field>
          <Field label={t('Fade mặc định cho tiết mục mới (vào/ra)', 'Default cue fades (in/out)')}>
            <div className="row">
              <input className="input xs" type="number" min={0} step={0.5} value={s.defaultFadeIn} onChange={(e) => void save({ defaultFadeIn: Number(e.target.value) })} />
              <input className="input xs" type="number" min={0} step={0.5} value={s.defaultFadeOut} onChange={(e) => void save({ defaultFadeOut: Number(e.target.value) })} />
            </div>
          </Field>
        </div>
        <label className="check"><input type="checkbox" checked={s.duckEnabled} onChange={(e) => void save({ duckEnabled: e.target.checked })} /> {t('Tự giảm nhạc nền (Deck B) khi phát Deck A hoặc hiệu ứng, sau đó khôi phục', 'Duck Deck B while Deck A or SFX play, then restore')}</label>
        <div className="form-grid">
          <Field label={t('Mức nhạc nền khi giảm', 'Ducked level')}><Slider value={s.duckLevel} max={1} onChange={(v) => void save({ duckLevel: v })} format={pct} /></Field>
          <Field label={t('Thời gian giảm / khôi phục (giây)', 'Duck attack / release (s)')}>
            <div className="row">
              <input className="input xs" type="number" min={0.05} step={0.1} value={s.duckAttack} onChange={(e) => void save({ duckAttack: Number(e.target.value) })} />
              <input className="input xs" type="number" min={0.1} step={0.1} value={s.duckRelease} onChange={(e) => void save({ duckRelease: Number(e.target.value) })} />
            </div>
          </Field>
        </div>
      </section>

      <section className="card">
        <h3>{t('Nhập file & chuyển đổi', 'Import & conversion')}</h3>
        <label className="check"><input type="checkbox" checked={s.copyOnImport} onChange={(e) => void save({ copyOnImport: e.target.checked })} /> {t('Sao chép file vào thư mục dữ liệu của phần mềm khi nhập (khuyến nghị — không phụ thuộc USB/Desktop)', 'Copy files into the app data folder on import (recommended)')}</label>
        <label className="check"><input type="checkbox" checked={s.autoConvertVideo} onChange={(e) => void save({ autoConvertVideo: e.target.checked })} /> {t('Tự động chuyển video/định dạng không hỗ trợ sang âm thanh khi nhập', 'Auto-convert video/unsupported formats on import')}</label>
        <div className="form-grid">
          <Field label={t('Định dạng chuyển đổi mặc định', 'Default conversion format')}>
            <select className="input" value={s.convertFormat} onChange={(e) => void save({ convertFormat: e.target.value as Settings['convertFormat'] })}>
              <option value="mp3">MP3 320 kbps · 48 kHz</option><option value="wav16">WAV 16-bit · 48 kHz</option><option value="wav24">WAV 24-bit · 48 kHz</option>
            </select>
          </Field>
          <Field label={t('Mục tiêu chuẩn hóa (LUFS)', 'Normalize target (LUFS)')}><input className="input" type="number" value={s.normalizeTarget} onChange={(e) => void save({ normalizeTarget: Number(e.target.value) })} /></Field>
        </div>
        <div className="kv"><span>FFmpeg</span><span className={info.ffmpeg.ok ? '' : 'err-text'}>{info.ffmpeg.ok ? `${info.ffmpeg.version} · ${info.ffmpeg.license} · ${info.ffmpeg.path}` : t('Không tìm thấy', 'Not found')}</span></div>
        <Field label={t('Đường dẫn FFmpeg tùy chỉnh (để trống = dùng bản đi kèm)', 'Custom FFmpeg path (empty = bundled)')} hint={t('Áp dụng sau khi khởi động lại', 'Applies after restart')}>
          <div className="row">
            <input className="input" value={s.ffmpegPath} readOnly />
            <button className="btn sm" onClick={async () => {
              const [p] = await api.pickFiles({ kind: 'any' });
              if (p) await save({ ffmpegPath: p });
            }}>{t('Chọn…', 'Choose…')}</button>
            {s.ffmpegPath && <button className="btn sm" onClick={() => void save({ ffmpegPath: '' })}>✕</button>}
          </div>
        </Field>
      </section>

      <section className="card">
        <h3>{t('Lưu trữ', 'Storage')}</h3>
        <div className="kv"><span>{t('Thư mục dữ liệu', 'Data folder')}</span><span className="small">{info.dataDir}</span></div>
        <div className="kv"><span>{t('Thư mục nhạc', 'Media folder')}</span><span className="small">{info.mediaDir} <button className="btn sm ghost" onClick={() => void api.showInFolder(info.mediaDir)}>{t('Mở', 'Open')}</button></span></div>
        {disk && disk.free >= 0 && <div className="kv"><span>{t('Còn trống', 'Free space')}</span><span>{fmtBytes(disk.free)} / {fmtBytes(disk.total)}</span></div>}
        <div className="row">
          <button className="btn sm" onClick={async () => {
            const d = await api.pickFolder();
            if (!d) return;
            await save({ storageDir: d });
            toast(t('Thư mục nhạc mới sẽ được dùng sau khi khởi động lại. File cũ vẫn ở vị trí cũ.', 'New media folder is used after restart. Existing files stay where they are.'), 'info', 7000);
          }}>{t('Đổi thư mục nhạc…', 'Change media folder…')}</button>
          {s.storageDir && <button className="btn sm" onClick={() => void save({ storageDir: '' })}>{t('Dùng mặc định', 'Use default')}</button>}
        </div>
      </section>

      <section className="card">
        <h3>{t('An toàn khi vận hành', 'Show safety')}</h3>
        <label className="check"><input type="checkbox" checked={s.preventSleepInShowMode} onChange={(e) => void save({ preventSleepInShowMode: e.target.checked })} /> {t('Cho phép ngăn máy tính tự Sleep / tắt màn hình khi ở Show Mode', 'Allow preventing sleep/display-off in Show Mode')}</label>
        <label className="check"><input type="checkbox" checked={s.autoBackupOnStart} onChange={(e) => void save({ autoBackupOnStart: e.target.checked })} /> {t('Tự động sao lưu dữ liệu mỗi lần mở phần mềm (giữ 30 bản)', 'Auto-backup on every start (keeps 30)')}</label>
        <p className="muted small">{t('Phần mềm không có chức năng tự cập nhật: không bao giờ tự tải hay cài bản mới trong lúc chạy sự kiện.', 'There is no auto-update: the app never downloads or installs updates during a show.')}</p>
      </section>

      <HotkeySettings />
      <QuickSlotSettings />

      <section className="card">
        <h3>{t('Sao lưu & phục hồi', 'Backup & restore')}</h3>
        <p className="muted small">{t('Bản sao lưu chứa toàn bộ dự án, danh sách tiết mục, thư viện, soundboard, cài đặt. File nhạc nằm trong thư mục nhạc (dùng "Đóng gói dự án" để mang cả nhạc sang máy khác).', 'Backups contain all projects, cue lists, library, soundboard and settings. Audio stays in the media folder (use "Package" to move audio to another computer).')}</p>
        <div className="row">
          <button className="btn primary" onClick={async () => {
            await guard(() => api.createBackup('manual'), t('Đã tạo bản sao lưu', 'Backup created'));
            setBackups(await api.listBackups());
          }}>{t('Sao lưu ngay', 'Back up now')}</button>
          <button className="btn" onClick={async () => {
            const [f] = await api.pickFiles({ kind: 'backup' });
            if (f && (await confirmDialog(t('Phục hồi từ file?', 'Restore from file?'), t('Dữ liệu hiện tại sẽ được sao lưu trước, sau đó phần mềm khởi động lại.', 'Current data is backed up first, then the app restarts.'), t('Phục hồi', 'Restore'), true))) await guard(() => api.restoreBackup(f));
          }}>{t('Phục hồi từ file…', 'Restore from file…')}</button>
        </div>
        <table className="table compact">
          <tbody>
            {backups.slice(0, 12).map((b) => (
              <tr key={b.file}>
                <td className="small">{new Date(b.created_at).toLocaleString('vi-VN')}</td><td className="small">{b.name}</td><td className="small">{fmtBytes(b.size)}</td>
                <td className="actions">
                  <button className="btn sm" onClick={async () => {
                    if (engine().anythingPlaying()) return toast(t('Hãy dừng nhạc trước khi phục hồi', 'Stop playback before restoring'), 'warn');
                    if (await confirmDialog(t('Phục hồi bản sao lưu này?', 'Restore this backup?'), t('Dữ liệu hiện tại sẽ được sao lưu trước, sau đó phần mềm khởi động lại.', 'Current data is backed up first, then the app restarts.'), t('Phục hồi', 'Restore'), true)) await guard(() => api.restoreBackup(b.file));
                  }}>{t('Phục hồi', 'Restore')}</button>
                  <button className="btn sm ghost" onClick={() => void api.showInFolder(b.file)}>{t('Mở', 'Show')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>{t('Giới thiệu', 'About')}</h3>
        <p><b>KIMCHI EVENT AUDIO PRO</b> {info.version} · © KIMCHI MEDIA</p>
        <p className="muted small">{t('Phần mềm sử dụng Electron, React, sql.js (SQLite), FFmpeg (LGPL, chạy như chương trình riêng) và các thư viện mã nguồn mở khác — xem tệp THIRD_PARTY_LICENSES đi kèm bộ cài.', 'Built with Electron, React, sql.js (SQLite), FFmpeg (LGPL, run as a separate program) and other open-source libraries — see THIRD_PARTY_LICENSES shipped with the installer.')}</p>
        <p className="muted small">{t('Nhật ký lỗi', 'Log file')}: {info.dataDir}/logs/app.log · {t('Công cụ chẩn đoán', 'Diagnostics')}: Ctrl+Shift+I</p>
      </section>
    </div>
  );
}

const ACTION_LABELS: Record<string, [string, string]> = {
  playPause: ['Play / Pause Deck A', 'Play / Pause Deck A'],
  goSelected: ['Phát Cue đang chọn', 'Fire selected cue'],
  stopA: ['Stop Deck A', 'Stop Deck A'],
  nextCue: ['Tiết mục tiếp theo', 'Next cue'],
  prevCue: ['Tiết mục trước', 'Previous cue'],
  fadeOut: ['Fade Out', 'Fade Out'],
  fadeIn: ['Fade In', 'Fade In'],
  panic: ['PANIC STOP (dừng khẩn cấp)', 'PANIC STOP'],
  restart: ['Phát lại từ đầu', 'Restart'],
  toggleLoop: ['Bật/tắt Loop', 'Toggle loop'],
  mute: ['Tắt tiếng (Mute)', 'Mute'],
  search: ['Tìm kiếm', 'Search'],
  addFiles: ['Thêm file', 'Add files'],
  save: ['Lưu dự án / sao lưu', 'Save / backup'],
  deckBPlayPause: ['Play / Pause nhạc nền (Deck B)', 'Play / Pause Deck B'],
  selectUp: ['Chọn dòng trên', 'Select up'],
  selectDown: ['Chọn dòng dưới', 'Select down'],
};

function HotkeySettings() {
  const t = useT();
  const s = useApp((x) => x.settings)!;
  const [cap, setCap] = useState<string | null>(null);
  const assign = async (action: string, combo: string) => {
    const hk = { ...s.hotkeys };
    for (const k of Object.keys(hk)) if (hk[k] === combo && k !== action) hk[k] = ''; // a key can only do one thing
    hk[action] = combo;
    const quick = s.quickSlots.map((q) => (q.key === combo ? { ...q, key: '' } : q));
    await saveSettings({ hotkeys: hk, quickSlots: quick });
  };
  return (
    <section className="card">
      <h3>{t('Phím tắt', 'Keyboard shortcuts')}</h3>
      <p className="muted small">{t('Bấm vào ô rồi nhấn phím mới. Phím phát nhạc không hoạt động khi đang gõ chữ trong ô nhập liệu. Elgato Stream Deck: cấu hình nút Stream Deck gửi đúng tổ hợp phím này.', 'Click a box and press the new key. Playback keys are ignored while typing. Elgato Stream Deck: configure its buttons to send these keys.')}</p>
      <table className="table compact">
        <tbody>
          {Object.keys(ACTION_LABELS).map((a) => (
            <tr key={a}>
              <td>{t(ACTION_LABELS[a][0], ACTION_LABELS[a][1])}</td>
              <td style={{ width: 200 }}>
                <input className={'input mono' + (cap === a ? ' capturing' : '')} readOnly data-hotkey-capture="1"
                  value={cap === a ? t('Nhấn phím…', 'Press keys…') : displayCombo(s.hotkeys[a] ?? '')}
                  onFocus={() => setCap(a)} onBlur={() => setCap(null)}
                  onKeyDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const c = comboFromEvent(e.nativeEvent);
                    if (!c || ['Mod', 'Shift', 'Alt'].includes(c)) return;
                    void assign(a, c);
                    (e.target as HTMLInputElement).blur();
                  }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn sm" onClick={() => void saveSettings({ hotkeys: DEFAULT_HOTKEYS })}>{t('Khôi phục mặc định', 'Reset to defaults')}</button>
    </section>
  );
}

function QuickSlotSettings() {
  const t = useT();
  const s = useApp((x) => x.settings)!;
  const cues = useApp((x) => x.cues);
  const tracks = useApp((x) => x.tracks);
  const pages = useApp((x) => x.pages);
  const [pads, setPads] = useState<(Pad & { page: string })[]>([]);
  useEffect(() => {
    void Promise.all(pages.map(async (p) => (await api.listPads(p.id)).map((x) => ({ ...x, page: p.name })))).then((l) => setPads(l.flat().filter((p) => p.file_path)));
  }, [pages]);
  const upd = (i: number, patch: Partial<QuickSlot>) => {
    const q = s.quickSlots.map((x, j) => (j === i ? { ...x, ...patch } : x));
    void saveSettings({ quickSlots: q });
  };
  const val = (q: QuickSlot) => (!q.target ? '' : q.target.kind === 'track' ? `track:${q.target.id}:${q.target.deck}` : `${q.target.kind}:${q.target.id}`);
  return (
    <section className="card">
      <h3>{t('Phím phát nhanh (F1–F7)', 'Quick keys (F1–F7)')}</h3>
      <p className="muted small">{t('Gán mỗi phím cho một tiết mục của dự án đang mở, một bài trong thư viện hoặc một nút hiệu ứng.', 'Assign each key to a cue of the open project, a library track or a soundboard pad.')}</p>
      <table className="table compact">
        <tbody>
          {s.quickSlots.map((q, i) => (
            <tr key={i}>
              <td style={{ width: 60 }}><span className="kbd">{q.key || '—'}</span></td>
              <td style={{ width: 220 }}><input className="input" value={q.label} onChange={(e) => upd(i, { label: e.target.value })} /></td>
              <td>
                <select className="input" value={val(q)} onChange={(e) => {
                  const [k, id, deck] = e.target.value.split(':');
                  upd(i, { target: !k ? null : k === 'track' ? { kind: 'track', id: Number(id), deck: (deck as 'A' | 'B') ?? 'A' } : { kind: k as 'cue' | 'pad', id: Number(id) } as any });
                }}>
                  <option value="">{t('— Chưa gán —', '— Not assigned —')}</option>
                  <optgroup label={t('Tiết mục (dự án đang mở)', 'Cues (open project)')}>{cues.map((c, j) => <option key={c.id} value={`cue:${c.id}`}>{String(j + 1).padStart(2, '0')}. {c.title}</option>)}</optgroup>
                  <optgroup label={t('Thư viện → Deck A', 'Library → Deck A')}>{tracks.map((x) => <option key={'a' + x.id} value={`track:${x.id}:A`}>{x.title}</option>)}</optgroup>
                  <optgroup label={t('Thư viện → Deck B (nền)', 'Library → Deck B')}>{tracks.map((x) => <option key={'b' + x.id} value={`track:${x.id}:B`}>{x.title}</option>)}</optgroup>
                  <optgroup label="Soundboard">{pads.map((p) => <option key={p.id} value={`pad:${p.id}`}>{p.page} · {p.label}</option>)}</optgroup>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn sm" onClick={() => void saveSettings({ quickSlots: DEFAULT_QUICK_SLOTS })}>{t('Khôi phục mặc định', 'Reset to defaults')}</button>
    </section>
  );
}
