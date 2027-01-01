import { create } from 'zustand';
import type {
  AppInfo, Category, ConvertJob, Cue, Pad, Project, Settings, SoundboardPage, Track,
} from '../shared/types';
import { api, mediaUrl } from './api';
import type { AudioEngine, PlayItem } from './audio/engine';

export type View = 'home' | 'library' | 'ritual' | 'projects' | 'cues' | 'soundboard' | 'convert' | 'settings' | 'preshow' | 'history';

export interface Toast {
  id: number;
  kind: 'info' | 'ok' | 'warn' | 'error';
  text: string;
}

export interface ConfirmReq {
  title: string;
  body?: string;
  okText?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
export interface PromptReq {
  title: string;
  label?: string;
  value: string;
  resolve: (v: string | null) => void;
}

export type BgmSource = { kind: 'project' } | { kind: 'category'; id: number };

interface AppState {
  ready: boolean;
  info: AppInfo | null;
  settings: Settings | null;
  view: View;
  showMode: boolean;
  projects: Project[];
  projectId: number | null;
  cues: Cue[];
  selectedCueIds: number[];
  editCueId: number | null;
  categories: Category[];
  tracks: Track[];
  jobs: ConvertJob[];
  pages: SoundboardPage[];
  pageId: number | null;
  pads: Pad[];
  toasts: Toast[];
  confirm: ConfirmReq | null;
  prompt: PromptReq | null;
  bgmSource: BgmSource;
  searchFocusTick: number;
  engine: AudioEngine | null;
  armedCueId: number | null; // cue that "GO/Enter" will fire (stand-by)
}

export const useApp = create<AppState>(() => ({
  ready: false,
  info: null,
  settings: null,
  view: 'home',
  showMode: false,
  projects: [],
  projectId: null,
  cues: [],
  selectedCueIds: [],
  editCueId: null,
  categories: [],
  tracks: [],
  jobs: [],
  pages: [],
  pageId: null,
  pads: [],
  toasts: [],
  confirm: null,
  prompt: null,
  bgmSource: { kind: 'project' },
  searchFocusTick: 0,
  engine: null,
  armedCueId: null,
}));

const set = useApp.setState;
const get = useApp.getState;

let toastId = 1;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 4000) {
  const id = toastId++;
  set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? Math.max(ms, 7000) : ms);
}

export function confirmDialog(title: string, body?: string, okText?: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => set({ confirm: { title, body, okText, danger, resolve } }));
}
export function promptDialog(title: string, value = '', label?: string): Promise<string | null> {
  return new Promise((resolve) => set({ prompt: { title, value, label, resolve } }));
}

/** Runs an async action and shows its error as a toast instead of crashing the UI. */
export async function guard<T>(fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> {
  try {
    const r = await fn();
    if (okMsg) toast(okMsg, 'ok');
    return r;
  } catch (e: any) {
    toast(e?.message ?? String(e), 'error');
    return undefined;
  }
}

// ---------------------------------------------------------------------- loaders
export async function saveSettings(patch: Partial<Settings>) {
  const s = await api.saveSettings(patch);
  set({ settings: s });
  return s;
}

export async function refreshProjects() {
  set({ projects: await api.listProjects() });
}
export async function refreshCues() {
  const pid = get().projectId;
  if (!pid) return set({ cues: [] });
  const cues = await api.listCues(pid);
  set((s) => ({ cues, selectedCueIds: s.selectedCueIds.filter((id) => cues.some((c) => c.id === id)) }));
}
export async function refreshLibrary() {
  const [categories, tracks] = await Promise.all([api.listCategories(), api.listTracks()]);
  set({ categories, tracks });
}
export async function refreshPages() {
  const pages = await api.listPages(get().projectId);
  let pageId = get().pageId;
  if (!pageId || !pages.some((p) => p.id === pageId)) pageId = pages[0]?.id ?? null;
  set({ pages, pageId });
  await refreshPads();
}
export async function refreshPads() {
  const pageId = get().pageId;
  const pads = pageId ? await api.listPads(pageId) : [];
  set({ pads });
  const eng = get().engine;
  if (eng) for (const p of pads) if (p.file_path) eng.preloadPad(mediaUrl(p.file_path));
}

export async function openProject(id: number | null, goToCues = true) {
  set({ projectId: id, selectedCueIds: [], editCueId: null, armedCueId: null });
  await saveSettings({ lastProjectId: id });
  await refreshCues();
  await refreshPages();
  if (goToCues && id) set({ view: 'cues' });
  // stand-by on the first playable cue
  const first = get().cues.find((c) => c.status === 'ready' && c.file_path && !c.needs_conversion);
  set({ armedCueId: first?.id ?? null, selectedCueIds: first ? [first.id] : [] });
}

export function currentProject(): Project | null {
  const s = get();
  return s.projects.find((p) => p.id === s.projectId) ?? null;
}

// ---------------------------------------------------------------------- play items
export function cueToItem(c: Cue): PlayItem {
  return {
    key: 'cue:' + c.id, cueId: c.id, title: c.title || c.original_name, subtitle: c.performer, url: mediaUrl(c.file_path),
    path: c.file_path, volume: c.volume, startAt: c.start_at || 0, endAt: c.end_at, fadeIn: c.fade_in, fadeOut: c.fade_out,
    loop: !!c.loop, afterEnd: c.after_end, techNote: c.tech_note, directorNote: c.director_note, cuePoints: c.cue_points,
  };
}
export function trackToItem(t: Track): PlayItem {
  return {
    key: 'track:' + t.id, trackId: t.id, title: t.title, subtitle: t.artist, url: mediaUrl(t.file_path), path: t.file_path,
    volume: 1, startAt: 0, endAt: null, fadeIn: 0, fadeOut: 0, loop: false, afterEnd: 'stop', techNote: t.notes,
  };
}

export function isCuePlayable(c: Cue) {
  return !!c.file_path && !c.needs_conversion;
}

/** Next cue on Deck A after `cueId` that is ready to play (skips cancelled/postponed/played and empty ones). */
export function nextReadyCue(afterCueId: number | null, deck: 'A' | 'B' = 'A'): Cue | null {
  const cues = get().cues.filter((c) => c.deck === deck);
  const idx = afterCueId == null ? -1 : cues.findIndex((c) => c.id === afterCueId);
  for (let i = idx + 1; i < cues.length; i++) {
    const c = cues[i];
    if (c.status === 'ready' && isCuePlayable(c)) return c;
  }
  return null;
}
