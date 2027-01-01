import { useEffect, useRef, useState } from 'react';
import {
  useApp, refreshProjects, refreshLibrary, refreshCues, refreshPages, openProject, toast, confirmDialog, guard, type View, cueToItem,
} from './store';
import { api } from './api';
import { useT } from './i18n';
import {
  engine, fadeIn, fadeOut, fireQuickSlot, goSelected, initEngine, nextCue, panic, playBgm, playPause, prevCue, requestQuit,
  stopDeck, toggleMute, triggerPad,
} from './controller';
import { comboFromEvent, isTypingTarget } from './hotkeys';
import { TransportBar } from './components/TransportBar';
import { RightPanel } from './components/RightPanel';
import { Modal, useEngine } from './components/ui';
import { HomeView } from './views/Home';
import { LibraryView } from './views/Library';
import { RitualView } from './views/Ritual';
import { ProjectsView } from './views/Projects';
import { CueListView } from './views/CueList';
import { SoundboardView } from './views/Soundboard';
import { ConvertView } from './views/Convert';
import { SettingsView } from './views/Settings';
import { PreshowView } from './views/Preshow';
import { HistoryView } from './views/History';
import type { ConvertJob } from '../shared/types';

const PLAYBACK_ACTIONS = new Set(['playPause', 'goSelected', 'stopA', 'nextCue', 'prevCue', 'fadeOut', 'fadeIn', 'restart', 'toggleLoop', 'mute', 'deckBPlayPause', 'selectUp', 'selectDown']);

export function App() {
  const t = useT();
  const ready = useApp((s) => s.ready);
  const view = useApp((s) => s.view);
  const showMode = useApp((s) => s.showMode);
  const info = useApp((s) => s.info);
  const [recovery, setRecovery] = useState<boolean>(false);

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    // read-only hook used by the automated end-to-end tests and for support diagnostics (Ctrl+Shift+I)
    (window as any).__kea = { state: () => useApp.getState(), refreshCues, refreshLibrary, refreshPages };
    (async () => {
      const [info, settings] = await Promise.all([api.getAppInfo(), api.getSettings()]);
      useApp.setState({ info, settings });
      await initEngine(settings);
      await Promise.all([refreshProjects(), refreshLibrary()]);
      const pid = settings.lastProjectId && useApp.getState().projects.some((p) => p.id === settings.lastProjectId) ? settings.lastProjectId : null;
      await openProject(pid, false);
      useApp.setState({ ready: true, jobs: await api.listJobs() });
      if (info.lastSessionCrashed && info.recovery?.cueId) setRecovery(true);
      if (!info.ffmpeg.ok) toast(t('Không tìm thấy FFmpeg — chức năng chuyển đổi/waveform sẽ không hoạt động. Xem Cài đặt.', 'FFmpeg not found — conversion/waveform disabled. See Settings.'), 'error', 10000);
    })().catch((e) => toast(String(e?.message ?? e), 'error', 15000));
    const offs = [
      window.kea.on('jobs:update', (j) => useApp.setState({ jobs: j as ConvertJob[] })),
      window.kea.on('cues:changed', () => void refreshCues()),
      window.kea.on('library:changed', () => void refreshLibrary()),
      window.kea.on('app:before-close', () => void requestQuit()),
      window.kea.on('power:resume', () => void useApp.getState().engine?.checkDevices()),
    ];
    const stopDrop = (e: DragEvent) => {
      e.preventDefault(); // never let a stray drop navigate the window away
    };
    window.addEventListener('dragover', stopDrop);
    window.addEventListener('drop', stopDrop);
    return () => {
      offs.forEach((o) => o());
      window.removeEventListener('dragover', stopDrop);
      window.removeEventListener('drop', stopDrop);
    };
  }, []);

  // ---------------------------------------------------------------- crash-recovery snapshot (every 1 s)
  useEffect(() => {
    let last = '';
    const id = setInterval(() => {
      const s = useApp.getState();
      const e = s.engine;
      if (!e || !s.ready) return;
      const a = e.getSnapshot().A;
      const state = { projectId: s.projectId, cueId: a.item?.cueId ?? null, position: Math.floor(a.position), wasPlaying: a.status === 'playing', savedAt: new Date().toISOString() };
      const k = JSON.stringify({ ...state, savedAt: '' });
      if (k !== last) {
        last = k;
        void api.setRecovery(state);
      }
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = async (e: KeyboardEvent) => {
      const st = useApp.getState();
      if (!st.ready || !st.settings) return;
      if (st.confirm || st.prompt) return; // dialogs own the keyboard
      if (document.querySelector('.modal-backdrop') && e.key !== 'Escape') {
        // allow PANIC even with a modal open
        const c0 = comboFromEvent(e);
        if (c0 && c0 === st.settings.hotkeys.panic) {
          e.preventDefault();
          panic();
        }
        return;
      }
      if ((e.target as HTMLElement)?.dataset?.hotkeyCapture) return;
      const combo = comboFromEvent(e);
      if (!combo) return;
      const hk = st.settings.hotkeys;
      const action = Object.keys(hk).find((k) => hk[k] === combo);
      const typing = isTypingTarget(e.target);
      if (action === 'panic') {
        e.preventDefault();
        panic();
        return;
      }
      if (typing) {
        // while typing only non-playback shortcuts (save / search / add files) work
        if (!action || PLAYBACK_ACTIONS.has(action)) return;
      }
      if (e.repeat && action !== 'selectUp' && action !== 'selectDown') {
        if (action) e.preventDefault();
        return;
      }
      if (action) {
        e.preventDefault();
        switch (action) {
          case 'playPause': return void playPause();
          case 'goSelected': return void goSelected();
          case 'stopA': return stopDeck('A');
          case 'nextCue': return void nextCue();
          case 'prevCue': return void prevCue();
          case 'fadeOut': return fadeOut('A');
          case 'fadeIn': return void fadeIn('A');
          case 'restart': return engine().restart('A');
          case 'toggleLoop': return engine().toggleLoop('A');
          case 'mute': return toggleMute();
          case 'deckBPlayPause': return void playBgm();
          case 'search': return useApp.setState((s) => ({ searchFocusTick: s.searchFocusTick + 1, view: s.view === 'library' ? 'library' : s.projectId ? 'cues' : 'library' }));
          case 'addFiles': return window.dispatchEvent(new CustomEvent('kea:add-files'));
          case 'save': return void guard(async () => {
            await api.createBackup('manual');
          }, t('Đã lưu (dữ liệu luôn được tự động lưu) và tạo bản sao lưu', 'Saved (data is auto-saved) and backup created'));
          case 'selectUp':
          case 'selectDown': {
            const cues = st.cues;
            if (!cues.length) return;
            const i = cues.findIndex((c) => c.id === st.selectedCueIds[0]);
            const ni = action === 'selectUp' ? Math.max(0, i - 1) : Math.min(cues.length - 1, i + 1);
            useApp.setState({ selectedCueIds: [cues[ni].id], armedCueId: cues[ni].id });
            document.querySelector(`[data-cue-id="${cues[ni].id}"]`)?.scrollIntoView({ block: 'nearest' });
            return;
          }
        }
        return;
      }
      if (typing) return;
      // quick slots F1..F7 (or any key configured there)
      if (st.settings.quickSlots.some((q) => q.key === combo)) {
        e.preventDefault();
        await fireQuickSlot(combo);
        return;
      }
      // soundboard pad hotkeys (current page)
      const pad = st.pads.find((p) => p.hotkey === combo);
      if (pad) {
        e.preventDefault();
        await triggerPad(pad);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!ready) {
    return (
      <div className="splash">
        <img src="./logo.svg" alt="" width={96} height={96} />
        <h1>KIMCHI EVENT AUDIO PRO</h1>
        <p>{t('Đang khởi động…', 'Starting…')}</p>
      </div>
    );
  }

  return (
    <div className={'app' + (showMode ? ' show-mode' : '')}>
      <Sidebar />
      <div className="main">
        <TopBar />
        <DeviceBanner />
        {recovery && info?.recovery && <RecoveryBanner onClose={() => setRecovery(false)} />}
        <Split>
          <div className="center">{renderView(view)}</div>
          <RightPanel />
        </Split>
      </div>
      <TransportBar />
      <Dialogs />
      <Toasts />
    </div>
  );
}

function renderView(v: View) {
  switch (v) {
    case 'home': return <HomeView />;
    case 'library': return <LibraryView />;
    case 'ritual': return <RitualView />;
    case 'projects': return <ProjectsView />;
    case 'cues': return <CueListView />;
    case 'soundboard': return <SoundboardView />;
    case 'convert': return <ConvertView />;
    case 'settings': return <SettingsView />;
    case 'preshow': return <PreshowView />;
    case 'history': return <HistoryView />;
  }
}

/** Center | right panel with a draggable divider (width remembered). */
function Split({ children }: { children: [React.ReactNode, React.ReactNode] }) {
  const [w, setW] = useState(() => Number(localStorage.getItem('rightWidth')) || 380);
  const drag = useRef<{ x: number; w: number } | null>(null);
  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!drag.current) return;
      const nw = Math.max(300, Math.min(640, drag.current.w - (e.clientX - drag.current.x)));
      setW(nw);
    };
    const up = () => {
      if (drag.current) localStorage.setItem('rightWidth', String(w));
      drag.current = null;
      document.body.classList.remove('resizing');
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [w]);
  return (
    <div className="split" style={{ gridTemplateColumns: `1fr 6px ${w}px` }}>
      {children[0]}
      <div className="splitter" onMouseDown={(e) => {
        drag.current = { x: e.clientX, w };
        document.body.classList.add('resizing');
      }} />
      {children[1]}
    </div>
  );
}

function Sidebar() {
  const t = useT();
  const view = useApp((s) => s.view);
  const showMode = useApp((s) => s.showMode);
  const jobs = useApp((s) => s.jobs);
  const running = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const items: [View, string, string, boolean][] = [
    ['home', '⌂', t('Trang chủ', 'Home'), true],
    ['ritual', '▣', t('Nhạc nghi thức', 'Ceremony music'), true],
    ['library', '♫', t('Thư viện nhạc', 'Music library'), true],
    ['projects', '▦', t('Dự án sự kiện', 'Event projects'), !showMode],
    ['cues', '☰', t('Danh sách tiết mục', 'Cue list'), true],
    ['soundboard', '◉', 'Soundboard', true],
    ['convert', '⇄', t('Chuyển đổi file', 'Convert files'), !showMode],
    ['preshow', '✓', t('Kiểm tra trước show', 'Pre-show check'), true],
    ['history', '⏱', t('Lịch sử phát', 'Play history'), true],
    ['settings', '⚙', t('Cài đặt', 'Settings'), !showMode],
  ];
  return (
    <nav className="sidebar">
      <div className="brand">
        <img src="./logo.svg" alt="" width={34} height={34} />
        <div>
          <div className="brand-name">KIMCHI</div>
          <div className="brand-sub">EVENT AUDIO PRO</div>
        </div>
      </div>
      {items.filter((i) => i[3]).map(([v, icon, label]) => (
        <button key={v} className={'nav' + (view === v ? ' active' : '')} onClick={() => useApp.setState({ view: v })} data-testid={'nav-' + v}>
          <span className="nav-icon">{icon}</span>
          <span>{label}</span>
          {v === 'convert' && running > 0 && <span className="pill">{running}</span>}
        </button>
      ))}
      <div className="sidebar-foot">KIMCHI MEDIA</div>
    </nav>
  );
}

function TopBar() {
  const t = useT();
  const projects = useApp((s) => s.projects);
  const pid = useApp((s) => s.projectId);
  const showMode = useApp((s) => s.showMode);
  const settings = useApp((s) => s.settings)!;
  const lang = settings.language;
  const [clock, setClock] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const p = projects.find((x) => x.id === pid);

  const toggleShow = async () => {
    if (!showMode) {
      let sleepOk = false;
      if (settings.preventSleepInShowMode) sleepOk = await api.setPreventSleep(true);
      useApp.setState({ showMode: true, view: 'cues' });
      toast(t('Đã vào SHOW MODE: khóa chỉnh sửa', 'SHOW MODE on: editing locked') + (sleepOk ? t(' · chặn máy ngủ', ' · sleep prevented') : ''), 'ok');
    } else {
      const ok = await confirmDialog(t('Thoát Show Mode?', 'Leave Show Mode?'), t('Các thao tác chỉnh sửa sẽ được mở khóa.', 'Editing will be unlocked.'), t('Thoát Show Mode', 'Leave'));
      if (!ok) return;
      await api.setPreventSleep(false);
      useApp.setState({ showMode: false });
    }
  };

  return (
    <header className="topbar">
      <div className="project-pick">
        <span className="muted">{t('Dự án', 'Project')}:</span>
        <select value={pid ?? ''} disabled={showMode} onChange={(e) => void openProject(e.target.value ? Number(e.target.value) : null)} data-testid="project-select">
          <option value="">{t('— Chưa chọn —', '— None —')}</option>
          {projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {p && <span className="muted small">{[p.client, p.event_date, p.venue].filter(Boolean).join(' · ')}</span>}
      </div>
      <div className="topbar-right">
        <button className="btn sm" onClick={() => void api.saveSettings({ language: lang === 'vi' ? 'en' : 'vi' }).then((s) => useApp.setState({ settings: s }))} title="Language">
          {lang === 'vi' ? 'VI' : 'EN'}
        </button>
        <button className={'btn show-toggle' + (showMode ? ' on' : '')} onClick={() => void toggleShow()} data-testid="show-mode">
          {showMode ? '● SHOW MODE' : t('Bật Show Mode', 'Show Mode')}
        </button>
        <span className="clock mono">{clock.toLocaleTimeString('vi-VN')}</span>
      </div>
    </header>
  );
}

function DeviceBanner() {
  const t = useT();
  const snap = useEngine();
  if (!snap.deviceLost) return null;
  return (
    <div className="banner error">
      {snap.deviceLost === 'program'
        ? t('MẤT KẾT NỐI THIẾT BỊ PROGRAM OUTPUT! Âm thanh đã được tắt, phần mềm KHÔNG tự chuyển sang loa khác. Cắm lại thiết bị rồi bấm "Kết nối lại".',
          'PROGRAM OUTPUT DEVICE LOST! Output muted; the app will NOT switch to another speaker. Reconnect the device and press "Reconnect".')
        : t('Mất kết nối thiết bị nghe thử (tai nghe).', 'Preview device disconnected.')}
      {snap.deviceLost === 'program' && (
        <button className="btn sm" onClick={async () => {
          const ok = await engine().reconnectProgram();
          toast(ok ? t('Đã kết nối lại thiết bị', 'Device reconnected') : t('Vẫn chưa thấy thiết bị', 'Device still missing'), ok ? 'ok' : 'error');
        }}>{t('Kết nối lại', 'Reconnect')}</button>
      )}
    </div>
  );
}

function RecoveryBanner({ onClose }: { onClose: () => void }) {
  const t = useT();
  const info = useApp((s) => s.info)!;
  const cues = useApp((s) => s.cues);
  const r = info.recovery!;
  const c = cues.find((x) => x.id === r.cueId);
  return (
    <div className="banner warn">
      {t('Phần mềm đã khởi động lại sau sự cố. Danh sách phát đã được khôi phục. KHÔNG có bài nào tự phát.', 'The app restarted after a crash. Playlist restored. NOTHING plays automatically.')}
      {c && <> {t('Bài đang phát trước đó', 'Previously playing')}: <b>{c.title}</b> @ {Math.floor(r.position / 60)}:{String(r.position % 60).padStart(2, '0')}</>}
      {c && (
        <button className="btn sm" onClick={async () => {
          await engine().cue('A', cueToItem(c), r.position);
          useApp.setState({ armedCueId: c.id, selectedCueIds: [c.id] });
          toast(t('Đã chuẩn bị bài tại vị trí cũ trên Deck A — bấm Play khi sẵn sàng', 'Prepared on Deck A at the previous position — press Play when ready'), 'ok');
          onClose();
        }}>{t('Chuẩn bị tại vị trí cũ (không phát)', 'Prepare at previous position (no play)')}</button>
      )}
      <button className="btn ghost sm" onClick={onClose}>✕</button>
    </div>
  );
}

function Dialogs() {
  const t = useT();
  const c = useApp((s) => s.confirm);
  const p = useApp((s) => s.prompt);
  const [val, setVal] = useState('');
  useEffect(() => setVal(p?.value ?? ''), [p]);
  if (c) {
    const close = (ok: boolean) => {
      useApp.setState({ confirm: null });
      c.resolve(ok);
    };
    return (
      <Modal title={c.title} onClose={() => close(false)} footer={<>
        <button className="btn" onClick={() => close(false)}>{t('Hủy', 'Cancel')}</button>
        <button className={'btn ' + (c.danger ? 'danger' : 'primary')} autoFocus onClick={() => close(true)} data-testid="confirm-ok">{c.okText ?? 'OK'}</button>
      </>}>
        {c.body && <p>{c.body}</p>}
      </Modal>
    );
  }
  if (p) {
    const close = (v: string | null) => {
      useApp.setState({ prompt: null });
      p.resolve(v);
    };
    return (
      <Modal title={p.title} onClose={() => close(null)} footer={<>
        <button className="btn" onClick={() => close(null)}>{t('Hủy', 'Cancel')}</button>
        <button className="btn primary" onClick={() => close(val)} data-testid="prompt-ok">OK</button>
      </>}>
        {p.label && <p>{p.label}</p>}
        <input className="input wide" autoFocus value={val} onChange={(e) => setVal(e.target.value)} data-testid="prompt-input"
          onKeyDown={(e) => {
            if (e.key === 'Enter') close(val);
          }} />
      </Modal>
    );
  }
  return null;
}

function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((x) => <div key={x.id} className={'toast ' + x.kind} onClick={() => useApp.setState((s) => ({ toasts: s.toasts.filter((y) => y.id !== x.id) }))}>{x.text}</div>)}
    </div>
  );
}
