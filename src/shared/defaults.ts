import type { HotkeyMap, QuickSlot, Settings } from './types';

// Built-in event-ritual categories, created on first run. Users can rename, reorder or delete them.
/**
 * Event-purpose categories. `key` is a stable identifier used by the built-in library and templates,
 * so a category keeps working after the user renames it.
 */
export const CATEGORY_DEFS: { key: string; vi: string; en: string; legacy?: string[] }[] = [
  { key: 'welcome', vi: 'Nhạc đón khách', en: 'Guest welcome' },
  { key: 'vip', vi: 'Nhạc đón đại biểu', en: 'VIP / delegate welcome', legacy: ['Nhạc đón tiếp đại biểu, VIP'] },
  { key: 'onstage', vi: 'Nhạc mời đại biểu lên sân khấu', en: 'Inviting guests on stage' },
  { key: 'intro', vi: 'Nhạc giới thiệu đại biểu', en: 'Guest introduction' },
  { key: 'anthem', vi: 'Nhạc chào cờ, quốc ca', en: 'Flag salute / national anthem' },
  { key: 'opening', vi: 'Nhạc khai mạc', en: 'Opening' },
  { key: 'mc', vi: 'Nhạc nền MC', en: 'MC background' },
  { key: 'speech', vi: 'Nhạc phát biểu', en: 'Speech' },
  { key: 'flowers', vi: 'Nhạc trao hoa', en: 'Flower presentation', legacy: ['Nhạc tặng hoa'] },
  { key: 'gifts', vi: 'Nhạc trao quà', en: 'Gift presentation' },
  { key: 'awards', vi: 'Nhạc trao giải', en: 'Awards', legacy: ['Nhạc trao giải và vinh danh'] },
  { key: 'honors', vi: 'Nhạc vinh danh', en: 'Honors' },
  { key: 'signing', vi: 'Nhạc ký kết', en: 'Signing ceremony', legacy: ['Nhạc ký kết hợp tác'] },
  { key: 'ribbon', vi: 'Nhạc cắt băng khánh thành', en: 'Ribbon cutting' },
  { key: 'groundbreaking', vi: 'Nhạc khởi công, động thổ', en: 'Groundbreaking', legacy: ['Nhạc động thổ, khởi công'] },
  { key: 'activation', vi: 'Nhạc nghi thức kích hoạt', en: 'Activation ceremony' },
  { key: 'keymoment', vi: 'Nhạc Key Moment', en: 'Key moment' },
  { key: 'countdown', vi: 'Nhạc đếm ngược', en: 'Countdown' },
  { key: 'toast', vi: 'Nhạc nâng ly', en: 'Toast', legacy: ['Nhạc nâng ly khai tiệc'] },
  { key: 'cake', vi: 'Nhạc cắt bánh', en: 'Cake cutting', legacy: ['Nhạc cắt bánh sinh nhật'] },
  { key: 'birthday', vi: 'Nhạc chúc mừng sinh nhật', en: 'Happy birthday' },
  { key: 'dining', vi: 'Nhạc dùng tiệc', en: 'Dining' },
  { key: 'luckydraw', vi: 'Nhạc bốc thăm trúng thưởng', en: 'Lucky draw', legacy: ['Nhạc Lucky Draw – bốc thăm trúng thưởng'] },
  { key: 'groupphoto', vi: 'Nhạc chụp ảnh tập thể', en: 'Group photo' },
  { key: 'closing', vi: 'Nhạc bế mạc', en: 'Closing' },
  { key: 'farewell', vi: 'Nhạc tiễn khách', en: 'Farewell' },
  { key: 'other', vi: 'Nhạc và hiệu ứng khác', en: 'Other music & effects' },
  { key: 'pending', vi: 'Chờ phân loại', en: 'To be classified' },
];
/** The 28 default categories of version 1.0, in creation order (row id = index + 1 in a 1.0 database). */
export const V1_CATEGORY_NAMES = [
  'Nhạc đón khách', 'Nhạc đón tiếp đại biểu, VIP', 'Nhạc mời đại biểu lên sân khấu', 'Nhạc giới thiệu đại biểu', 'Nhạc khai mạc',
  'Nhạc nền MC', 'Nhạc phát biểu', 'Nhạc tặng hoa', 'Nhạc trao quà', 'Nhạc trao giải và vinh danh', 'Nhạc ký kết hợp tác',
  'Nhạc cắt băng khánh thành', 'Nhạc động thổ, khởi công', 'Nhạc nghi thức kích hoạt', 'Nhạc đếm ngược', 'Nhạc Key Moment',
  'Nhạc cắt bánh sinh nhật', 'Nhạc nâng ly khai tiệc', 'Nhạc dùng tiệc', 'Nhạc Gala Dinner', 'Nhạc Team Building', 'Nhạc Festival',
  'Nhạc Lucky Draw – bốc thăm trúng thưởng', 'Nhạc công bố giải thưởng', 'Nhạc chụp ảnh tập thể', 'Nhạc bế mạc', 'Nhạc tiễn khách',
  'Nhạc dự phòng',
];
/** Categories created by version 1.0 that are no longer in the default list. Removed on upgrade only if unused and never renamed. */
export const RETIRED_CATEGORIES = ['Nhạc Gala Dinner', 'Nhạc Team Building', 'Nhạc Festival', 'Nhạc công bố giải thưởng', 'Nhạc dự phòng'];
export const DEFAULT_CATEGORIES: [string, string][] = CATEGORY_DEFS.map((c) => [c.vi, c.en]);

/** Display names for the two library groups (stored as style_group 'traditional' | 'modern'). */
export const GROUP_LABEL = {
  traditional: { vi: 'Cổ điển', en: 'Classic', long_vi: 'NHẠC CỔ ĐIỂN – CLASSIC EVENT MUSIC' },
  modern: { vi: 'Hiện đại', en: 'Modern', long_vi: 'NHẠC HIỆN ĐẠI – MODERN EVENT MUSIC' },
} as const;

export const TRADITIONAL_STYLES = ['Trang trọng', 'Nghi lễ', 'Hào hùng', 'Giao hưởng', 'Không lời'];
export const MODERN_STYLES = [
  'Corporate', 'Cinematic', 'Epic', 'Inspirational', 'Technology',
  'Futuristic', 'Electronic', 'Luxury', 'Upbeat', 'Festival',
];

export const CUE_TYPES = ['Nghi thức', 'Văn nghệ', 'Phát biểu', 'Trao giải', 'Nhạc nền', 'Video', 'Game', 'Khác'];

export const CUE_COLORS = ['', '#2563eb', '#16a34a', '#d97706', '#dc2626', '#9333ea', '#0891b2', '#db2777', '#65a30d'];

export const PAD_GROUPS = [
  'Vỗ tay', 'Reo hò', 'Drum Roll', 'Công bố giải', 'Trống chiến thắng', 'Bùng nổ',
  'Chuyển cảnh', 'Whoosh', 'Impact', 'Riser', 'Countdown', 'Game Show',
  'Lucky Draw', 'Hài hước', 'Thông báo', 'Kết thúc',
];

// Royalty-free effects synthesized by scripts/gen-sfx.mjs (our own work, CC0).
export const BUILTIN_SFX: Record<string, string> = {
  'Drum Roll': 'drumroll.wav',
  'Công bố giải': 'reveal_sting.wav',
  'Trống chiến thắng': 'victory_hits.wav',
  'Bùng nổ': 'boom.wav',
  'Chuyển cảnh': 'transition_sweep.wav',
  Whoosh: 'whoosh.wav',
  Impact: 'impact.wav',
  Riser: 'riser.wav',
  Countdown: 'countdown_beeps.wav',
  'Game Show': 'gameshow_ding.wav',
  'Lucky Draw': 'lucky_tick.wav',
  'Hài hước': 'funny_boing.wav',
  'Thông báo': 'chime.wav',
  'Kết thúc': 'ending_sting.wav',
};

export const PAD_COLORS = ['#334155', '#1d4ed8', '#15803d', '#b45309', '#b91c1c', '#7e22ce', '#0e7490', '#be185d'];

export const HOTKEY_ACTIONS = [
  'playPause', 'goSelected', 'stopA', 'nextCue', 'prevCue', 'fadeOut', 'fadeIn', 'panic',
  'restart', 'toggleLoop', 'mute', 'search', 'addFiles', 'save', 'deckBPlayPause', 'selectUp', 'selectDown',
] as const;
export type HotkeyAction = (typeof HOTKEY_ACTIONS)[number];

export const DEFAULT_HOTKEYS: HotkeyMap = {
  playPause: 'Space',
  goSelected: 'Enter',
  stopA: 'Mod+Period',
  nextCue: 'Mod+ArrowRight',
  prevCue: 'Mod+ArrowLeft',
  fadeOut: 'F8',
  fadeIn: 'F9',
  panic: 'Shift+Escape',
  restart: 'Mod+R',
  toggleLoop: 'Mod+L',
  mute: 'Mod+M',
  search: 'Mod+F',
  addFiles: 'Mod+O',
  save: 'Mod+S',
  deckBPlayPause: 'Mod+B',
  selectUp: 'ArrowUp',
  selectDown: 'ArrowDown',
};

export const DEFAULT_QUICK_SLOTS: QuickSlot[] = [
  { key: 'F1', label: 'Nhạc đón đại biểu', target: null },
  { key: 'F2', label: 'Nhạc trao hoa', target: null },
  { key: 'F3', label: 'Nhạc trao giải', target: null },
  { key: 'F4', label: 'Nhạc nền', target: null },
  { key: 'F5', label: 'Hiệu ứng vỗ tay', target: null },
  { key: 'F6', label: 'Hiệu ứng Drum Roll', target: null },
  { key: 'F7', label: 'Hiệu ứng công bố giải', target: null },
];

export const DEFAULT_SETTINGS: Settings = {
  language: 'vi',
  programDeviceId: '',
  programDeviceLabel: '',
  previewDeviceId: '',
  previewDeviceLabel: '',
  latencyHint: 'balanced',
  masterVolume: 0.9,
  deckBVolume: 0.7,
  soundboardVolume: 0.9,
  duckEnabled: true,
  duckLevel: 0.3,
  duckAttack: 0.4,
  duckRelease: 1.5,
  defaultFadeIn: 0,
  defaultFadeOut: 0,
  manualFadeSeconds: 3,
  crossfadeSeconds: 3,
  warnSeconds: 15,
  copyOnImport: true,
  autoConvertVideo: true,
  convertFormat: 'mp3',
  normalizeTarget: -16,
  storageDir: '',
  ffmpegPath: '',
  preventSleepInShowMode: true,
  hotkeys: DEFAULT_HOTKEYS,
  quickSlots: DEFAULT_QUICK_SLOTS,
  lastProjectId: null,
  deckAMode: 'manual',
  deckBMode: 'bgm',
  autoBackupOnStart: true,
};

export const AUDIO_EXT = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus', 'aiff', 'aif', 'wma'];
export const VIDEO_EXT = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'wmv', 'mpg', 'mpeg', 'flv'];
// Formats Chromium's media stack can play directly (others are converted with FFmpeg first).
export const NATIVE_PLAYABLE_EXT = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg', 'oga', 'opus'];

export function extOf(p: string): string {
  const m = /\.([^./\\]+)$/.exec(p);
  return m ? m[1].toLowerCase() : '';
}
export function isVideoPath(p: string) {
  return VIDEO_EXT.includes(extOf(p));
}
export function isMediaPath(p: string) {
  const e = extOf(p);
  return AUDIO_EXT.includes(e) || VIDEO_EXT.includes(e);
}
export function needsConversion(p: string) {
  return !NATIVE_PLAYABLE_EXT.includes(extOf(p));
}

export function formatTime(sec: number | null | undefined, withTenths = false): string {
  if (sec == null || !isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const t = Math.floor((sec * 10) % 10);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  const base = h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  return withTenths ? `${base}.${t}` : base;
}

export function parseTime(str: string): number | null {
  const s = String(str ?? '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  const parts = s.split(':').map((x) => x.trim());
  if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  let total = 0;
  for (const p of parts) total = total * 60 + parseFloat(p);
  return total;
}

export function pad2(n: number) {
  return String(n).padStart(2, '0');
}
