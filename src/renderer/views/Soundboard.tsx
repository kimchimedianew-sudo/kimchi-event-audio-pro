import { useState } from 'react';
import { useApp, refreshPages, refreshPads, guard, confirmDialog, promptDialog, toast } from '../store';
import { api, mediaUrl, baseName } from '../api';
import { useT } from '../i18n';
import { Field, Modal, Slider, useEngine } from '../components/ui';
import { engine, triggerPad } from '../controller';
import { comboFromEvent, displayCombo } from '../hotkeys';
import type { Pad } from '../../shared/types';
import { PAD_COLORS } from '../../shared/defaults';

export function SoundboardView() {
  const t = useT();
  const pages = useApp((s) => s.pages);
  const pageId = useApp((s) => s.pageId);
  const pads = useApp((s) => s.pads);
  const pid = useApp((s) => s.projectId);
  const locked = useApp((s) => s.showMode);
  const snap = useEngine();
  const [edit, setEdit] = useState<Pad | null>(null);
  const page = pages.find((p) => p.id === pageId);

  const assign = async (pad: Pad, path?: string) => {
    const p = path ?? (await api.pickFiles({ kind: 'media' }))[0];
    if (!p) return;
    const r = await guard(() => api.assignPadFile(pad.id, p));
    if (r) {
      engine().forgetBuffer(mediaUrl(pad.file_path));
      await refreshPads();
    }
  };

  return (
    <div className="view soundboard">
      <div className="view-head">
        <h2>Soundboard</h2>
        <div className="tabs">
          {pages.map((p) => (
            <button key={p.id} className={'tab' + (p.id === pageId ? ' on' : '')} onClick={() => {
              useApp.setState({ pageId: p.id });
              void refreshPads();
            }}>
              {p.name}{p.project_id ? '' : ' ★'}
            </button>
          ))}
          {!locked && <button className="tab add" onClick={async () => {
            const n = await promptDialog(t('Trang Soundboard mới', 'New soundboard page'), pid ? t('Hiệu ứng chương trình', 'Show effects') : t('Trang mới', 'New page'),
              pid ? t('Trang mới sẽ thuộc dự án đang mở', 'The page will belong to the open project') : undefined);
            if (!n) return;
            const pg = await guard(() => api.createPage(n, pid));
            if (pg) {
              useApp.setState({ pageId: pg.id });
              await refreshPages();
            }
          }}>+</button>}
        </div>
        <button className="btn stop" onClick={() => engine().stopAllPads(false)}>■ {t('Dừng mọi hiệu ứng', 'Stop all SFX')}</button>
        {!locked && page && <>
          <button className="btn sm" onClick={async () => {
            const n = await promptDialog(t('Đổi tên trang', 'Rename page'), page.name);
            if (n) {
              await guard(() => api.updatePage(page.id, { name: n }));
              await refreshPages();
            }
          }}>✎</button>
          <button className="btn sm danger" onClick={async () => {
            if (!(await confirmDialog(t('Xóa trang?', 'Delete page?'), page.name, t('Xóa', 'Delete'), true))) return;
            await guard(() => api.deletePage(page.id));
            await refreshPages();
          }}>🗑</button>
        </>}
      </div>
      <p className="muted small">{t('★ = trang dùng chung cho mọi dự án. Bấm nút để phát; nút "Lặp" bấm lần nữa để dừng. Kéo thả file vào nút để gán.', '★ = shared page. Click to play; loop pads stop on second click. Drop a file on a pad to assign it.')}</p>
      <div className="pad-grid">
        {pads.map((p) => {
          const active = snap.pads.includes(p.id);
          return (
            <div key={p.id} className={'pad' + (active ? ' active' : '') + (p.file_path ? '' : ' empty')} style={{ background: p.color }}
              data-testid={'pad-' + p.idx}
              onClick={async () => {
                if (p.file_path) await triggerPad(p);
                else if (!locked) await assign(p);
                else toast(t('Nút chưa có file', 'Pad has no file'), 'info');
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                if (!locked) setEdit(p);
              }}
              onDragOver={(e) => {
                if (!locked && e.dataTransfer.types.includes('Files')) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              onDrop={(e) => {
                if (locked || !e.dataTransfer.files.length) return;
                e.preventDefault();
                e.stopPropagation();
                void assign(p, window.kea.pathForFile(e.dataTransfer.files[0]));
              }}>
              <div className="pad-label">{p.label || (p.file_path ? baseName(p.file_path) : t('+ Gán file', '+ Assign file'))}</div>
              <div className="pad-meta">
                {p.hotkey && <span className="kbd">{displayCombo(p.hotkey)}</span>}
                {p.mode === 'loop' && <span>⟲</span>}
                {p.overlap === 'replace' && <span title={t('Thay thế', 'Replace')}>⇥</span>}
                {!p.file_path && p.label && <span className="muted">{t('chưa có file', 'no file')}</span>}
              </div>
              {!locked && <button className="pad-edit" onClick={(e) => {
                e.stopPropagation();
                setEdit(p);
              }}>⚙</button>}
            </div>
          );
        })}
      </div>
      {edit && <PadEditor pad={edit} onClose={() => setEdit(null)} onAssign={(path) => assign(edit, path)} />}
    </div>
  );
}

function PadEditor({ pad, onClose, onAssign }: { pad: Pad; onClose: () => void; onAssign: (p?: string) => Promise<void> }) {
  const t = useT();
  const live = useApp((s) => s.pads.find((p) => p.id === pad.id)) ?? pad;
  const [f, setF] = useState<Pad>(pad);
  const [capturing, setCapturing] = useState(false);
  const save = async () => {
    const r = await guard(() => api.updatePad(pad.id, { label: f.label, color: f.color, hotkey: f.hotkey, volume: f.volume, mode: f.mode, overlap: f.overlap, duck: f.duck }));
    if (r) {
      await refreshPads();
      onClose();
    }
  };
  const reserved = Object.values(useApp.getState().settings!.hotkeys);
  return (
    <Modal title={t('Thiết lập nút hiệu ứng', 'Pad settings')} onClose={onClose} footer={<>
      <button className="btn" onClick={onClose}>{t('Hủy', 'Cancel')}</button>
      <button className="btn primary" onClick={() => void save()}>{t('Lưu', 'Save')}</button>
    </>}>
      <div className="form-grid">
        <Field label={t('Tên nút', 'Label')}><input className="input" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        <Field label={t('Phím tắt', 'Hotkey')}>
          <div className="row">
            <input className="input mono" readOnly data-hotkey-capture="1" value={capturing ? t('Nhấn phím…', 'Press a key…') : displayCombo(f.hotkey)}
              onFocus={() => setCapturing(true)} onBlur={() => setCapturing(false)}
              onKeyDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') return (e.target as HTMLInputElement).blur();
                const c = comboFromEvent(e.nativeEvent);
                if (!c) return;
                if (reserved.includes(c)) {
                  toast(t('Phím này đang dùng cho lệnh điều khiển chính', 'Key already used by a main control'), 'warn');
                  return;
                }
                setF({ ...f, hotkey: c });
                (e.target as HTMLInputElement).blur();
              }} />
            <button className="btn sm" onClick={() => setF({ ...f, hotkey: '' })}>✕</button>
          </div>
        </Field>
      </div>
      <Field label={t('Màu nút', 'Color')}>
        <div className="colors">{PAD_COLORS.map((c) => <button key={c} className={'color-dot big' + (f.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setF({ ...f, color: c })} />)}</div>
      </Field>
      <Field label={t('Âm lượng riêng', 'Volume')}><Slider value={f.volume} min={0} max={1.5} onChange={(v) => setF({ ...f, volume: v })} /></Field>
      <div className="form-grid">
        <Field label={t('Chế độ phát', 'Play mode')}>
          <select className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as Pad['mode'] })}>
            <option value="once">{t('Phát một lần', 'One shot')}</option>
            <option value="loop">{t('Lặp (bấm lại để dừng)', 'Loop (click again to stop)')}</option>
          </select>
        </Field>
        <Field label={t('Khi đang có hiệu ứng khác', 'When other SFX are playing')}>
          <select className="input" value={f.overlap} onChange={(e) => setF({ ...f, overlap: e.target.value as Pad['overlap'] })}>
            <option value="overlay">{t('Phát chồng', 'Overlay')}</option>
            <option value="replace">{t('Thay thế (dừng hiệu ứng đang chạy)', 'Replace (stop running SFX)')}</option>
          </select>
        </Field>
      </div>
      <label className="check"><input type="checkbox" checked={!!f.duck} onChange={(e) => setF({ ...f, duck: e.target.checked ? 1 : 0 })} /> {t('Giảm nhạc nền (Deck B) khi phát hiệu ứng này', 'Duck Deck B while this pad plays')}</label>
      <div className="file-box">
        <div className="small">{live.file_path || t('(chưa có file)', '(no file)')}</div>
        <div className="row">
          <button className="btn sm" onClick={() => void onAssign()}>{live.file_path ? t('Thay file', 'Replace file') : t('Gán file', 'Assign file')}</button>
          {live.file_path && <button className="btn sm" onClick={async () => {
            await guard(() => api.updatePad(pad.id, { file_path: '' }));
            await refreshPads();
          }}>{t('Bỏ file', 'Clear file')}</button>}
        </div>
      </div>
    </Modal>
  );
}
