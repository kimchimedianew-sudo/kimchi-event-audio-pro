import { useEffect, useState } from 'react';
import { useApp, refreshCues, refreshLibrary, guard, toast } from '../store';
import { api, baseName } from '../api';
import { useT } from '../i18n';
import { Field, useEngine } from '../components/ui';
import { Waveform } from '../components/Waveform';
import { engine, guardNotPlaying, preview } from '../controller';
import type { FileVersion, LoudnessReport, MediaInfo, ProcessOptions } from '../../shared/types';
import { formatTime } from '../../shared/defaults';

export function ConvertView() {
  const t = useT();
  const [tab, setTab] = useState<'batch' | 'process'>('batch');
  const [target, setTarget] = useState<{ kind: 'cue' | 'track'; id: number } | null>(null);
  useEffect(() => {
    const h = (e: Event) => {
      setTarget((e as CustomEvent).detail);
      setTab('process');
    };
    window.addEventListener('kea:process', h);
    return () => window.removeEventListener('kea:process', h);
  }, []);
  return (
    <div className="view convert">
      <div className="view-head">
        <h2>{t('Chuyển đổi & xử lý file', 'Convert & process')}</h2>
        <div className="seg">
          <button className={tab === 'batch' ? 'on' : ''} onClick={() => setTab('batch')}>{t('Chuyển đổi hàng loạt', 'Batch convert')}</button>
          <button className={tab === 'process' ? 'on' : ''} onClick={() => setTab('process')}>{t('Xử lý âm thanh', 'Audio processing')}</button>
        </div>
      </div>
      {tab === 'batch' ? <Batch /> : <Process target={target} setTarget={setTarget} />}
    </div>
  );
}

interface Pending { path: string; info: MediaInfo | null }

function Batch() {
  const t = useT();
  const s = useApp((x) => x.settings)!;
  const jobs = useApp((x) => x.jobs);
  const pid = useApp((x) => x.projectId);
  const [files, setFiles] = useState<Pending[]>([]);
  const [format, setFormat] = useState(s.convertFormat);
  const [dest, setDest] = useState<'project' | 'library' | 'none'>(pid ? 'project' : 'library');
  const [drag, setDrag] = useState(false);

  const add = async (paths: string[]) => {
    const list: Pending[] = paths.map((p) => ({ path: p, info: null }));
    setFiles((f) => [...f, ...list]);
    for (const p of paths) {
      const info = await api.probe(p).catch(() => null);
      setFiles((f) => f.map((x) => (x.path === p ? { ...x, info } : x)));
    }
  };
  const start = async () => {
    const ok = files.filter((f) => f.info?.ok && f.info.hasAudio);
    const bad = files.length - ok.length;
    if (!ok.length) return toast(t('Không có file hợp lệ để chuyển đổi', 'No valid files to convert'), 'warn');
    await guard(() => api.enqueueConvert(ok.map((f) => ({
      input: f.path, format, addToProjectId: dest === 'project' ? pid : null, addToLibrary: dest === 'library',
    }))), `${t('Đã đưa', 'Queued')} ${ok.length} ${t('file vào hàng chờ', 'files')}${bad ? ` · ${t('bỏ qua', 'skipped')} ${bad}` : ''}`);
    setFiles([]);
  };

  return (
    <div className={'batch' + (drag ? ' dragging' : '')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDrag(true);
        }
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        setDrag(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void add([...e.dataTransfer.files].map((f) => window.kea.pathForFile(f)).filter(Boolean));
      }}>
      <div className="toolbar">
        <button className="btn primary" onClick={async () => add(await api.pickFiles({ kind: 'media', multi: true }))}>+ {t('Chọn file (video/âm thanh)', 'Choose files (video/audio)')}</button>
        <Field label={t('Định dạng ra', 'Output format')}>
          <select className="input" value={format} onChange={(e) => setFormat(e.target.value as any)}>
            <option value="mp3">MP3 320 kbps · 48 kHz</option>
            <option value="wav16">WAV PCM 16-bit · 48 kHz</option>
            <option value="wav24">WAV PCM 24-bit · 48 kHz</option>
          </select>
        </Field>
        <Field label={t('Sau khi chuyển đổi', 'After conversion')}>
          <select className="input" value={dest} onChange={(e) => setDest(e.target.value as any)}>
            {pid && <option value="project">{t('Thêm vào danh sách tiết mục của dự án', 'Add to the project cue list')}</option>}
            <option value="library">{t('Thêm vào thư viện nhạc', 'Add to music library')}</option>
            <option value="none">{t('Chỉ lưu file', 'Just save the file')}</option>
          </select>
        </Field>
        <button className="btn play" disabled={!files.length} onClick={() => void start()} data-testid="start-convert">{t('Bắt đầu chuyển đổi', 'Start')}</button>
      </div>
      <p className="muted small">{t('File gốc luôn được giữ nguyên. File mới lưu trong thư mục dữ liệu của phần mềm. Chuyển đổi chạy ở mức ưu tiên thấp, không ảnh hưởng nhạc đang phát.', 'Originals are never modified. New files go to the app data folder. Conversion runs at low priority and does not disturb playback.')}</p>
      {files.length > 0 && (
        <table className="table">
          <thead><tr><th>File</th><th>{t('Loại', 'Kind')}</th><th>{t('Thời lượng', 'Duration')}</th><th>{t('Âm thanh', 'Audio')}</th><th></th></tr></thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.path} className={f.info && (!f.info.ok || !f.info.hasAudio) ? 'missing' : ''}>
                <td className="ellipsis" title={f.path}>{baseName(f.path)}</td>
                <td>{!f.info ? '…' : f.info.hasVideo ? 'Video' : t('Âm thanh', 'Audio')}</td>
                <td className="mono">{f.info ? formatTime(f.info.duration) : ''}</td>
                <td>{!f.info ? '' : !f.info.ok ? <span className="err-text">{t('File lỗi', 'Broken file')}</span> : !f.info.hasAudio ? <span className="err-text">{t('Video không có âm thanh!', 'Video has no audio!')}</span> : `${f.info.codec} · ${f.info.sampleRate} Hz · ${f.info.channels}ch`}</td>
                <td><button className="btn sm" onClick={() => setFiles((x) => x.filter((y) => y !== f))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>{t('Hàng chờ', 'Queue')}</h3>
      {jobs.length > 0 && <button className="btn sm" onClick={() => void api.clearFinishedJobs()}>{t('Xóa mục đã xong', 'Clear finished')}</button>}
      <table className="table">
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id} data-testid="job-row">
              <td className="ellipsis" title={j.input}>{baseName(j.input)}</td>
              <td style={{ width: '35%' }}>
                <div className="progress"><div style={{ width: j.progress * 100 + '%' }} className={j.status === 'error' ? 'err' : ''} /></div>
              </td>
              <td style={{ width: 160 }}>
                {j.status === 'queued' && t('Đang chờ', 'Queued')}
                {j.status === 'running' && `${Math.round(j.progress * 100)}%`}
                {j.status === 'done' && <span className="ok-text">✓ {t('Xong', 'Done')}</span>}
                {j.status === 'cancelled' && t('Đã hủy', 'Cancelled')}
                {j.status === 'error' && <span className="err-text" title={j.error}>✕ {j.error}</span>}
              </td>
              <td style={{ width: 120 }}>
                {(j.status === 'queued' || j.status === 'running') && <button className="btn sm" onClick={() => void api.cancelJob(j.id)}>{t('Hủy', 'Cancel')}</button>}
                {j.status === 'done' && <button className="btn sm" onClick={() => void api.showInFolder(j.output)}>{t('Mở thư mục', 'Show')}</button>}
              </td>
            </tr>
          ))}
          {!jobs.length && <tr><td className="empty">{t('Chưa có tác vụ.', 'No jobs.')}</td></tr>}
        </tbody>
      </table>
      {drag && <div className="drop-overlay">{t('Thả file video/âm thanh để chuyển đổi', 'Drop video/audio files to convert')}</div>}
    </div>
  );
}

const DEFAULT_OPTS: ProcessOptions = {
  trimStart: 0, trimEnd: 0, removeLeadingSilence: false, removeTrailingSilence: false, silenceThresholdDb: -50,
  fadeIn: 0, fadeOut: 0, normalize: false, targetLufs: -16,
};

function Process({ target, setTarget }: { target: { kind: 'cue' | 'track'; id: number } | null; setTarget: (t: { kind: 'cue' | 'track'; id: number } | null) => void }) {
  const t = useT();
  const cues = useApp((s) => s.cues);
  const tracks = useApp((s) => s.tracks);
  const settings = useApp((s) => s.settings)!;
  const snap = useEngine();
  const [opts, setOpts] = useState<ProcessOptions>({ ...DEFAULT_OPTS, targetLufs: settings.normalizeTarget });
  const [report, setReport] = useState<LoudnessReport | null>(null);
  const [tmp, setTmp] = useState<string | null>(null);
  const [tmpReport, setTmpReport] = useState<LoudnessReport | null>(null);
  const [busy, setBusy] = useState('');
  const [versions, setVersions] = useState<FileVersion[]>([]);

  const cue = target?.kind === 'cue' ? cues.find((c) => c.id === target.id) : null;
  const track = target?.kind === 'track' ? tracks.find((x) => x.id === target.id) : null;
  const path = cue?.file_path ?? track?.file_path ?? '';
  const title = cue?.title ?? track?.title ?? '';

  useEffect(() => {
    setReport(null);
    setTmp(null);
    setTmpReport(null);
    if (target) void api.listVersions(target.kind, target.id).then(setVersions);
  }, [target?.kind, target?.id, path]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy('');
    }
  };
  const fmtReport = (r: LoudnessReport) => (
    <div className="report">
      <div className="kv"><span>{t('Độ lớn tích hợp', 'Integrated')}</span><b>{r.integratedLufs?.toFixed(1) ?? '—'} LUFS</b></div>
      <div className="kv"><span>True Peak</span><b>{r.truePeakDb?.toFixed(1) ?? '—'} dBTP</b></div>
      <div className="kv"><span>{t('Đỉnh mẫu', 'Sample peak')}</span><b>{r.peakDb?.toFixed(1) ?? '—'} dBFS</b></div>
      <div className="kv"><span>LRA</span><b>{r.lra?.toFixed(1) ?? '—'} LU</b></div>
      <div className="kv"><span>Clipping</span><b className={r.clipping ? 'err-text' : 'ok-text'}>{r.clipping ? t('CÓ dấu hiệu méo', 'YES') : t('Không', 'No')}</b></div>
    </div>
  );

  return (
    <div className="process">
      <div className="row">
        <Field label={t('Chọn bài cần xử lý', 'Choose audio')}>
          <select className="input" value={target ? `${target.kind}:${target.id}` : ''} onChange={(e) => {
            const [k, id] = e.target.value.split(':');
            setTarget(k ? { kind: k as 'cue' | 'track', id: Number(id) } : null);
          }}>
            <option value="">—</option>
            <optgroup label={t('Tiết mục dự án', 'Project cues')}>
              {cues.filter((c) => c.file_path && !c.needs_conversion).map((c, i) => <option key={c.id} value={`cue:${c.id}`}>{String(i + 1).padStart(2, '0')}. {c.title}</option>)}
            </optgroup>
            <optgroup label={t('Thư viện', 'Library')}>
              {tracks.filter((x) => !x.file_missing).map((x) => <option key={x.id} value={`track:${x.id}`}>{x.title}</option>)}
            </optgroup>
          </select>
        </Field>
      </div>
      {!target || !path ? <p className="muted">{t('Chọn một tiết mục hoặc bài trong thư viện. Mọi xử lý tạo ra file MỚI, không ghi đè file gốc, và có thể hoàn tác.', 'Choose a cue or library track. Processing always creates a NEW file, never overwrites the original, and can be undone.')}</p> : (
        <>
          <div className="small muted">{path}</div>
          <Waveform path={path} position={snap.preview.key === 'orig:' + path ? snap.preview.position : 0} height={80}
            onSeek={(x) => void preview('orig:' + path, title, path, x)} />
          <div className="row">
            <button className="btn" disabled={!!busy} onClick={() => run(t('Đang phân tích…', 'Analyzing…'), async () => setReport(await api.analyze(path)))}>{t('Phân tích âm lượng', 'Analyze loudness')}</button>
            <button className="btn" onClick={() => void preview('orig:' + path, title, path)}>🎧 {t('Nghe bản gốc', 'Preview original')}</button>
            <button className="btn" onClick={() => engine().stopPreview()}>■</button>
          </div>
          {report && fmtReport(report)}

          <div className="form-grid four">
            <Field label={t('Cắt bỏ đầu (giây)', 'Trim start (s)')}><input className="input" type="number" min={0} step={0.1} value={opts.trimStart} onChange={(e) => setOpts({ ...opts, trimStart: Number(e.target.value) })} /></Field>
            <Field label={t('Cắt bỏ cuối (giây)', 'Trim end (s)')}><input className="input" type="number" min={0} step={0.1} value={opts.trimEnd} onChange={(e) => setOpts({ ...opts, trimEnd: Number(e.target.value) })} /></Field>
            <Field label="Fade In (s)"><input className="input" type="number" min={0} step={0.5} value={opts.fadeIn} onChange={(e) => setOpts({ ...opts, fadeIn: Number(e.target.value) })} /></Field>
            <Field label="Fade Out (s)"><input className="input" type="number" min={0} step={0.5} value={opts.fadeOut} onChange={(e) => setOpts({ ...opts, fadeOut: Number(e.target.value) })} /></Field>
          </div>
          <div className="row wrap">
            <label className="check"><input type="checkbox" checked={opts.removeLeadingSilence} onChange={(e) => setOpts({ ...opts, removeLeadingSilence: e.target.checked })} /> {t('Bỏ khoảng lặng đầu', 'Remove leading silence')}</label>
            <label className="check"><input type="checkbox" checked={opts.removeTrailingSilence} onChange={(e) => setOpts({ ...opts, removeTrailingSilence: e.target.checked })} /> {t('Bỏ khoảng lặng cuối', 'Remove trailing silence')}</label>
            <label className="check">{t('Ngưỡng lặng', 'Silence threshold')} <input className="input xs" type="number" value={opts.silenceThresholdDb} onChange={(e) => setOpts({ ...opts, silenceThresholdDb: Number(e.target.value) })} /> dB</label>
            <label className="check"><input type="checkbox" checked={opts.normalize} onChange={(e) => setOpts({ ...opts, normalize: e.target.checked })} /> {t('Chuẩn hóa LUFS', 'Normalize LUFS')}</label>
            <label className="check">{t('Mục tiêu', 'Target')} <input className="input xs" type="number" value={opts.targetLufs} onChange={(e) => setOpts({ ...opts, targetLufs: Number(e.target.value) })} /> LUFS</label>
          </div>
          <div className="row">
            <button className="btn primary" disabled={!!busy} onClick={() => run(t('Đang tạo bản nghe thử…', 'Rendering preview…'), async () => {
              const p = await api.processPreview(path, opts);
              setTmp(p);
              setTmpReport(await api.analyze(p));
              await preview('tmp:' + p, title + ' (preview)', p);
            })}>{t('Tạo bản nghe thử', 'Render preview')}</button>
            {tmp && <>
              <button className="btn" onClick={() => void preview('tmp:' + tmp, title + ' (preview)', tmp)}>🎧 {t('Nghe bản đã xử lý', 'Preview processed')}</button>
              <button className="btn play" disabled={!!busy} onClick={() => run(t('Đang áp dụng…', 'Applying…'), async () => {
                if (!(await guardNotPlaying([path]))) return;
                engine().stopPreview();
                const note = [opts.trimStart && `cắt đầu ${opts.trimStart}s`, opts.trimEnd && `cắt cuối ${opts.trimEnd}s`, opts.removeLeadingSilence && 'bỏ lặng đầu',
                  opts.removeTrailingSilence && 'bỏ lặng cuối', opts.fadeIn && `fade in ${opts.fadeIn}s`, opts.fadeOut && `fade out ${opts.fadeOut}s`,
                  opts.normalize && `chuẩn hóa ${opts.targetLufs} LUFS`].filter(Boolean).join(', ');
                await api.processApply(target.kind, target.id, tmp, note);
                setTmp(null);
                setReport(tmpReport);
                setTmpReport(null);
                if (target.kind === 'cue') await refreshCues();
                else await refreshLibrary();
                setVersions(await api.listVersions(target.kind, target.id));
                toast(t('Đã áp dụng — file gốc vẫn được giữ, có thể hoàn tác', 'Applied — original kept, undo available'), 'ok');
              })}>{t('Áp dụng (tạo file mới)', 'Apply (new file)')}</button>
            </>}
            {busy && <span className="muted">{busy}</span>}
          </div>
          {tmpReport && <><div className="field-label">{t('Bản đã xử lý', 'Processed version')}</div>{fmtReport(tmpReport)}</>}

          <div className="field-label">{t('Lịch sử chỉnh sửa', 'Edit history')}</div>
          {versions.length ? (
            <>
              <ul className="versions">
                {versions.map((v) => <li key={v.id}><span className="mono small">{v.created_at}</span> · {v.note || '—'} <span className="muted small">({t('bản trước', 'previous')}: {baseName(v.path)})</span></li>)}
              </ul>
              <button className="btn" onClick={() => run(t('Đang hoàn tác…', 'Undoing…'), async () => {
                if (!(await guardNotPlaying([path]))) return;
                await api.undoVersion(target.kind, target.id);
                if (target.kind === 'cue') await refreshCues();
                else await refreshLibrary();
                setVersions(await api.listVersions(target.kind, target.id));
                toast(t('Đã hoàn tác về bản trước', 'Reverted to previous version'), 'ok');
              })}>↶ {t('Hoàn tác lần chỉnh gần nhất', 'Undo last edit')}</button>
            </>
          ) : <p className="muted small">{t('Chưa có chỉnh sửa.', 'No edits yet.')}</p>}
        </>
      )}
    </div>
  );
}
