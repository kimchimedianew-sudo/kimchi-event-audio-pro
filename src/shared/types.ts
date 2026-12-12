// Shared domain types used by main, preload and renderer.

export type Lang = 'vi' | 'en';
export type StyleGroup = 'traditional' | 'modern';
export type CueStatus = 'ready' | 'played' | 'cancelled' | 'postponed';
export type AfterEnd = 'stop' | 'next' | 'loop';
export type DeckId = 'A' | 'B';
export type PadMode = 'once' | 'loop';
export type PadOverlap = 'overlay' | 'replace';

export interface Category {
  id: number;
  name_vi: string;
  name_en: string;
  sort: number;
  builtin: number; // 1 = created by the app on first run (still renamable/deletable)
  key: string | null; // stable id of a default category (null for user-created ones)
}

export interface Track {
  id: number;
  title: string;
  artist: string;
  file_path: string;
  original_path: string;
  original_name: string;
  duration: number; // seconds
  style_group: StyleGroup | '';
  sub_style: string;
  country: string;
  mood: string;
  bpm: number | null;
  license_note: string;
  notes: string;
  created_at: string;
  category_ids: number[];
  file_missing?: boolean;
  /** Stable identifier used to link projects and templates to this track (never changes on rename/move). */
  uid: string;
  /** 'builtin' = shipped inside the installer (read-only file), 'user' = imported after installation. */
  source: 'builtin' | 'user';
  favorite: number; // 0/1
  sort: number;
  hash: string; // SHA-256 of the audio file ('' until computed)
}

export interface TemplateItem {
  id: number;
  template_id: number;
  sort: number;
  track_uid: string | null; // null = placeholder row (e.g. a live performance without a file yet)
  title: string;
  cue_type: string;
  tech_note: string;
}

export interface MusicTemplate {
  id: number;
  name: string;
  key: string | null; // built-in template key
  sort: number;
  items: TemplateItem[];
}

export interface LibraryPackInfo {
  tracks: number;
  bytes: number;
}

export interface LibraryImportResult {
  added: number;
  duplicates: { file: string; existing: string }[];
  errors: { file: string; error: string }[];
  converting: number;
}

export interface Project {
  id: number;
  name: string;
  client: string;
  event_date: string;
  venue: string;
  tech_lead: string;
  notes: string;
  created_at: string;
  updated_at: string;
  cue_count?: number;
}

export interface CuePoint {
  time: number;
  label: string;
}

export interface Cue {
  id: number;
  project_id: number;
  sort: number;
  title: string; // display name (does not change the file)
  performer: string;
  cue_type: string;
  file_path: string; // '' when no file assigned yet
  source_path: string; // original file (e.g. video) before conversion
  original_name: string;
  duration: number;
  volume: number; // 0..1.5 (linear gain multiplier; 1 = unity)
  start_at: number; // in-point seconds
  end_at: number | null; // out-point seconds, null = end of file
  fade_in: number;
  fade_out: number;
  loop: number; // 0/1
  after_end: AfterEnd;
  status: CueStatus;
  tech_note: string;
  director_note: string;
  color: string; // '' or hex
  deck: DeckId;
  cue_points: CuePoint[];
  needs_conversion: number; // 1 if file is video/unsupported and not yet converted
  track_uid: string | null; // library track this cue was added from (settings stay per-cue)
}

export interface SoundboardPage {
  id: number;
  name: string;
  project_id: number | null;
  sort: number;
}

export interface Pad {
  id: number;
  page_id: number;
  idx: number;
  label: string;
  color: string;
  file_path: string;
  hotkey: string;
  volume: number;
  mode: PadMode;
  overlap: PadOverlap;
  duck: number;
}

export interface HistoryEntry {
  id: number;
  played_at: string;
  project_id: number | null;
  project_name: string;
  deck: string;
  title: string;
  file_path: string;
  action: string;
}

export interface FileVersion {
  id: number;
  owner_type: 'cue' | 'track';
  owner_id: number;
  path: string;
  note: string;
  created_at: string;
}

export interface HotkeyMap {
  [action: string]: string; // action -> key combo, e.g. "Space", "F1", "Mod+F"
}

export interface QuickSlot {
  key: string; // F1..F7 etc.
  label: string;
  target: { kind: 'cue'; id: number } | { kind: 'track'; id: number; deck: DeckId } | { kind: 'pad'; id: number } | null;
}

export interface Settings {
  language: Lang;
  programDeviceId: string; // '' = system default
  programDeviceLabel: string;
  previewDeviceId: string;
  previewDeviceLabel: string;
  latencyHint: 'interactive' | 'balanced' | 'playback';
  masterVolume: number;
  deckBVolume: number;
  soundboardVolume: number;
  duckEnabled: boolean;
  duckLevel: number; // linear gain applied to Deck B when ducking (0..1)
  duckAttack: number;
  duckRelease: number;
  defaultFadeIn: number;
  defaultFadeOut: number;
  manualFadeSeconds: number; // F8/F9 fade duration
  crossfadeSeconds: number;
  warnSeconds: number; // "song ending" warning threshold
  copyOnImport: boolean;
  autoConvertVideo: boolean;
  convertFormat: 'mp3' | 'wav16' | 'wav24';
  normalizeTarget: number; // LUFS
  storageDir: string; // '' = default inside userData
  ffmpegPath: string; // '' = bundled/auto
  preventSleepInShowMode: boolean;
  hotkeys: HotkeyMap;
  quickSlots: QuickSlot[];
  lastProjectId: number | null;
  deckAMode: 'manual' | 'autoNext' | 'loop';
  deckBMode: 'bgm' | 'manual' | 'loop';
  autoBackupOnStart: boolean;
}

export interface MediaInfo {
  ok: boolean;
  error?: string;
  duration: number;
  hasAudio: boolean;
  hasVideo: boolean;
  codec: string;
  sampleRate: number;
  channels: number;
  title: string;
  artist: string;
  formatName: string;
  playableNatively: boolean;
}

export interface Peaks {
  duration: number;
  peaksPerSecond: number;
  data: number[]; // 0..1 max abs amplitude per bucket
}

export interface LoudnessReport {
  integratedLufs: number | null;
  truePeakDb: number | null;
  lra: number | null;
  peakDb: number | null;
  clippedSamples: number;
  clipping: boolean;
}

export interface ProcessOptions {
  trimStart: number;
  trimEnd: number; // seconds to cut from end
  removeLeadingSilence: boolean;
  removeTrailingSilence: boolean;
  silenceThresholdDb: number;
  fadeIn: number;
  fadeOut: number;
  normalize: boolean;
  targetLufs: number;
}

export interface ConvertJob {
  id: string;
  input: string;
  output: string;
  format: 'mp3' | 'wav16' | 'wav24';
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  progress: number; // 0..1
  error?: string;
  addToProjectId?: number | null;
  replaceCueId?: number | null;
  addToLibrary?: boolean;
  categoryIds?: number[];
}

export type CheckLevel = 'ok' | 'warn' | 'error';
export interface CheckItem {
  level: CheckLevel;
  key: string;
  title: string;
  detail: string;
}

export interface ImportResult<T> {
  items: T[];
  errors: { file: string; error: string }[];
  /** Files skipped because the same audio is already in the library (library imports only). */
  duplicates?: { file: string; existing: string }[];
}

export interface AppInfo {
  version: string;
  platform: string;
  arch: string;
  dataDir: string;
  mediaDir: string;
  ffmpeg: { path: string; version: string; ok: boolean; license: string };
  lastSessionCrashed: boolean;
  recovery: RecoveryState | null;
}

export interface RecoveryState {
  projectId: number | null;
  cueId: number | null;
  position: number;
  wasPlaying: boolean;
  savedAt: string;
}

export interface BackupInfo {
  file: string;
  name: string;
  size: number;
  created_at: string;
}
