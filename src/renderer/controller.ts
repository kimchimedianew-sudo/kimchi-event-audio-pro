import { AudioEngine, type DeckName, type PlayItem } from './audio/engine';
import { api, mediaUrl } from './api';
import {
  confirmDialog, cueToItem, currentProject, guard, isCuePlayable, nextReadyCue, refreshCues, toast, trackToItem, useApp,
} from './store';
import type { Cue, Pad, Settings, Track } from '../shared/types';
import { tr } from './i18n';

const get = useApp.getState;
const set = useApp.setState;
const L = (vi: string, en: string) => tr(get().settings?.language, vi, en);

export function engine(): AudioEngine {
  const e = get().engine;
  if (!e) throw new Error('Audio engine not ready');
  return e;
}

export async function initEngine(s: Settings) {
  const e = new AudioEngine(s.latencyHint);
  applyEngineSettings(e, s);
  try {
    await e.setProgramDevice(s.programDeviceId);
  } catch {
    toast(L('Không mở được thiết bị Program Output đã chọn — đang tắt tiếng để an toàn. Vào Cài đặt để chọn lại.',
      'Selected Program Output device unavailable — output muted for safety. Choose a device in Settings.'), 'error');
    e.deviceLost = 'program';
    e.guard.gain.value = 0;
  }
  e.previewDeviceId = s.previewDeviceId;
  e.hooks = {
    next: (deck, cur) => nextItem(deck, cur),
    onStarted: (deck, item) => {
      const p = currentProject();
      void api.addHistory({ project_id: p?.id ?? null, project_name: p?.name ?? '', deck, title: item.title, file_path: item.path, action: 'play' });
      if (deck === 'A' && item.cueId) void markPlayedAndArmNext(item.cueId);
    },
    onEnded: () => {},
    onError: (msg) => toast(msg, 'error'),
  };
  set({ engine: e });
  return e;
}

export function applyEngineSettings(e: AudioEngine, s: Settings) {
  e.setMaster(s.masterVolume);
  e.setDeckVolume('B', s.deckBVolume);
  e.setSoundboardVolume(s.soundboardVolume);
  e.crossfade = s.crossfadeSeconds;
  e.duckEnabled = s.duckEnabled;
  e.duckLevel = s.duckLevel;
  e.duckAttack = s.duckAttack;
  e.duckRelease = s.duckRelease;
  e.deckAMode = s.deckAMode;
  e.deckBMode = s.deckBMode;
}

async function markPlayedAndArmNext(cueId: number) {
  const c = get().cues.find((x) => x.id === cueId);
  if (c && c.status === 'ready') {
    await api.updateCue(cueId, { status: 'played' });
    set((s) => ({ cues: s.cues.map((x) => (x.id === cueId ? { ...x, status: 'played' } : x)) }));
  }
  if (c?.deck === 'A' || !c) {
    const n = nextReadyCue(cueId);
    set({ armedCueId: n?.id ?? null, selectedCueIds: n ? [n.id] : get().selectedCueIds });
  }
}

function nextItem(deck: DeckName, cur: PlayItem | null): PlayItem | null {
  if (deck === 'A') {
    // a library track / ceremony tile never chains into the project's cue list
    if (cur && cur.cueId == null) return null;
    const n = nextReadyCue(cur?.cueId ?? null, 'A');
    return n ? cueToItem(n) : null;
  }
  // Deck B background playlist (cycles)
  const src = get().bgmSource;
  if (src.kind === 'category') {
    const list = get().tracks.filter((t) => t.category_ids.includes(src.id) && !t.file_missing);
    if (!list.length) return null;
    const i = list.findIndex((t) => cur?.trackId === t.id);
    return trackToItem(list[(i + 1) % list.length]);
  }
  const list = get().cues.filter((c) => c.deck === 'B' && c.status !== 'cancelled' && isCuePlayable(c));
  if (!list.length) return null;
  const i = list.findIndex((c) => cur?.cueId === c.id);
  return cueToItem(list[(i + 1) % list.length]);
}

// ------------------------------------------------------------------ Deck A
export async function playCue(c: Cue, opts: { from?: number } = {}) {
  if (!isCuePlayable(c)) {
    toast(c.needs_conversion ? L('Tiết mục cần chuyển đổi sang âm thanh trước khi phát', 'This cue must be converted to audio first')
      : L('Tiết mục chưa có file nhạc', 'This cue has no audio file'), 'warn');
    return;
  }
  if (!(await api.fileExists(c.file_path))) {
    toast(L('Thiếu file: ', 'Missing file: ') + c.file_path, 'error');
    return;
  }
  const e = engine();
  const deck: DeckName = c.deck === 'B' ? 'B' : 'A';
  const playing = e[deck].cur.playing;
  await e.play(deck, cueToItem(c), { crossfade: playing && deck === 'B' ? get().settings!.crossfadeSeconds : 0, from: opts.from });
}

/** GO: plays the armed (stand-by) cue, or the selected one. */
export async function go() {
  const s = get();
  const id = s.armedCueId ?? s.selectedCueIds[0];
  const c = s.cues.find((x) => x.id === id);
  if (!c) {
    toast(L('Chưa chọn tiết mục để phát', 'No cue selected'), 'warn');
    return;
  }
  await playCue(c);
}

/** Enter: plays the currently selected row. */
export async function goSelected() {
  const s = get();
  const c = s.cues.find((x) => x.id === s.selectedCueIds[0]);
  if (c) await playCue(c);
  else await go();
}

export async function playPause() {
  const e = engine();
  const st = e.A.status;
  if (st === 'playing' || st === 'paused' || (st === 'ready' && e.A.cur.item && e.A.cur.el.currentTime > (e.A.cur.item.startAt || 0) + 0.05)) {
    await e.togglePause('A');
  } else if (st === 'ready' && e.A.cur.item && get().armedCueId === e.A.cur.item.cueId) {
    await e.togglePause('A'); // prepared (e.g. after recovery) -> start it
  } else {
    await go();
  }
}

export function stopDeck(deck: DeckName = 'A') {
  engine().stop(deck);
}

export async function nextCue() {
  const e = engine();
  const cur = e.A.cur.item?.cueId ?? null;
  const n = cur == null ? get().cues.find((c) => c.id === get().armedCueId) ?? nextReadyCue(null) : nextReadyCue(cur);
  if (!n) return toast(L('Không còn tiết mục tiếp theo', 'No next cue'), 'info');
  await playCue(n);
}

export async function prevCue() {
  const e = engine();
  const cues = get().cues.filter((c) => c.deck === 'A' && isCuePlayable(c) && c.status !== 'cancelled');
  const cur = e.A.cur.item?.cueId ?? get().armedCueId;
  const i = cues.findIndex((c) => c.id === cur);
  const p = i > 0 ? cues[i - 1] : null;
  if (!p) return toast(L('Không có tiết mục trước', 'No previous cue'), 'info');
  await playCue(p);
}

export function fadeOut(deck: DeckName = 'A') {
  engine().fadeOut(deck, get().settings!.manualFadeSeconds);
}
export async function fadeIn(deck: DeckName = 'A') {
  const e = engine();
  if (!e[deck].cur.item) {
    if (deck === 'A') {
      const c = get().cues.find((x) => x.id === (get().armedCueId ?? get().selectedCueIds[0]));
      if (!c || !isCuePlayable(c)) return toast(L('Chưa chọn tiết mục', 'No cue selected'), 'warn');
      await e.cue('A', cueToItem(c));
    } else return;
  }
  await e.fadeIn(deck, get().settings!.manualFadeSeconds);
}

export function panic() {
  engine().panic();
  toast(L('PANIC STOP — đã dừng toàn bộ âm thanh', 'PANIC STOP — all audio stopped'), 'warn');
}

export function toggleMute() {
  const e = engine();
  e.setMuted(!e.getSnapshot().muted);
}

// ------------------------------------------------------------------ Deck B (background)
export async function playBgm() {
  const e = engine();
  if (e.B.cur.item && (e.B.status === 'paused' || e.B.status === 'ready')) return e.togglePause('B');
  if (e.B.status === 'playing') return e.togglePause('B');
  const first = nextItem('B', null);
  if (!first) {
    return toast(L('Danh sách nhạc nền trống: đặt tiết mục sang Deck B hoặc chọn một danh mục thư viện',
      'Background list is empty: set cues to Deck B or choose a library category'), 'warn');
  }
  await e.play('B', first);
}
export async function nextBgm() {
  const e = engine();
  const n = nextItem('B', e.B.cur.item);
  if (n) await e.play('B', n, { crossfade: e.B.cur.playing ? get().settings!.crossfadeSeconds : 0 });
}

export async function playTrack(t: Track, deck: DeckName) {
  if (t.file_missing) return toast(L('Thiếu file: ', 'Missing file: ') + t.file_path, 'error');
  const e = engine();
  await e.play(deck, trackToItem(t), { crossfade: e[deck].cur.playing ? get().settings!.crossfadeSeconds : 0 });
}

// ------------------------------------------------------------------ preview (headphones)
export async function preview(key: string, title: string, path: string, from = 0) {
  const e = engine();
  const devs = await navigator.mediaDevices.enumerateDevices();
  const ok = e.canPreview(devs);
  if (!ok.ok) {
    const msg = ok.reason === 'SAME_DEVICE'
      ? L('Thiết bị nghe thử đang trùng với loa sân khấu (Program). Để an toàn, phần mềm không phát nghe thử.',
        'Preview device is the same as Program Output. For safety preview is blocked.')
      : ok.reason === 'PREVIEW_DEVICE_MISSING'
        ? L('Không tìm thấy thiết bị nghe thử đã chọn (tai nghe đã rút?)', 'Preview device not found (headphones unplugged?)')
        : L('Chưa chọn thiết bị nghe thử riêng (tai nghe). Vào Cài đặt → Thiết bị âm thanh.',
          'No separate preview device selected. Go to Settings → Audio devices.');
    toast(msg, 'warn', 6000);
    return;
  }
  await guard(() => e.preview(key, title, mediaUrl(path), from));
}

// ------------------------------------------------------------------ soundboard
export async function triggerPad(p: Pad) {
  if (!p.file_path) return false;
  engine().playPad({
    id: p.id, url: mediaUrl(p.file_path), path: p.file_path, label: p.label, volume: p.volume, mode: p.mode,
    overlap: p.overlap, duck: !!p.duck,
  });
  return true;
}

// ------------------------------------------------------------------ quick slots (F1..F7)
export async function fireQuickSlot(key: string) {
  const s = get();
  const slot = s.settings?.quickSlots.find((q) => q.key === key);
  if (!slot) return false;
  const t = slot.target;
  if (!t) {
    toast(`${key}: ${slot.label} — ${L('chưa được gán. Vào Cài đặt → Phím nhanh.', 'not assigned. See Settings → Quick keys.')}`, 'info');
    return true;
  }
  if (t.kind === 'cue') {
    const c = s.cues.find((x) => x.id === t.id);
    if (!c) return toast(L('Tiết mục gán cho phím không thuộc dự án đang mở', 'Assigned cue is not in the open project'), 'warn'), true;
    await playCue(c);
  } else if (t.kind === 'track') {
    const tr = s.tracks.find((x) => x.id === t.id);
    if (!tr) return toast(L('Không tìm thấy bài trong thư viện', 'Track not found'), 'warn'), true;
    await playTrack(tr, t.deck);
  } else if (t.kind === 'pad') {
    const pad = await api.getPad(t.id);
    if (!pad?.file_path) return toast(L('Nút hiệu ứng chưa có file', 'Pad has no file'), 'warn'), true;
    await triggerPad(pad);
  }
  return true;
}

// ------------------------------------------------------------------ safety helpers
export function isPathBusy(path: string) {
  const e = get().engine;
  return !!e && !!path && e.isPathPlaying(path);
}

export async function guardNotPlaying(paths: string[]): Promise<boolean> {
  const busy = paths.filter((p) => isPathBusy(p));
  if (busy.length) {
    toast(L('Không thể xóa/thay thế/đổi tên nhạc đang phát. Hãy dừng bài trước.', 'Cannot delete/replace/rename audio that is playing. Stop it first.'), 'warn', 6000);
    return false;
  }
  return true;
}

export async function requestQuit() {
  const e = get().engine;
  if (e?.anythingPlaying()) {
    const ok = await confirmDialog(L('Đang phát nhạc!', 'Audio is playing!'),
      L('Thoát phần mềm sẽ dừng toàn bộ âm thanh. Bạn chắc chắn muốn thoát?', 'Quitting stops all audio. Quit anyway?'),
      L('Thoát', 'Quit'), true);
    if (!ok) return;
  }
  await api.setRecovery(null);
  await api.confirmQuit();
}

export async function reloadCuesKeepingSelection() {
  await refreshCues();
}
