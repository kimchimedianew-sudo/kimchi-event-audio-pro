import { useEffect, useState } from 'react';
import { useApp, refreshCues, guard, toast } from '../store';
import { api } from '../api';
import { useT } from '../i18n';
import { Field, Modal, useEngine, Slider } from '../components/ui';
import { Waveform } from '../components/Waveform';
import { engine, guardNotPlaying, preview } from '../controller';
import { renameCueFilePrompt } from './CueList';
import type { AfterEnd, Cue } from '../../shared/types';
import { CUE_COLORS, CUE_TYPES, formatTime, parseTime } from '../../shared/defaults';

export function CueEditor({ cueId, onClose }: { cueId: number; onClose: () => void }) {
  const t = useT();
  const cue = useApp((s) => s.cues.find((c) => c.id === cueId));
  const snap = useEngine();
  const [f, setF] = useState<Cue | null>(cue ?? null);
  const [cpLabel, setCpLabel] = useState('');
  useEffect(() => {
    if (cue) setF(cue);
  }, [cue?.id, cue?.file_path, cue?.duration, cue?.needs_conversion]);
  if (!cue || !f) return null;

  const key = 'cue:' + cue.id;
  const pos = snap.preview.key === key ? snap.preview.position : snap.A.item?.key === key ? snap.A.position : snap.B.item?.key === key ? snap.B.position : null;
  const set = (p: Partial<Cue>) => setF({ ...f, ...p });
  const save = async (close = true) => {
    const patch: Partial<Cue> = {
      title: f.title, performer: f.performer, cue_type: f.cue_type, deck: f.deck, color: f.color, volume: f.volume,
      start_at: f.start_at, end_at: f.end_at, fade_in: f.fade_in, fade_out: f.fade_out, loop: f.loop, after_end: f.after_end,
      tech_note: f.tech_note, director_note: f.director_note, cue_points: [...f.cue_points].sort((a, b) => a.time - b.time), status: f.status,
    };
    const r = await guard(() => api.updateCue(cue.id, patch));
    if (!r) return;
    await refreshCues();
    // keep a playing item in sync with the new settings (volume / out-point / loop)
    const e = engine();
    for (const d of [e.A, e.B]) for (const p of d.players) {
      if (p.item?.key === key) {
        p.item = { ...p.item, volume: r.volume, endAt: r.end_at, startAt: r.start_at, fadeIn: r.fade_in, fadeOut: r.fade_out, loop: !!r.loop, afterEnd: r.after_end, techNote: r.tech_note, directorNote: r.director_note, cuePoints: r.cue_points, title: r.title };
        p.vol.gain.setTargetAtTime(r.volume, e.ctx.currentTime, 0.05);
      }
    }
    if (close) onClose();
    else toast(t('Đã lưu', 'Saved'), 'ok', 1500);
  };
  const timeInput = (label: string, val: number | null, onSet: (v: number | null) => void, allowEmpty = false) => (
    <Field label={label}>
      <div className="row">
        <input className="input mono" defaultValue={val != null ? formatTime(val, true) : ''} key={String(val)} placeholder={allowEmpty ? formatTime(f.duration) : '00:00'}
          onBlur={(e) => {
            const n = parseTime(e.target.value);
            onSet(n == null ? (allowEmpty ? null : 0) : Math.max(0, Math.min(n, f.duration || n)));
          }} />
        <button className="btn sm" disabled={pos == null} title={t('Lấy vị trí đang phát/nghe thử', 'Use current playhead')} onClick={() => pos != null && onSet(Math.round(pos * 10) / 10)}>⌖</button>
      </div>
    </Field>
  );

  return (
    <Modal title={`${t('Thiết lập Cue', 'Cue settings')}: ${cue.title}`} onClose={onClose} wide footer={<>
      <button className="btn" onClick={onClose}>{t('Đóng', 'Close')}</button>
      <button className="btn" onClick={() => void save(false)}>{t('Lưu', 'Save')}</button>
      <button className="btn primary" onClick={() => void save(true)} data-testid="cue-save">{t('Lưu & đóng', 'Save & close')}</button>
    </>}>
      <div className="form-grid">
        <Field label={t('Tên tiết mục (hiển thị)', 'Display name')}><input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} data-testid="cue-title" /></Field>
        <Field label={t('Người biểu diễn / bộ phận', 'Performer / team')}><input className="input" value={f.performer} onChange={(e) => set({ performer: e.target.value })} /></Field>
        <Field label={t('Loại tiết mục', 'Cue type')}>
          <input className="input" list="cuetypes" value={f.cue_type} onChange={(e) => set({ cue_type: e.target.value })} />
          <datalist id="cuetypes">{CUE_TYPES.map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <Field label="Deck">
          <select className="input" value={f.deck} onChange={(e) => set({ deck: e.target.value as 'A' | 'B' })}>
            <option value="A">Deck A – {t('nghi thức & tiết mục chính', 'ceremony & main cues')}</option>
            <option value="B">Deck B – {t('nhạc nền & nhạc chờ', 'background & walk-in')}</option>
          </select>
        </Field>
      </div>

      <div className="wf-edit">
        <Waveform path={cue.file_path || null} position={pos ?? f.start_at} startAt={f.start_at} endAt={f.end_at} cuePoints={f.cue_points} height={90}
          onSeek={(x) => {
            if (snap.preview.key === key) engine().previewSeek(x);
            else if (snap.A.item?.key === key) engine().seek('A', x);
            else void preview(key, cue.title, cue.file_path, x);
          }} />
        <div className="row">
          <button className="btn sm" disabled={!cue.file_path} onClick={() => void preview(key, cue.title, cue.file_path, f.start_at)}>🎧 {t('Nghe thử từ điểm bắt đầu', 'Preview from in-point')}</button>
          {f.end_at != null && <button className="btn sm" onClick={() => void preview(key, cue.title, cue.file_path, Math.max(f.start_at, (f.end_at ?? 0) - 8))}>🎧 {t('Nghe 8 giây cuối', 'Preview last 8 s')}</button>}
          <button className="btn sm" onClick={() => engine().stopPreview()}>■ {t('Dừng nghe thử', 'Stop preview')}</button>
          <span className="muted small">{t('Bấm vào waveform để nghe thử tại vị trí đó (qua tai nghe Preview).', 'Click the waveform to preview from there (headphones).')}</span>
        </div>
      </div>

      <div className="form-grid four">
        {timeInput(t('Điểm bắt đầu', 'In point'), f.start_at, (v) => set({ start_at: v ?? 0 }))}
        {timeInput(t('Điểm kết thúc (trống = hết bài)', 'Out point (empty = end)'), f.end_at, (v) => set({ end_at: v != null && v > f.start_at ? v : null }), true)}
        <Field label={t('Fade In (giây)', 'Fade in (s)')}><input className="input" type="number" min={0} max={30} step={0.5} value={f.fade_in} onChange={(e) => set({ fade_in: Math.max(0, Number(e.target.value)) })} /></Field>
        <Field label={t('Fade Out (giây)', 'Fade out (s)')}><input className="input" type="number" min={0} max={30} step={0.5} value={f.fade_out} onChange={(e) => set({ fade_out: Math.max(0, Number(e.target.value)) })} /></Field>
      </div>
      <div className="form-grid">
        <Field label={t('Âm lượng riêng', 'Cue volume')}>
          <Slider value={f.volume} min={0} max={1.5} step={0.01} onChange={(v) => set({ volume: v })} format={(v) => Math.round(v * 100) + '%'} />
        </Field>
        <Field label={t('Hành động sau khi kết thúc', 'After end')}>
          <select className="input" value={f.loop ? 'loop' : f.after_end} onChange={(e) => {
            const v = e.target.value as AfterEnd;
            set({ after_end: v, loop: v === 'loop' ? 1 : 0 });
          }}>
            <option value="stop">{t('Dừng (theo chế độ Deck – mặc định Manual)', 'Stop (follow deck mode – Manual by default)')}</option>
            <option value="next">{t('Tự phát tiết mục tiếp theo', 'Auto-play next cue')}</option>
            <option value="loop">{t('Lặp lại bài này', 'Loop this cue')}</option>
          </select>
        </Field>
        <Field label={t('Màu nhóm', 'Group color')}>
          <div className="colors">
            {CUE_COLORS.map((col) => <button key={col || 'none'} className={'color-dot' + (f.color === col ? ' on' : '')} style={{ background: col || 'transparent' }} onClick={() => set({ color: col })} />)}
          </div>
        </Field>
        <Field label={t('Trạng thái', 'Status')}>
          <select className="input" value={f.status} onChange={(e) => set({ status: e.target.value as Cue['status'] })}>
            <option value="ready">{t('Sẵn sàng', 'Ready')}</option><option value="played">{t('Đã chạy', 'Played')}</option>
            <option value="postponed">{t('Tạm hoãn', 'Postponed')}</option><option value="cancelled">{t('Đã hủy', 'Cancelled')}</option>
          </select>
        </Field>
      </div>
      <Field label={t('Ghi chú thời điểm nhận lệnh từ đạo diễn sân khấu', 'Director cue note (when to fire)')}>
        <textarea className="input" rows={2} value={f.director_note} onChange={(e) => set({ director_note: e.target.value })} placeholder={t('VD: Phát khi MC đọc xong tên đại biểu cuối cùng', 'e.g. Fire when MC finishes the last name')} />
      </Field>
      <Field label={t('Ghi chú kỹ thuật', 'Tech note')}><textarea className="input" rows={2} value={f.tech_note} onChange={(e) => set({ tech_note: e.target.value })} /></Field>

      <div className="field-label">{t('Cue Point trong bài', 'Cue points')}</div>
      <div className="cp-list">
        {[...f.cue_points].sort((a, b) => a.time - b.time).map((cp, i) => (
          <div key={i} className="cp-row">
            <span className="mono">{formatTime(cp.time, true)}</span>
            <input className="input sm" value={cp.label} onChange={(e) => set({ cue_points: f.cue_points.map((x) => (x === cp ? { ...x, label: e.target.value } : x)) })} />
            <button className="btn sm" onClick={() => void preview(key, cue.title, cue.file_path, cp.time)}>🎧</button>
            <button className="btn sm danger" onClick={() => set({ cue_points: f.cue_points.filter((x) => x !== cp) })}>✕</button>
          </div>
        ))}
        <div className="cp-row">
          <input className="input sm" placeholder={t('Tên điểm (VD: Điệp khúc)', 'Label (e.g. Chorus)')} value={cpLabel} onChange={(e) => setCpLabel(e.target.value)} />
          <button className="btn sm" disabled={pos == null} onClick={() => {
            if (pos == null) return;
            set({ cue_points: [...f.cue_points, { time: Math.round(pos * 10) / 10, label: cpLabel || `Cue ${f.cue_points.length + 1}` }] });
            setCpLabel('');
          }}>+ {t('Tại vị trí đang nghe', 'At playhead')}</button>
          <TimeAdd onAdd={(time) => set({ cue_points: [...f.cue_points, { time, label: cpLabel || `Cue ${f.cue_points.length + 1}` }] })} />
        </div>
      </div>

      <div className="file-box">
        <div className="field-label">{t('File âm thanh', 'Audio file')}</div>
        <div className="small">{cue.file_path || t('(chưa có)', '(none)')}{cue.duration ? ` · ${formatTime(cue.duration)}` : ''}</div>
        {cue.source_path && <div className="small muted">{t('Nguồn gốc', 'Source')}: {cue.source_path}</div>}
        {cue.original_name && <div className="small muted">{t('Tên file gốc', 'Original name')}: {cue.original_name}</div>}
        <div className="row">
          <button className="btn sm" onClick={async () => {
            if (!(await guardNotPlaying([cue.file_path]))) return;
            const [p] = await api.pickFiles({ kind: 'media' });
            if (!p) return;
            await guard(() => api.replaceCueFile(cue.id, p), t('Đã thay file, giữ nguyên thông tin tiết mục', 'File replaced, cue info kept'));
            await refreshCues();
          }}>{t('Thay thế file', 'Replace file')}</button>
          <button className="btn sm" disabled={!cue.file_path} onClick={() => void renameCueFilePrompt(cue, t)}>{t('Đổi tên file vật lý', 'Rename physical file')}</button>
          <button className="btn sm" disabled={!cue.file_path} onClick={() => void api.showInFolder(cue.file_path)}>{t('Mở thư mục', 'Show in folder')}</button>
          <button className="btn sm" disabled={!cue.file_path || !!cue.needs_conversion} onClick={() => {
            onClose();
            useApp.setState({ view: 'convert' });
            window.dispatchEvent(new CustomEvent('kea:process', { detail: { kind: 'cue', id: cue.id } }));
          }}>{t('Xử lý âm thanh (cắt, fade, chuẩn hóa)…', 'Process audio (trim, fade, normalize)…')}</button>
        </div>
      </div>
    </Modal>
  );
}

function TimeAdd({ onAdd }: { onAdd: (t: number) => void }) {
  const [v, setV] = useState('');
  return (
    <>
      <input className="input sm mono" style={{ width: 80 }} placeholder="mm:ss" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn sm" onClick={() => {
        const n = parseTime(v);
        if (n != null) {
          onAdd(n);
          setV('');
        }
      }}>+</button>
    </>
  );
}
