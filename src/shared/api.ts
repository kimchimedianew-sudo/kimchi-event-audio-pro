import type {
  AppInfo, BackupInfo, Category, CheckItem, ConvertJob, Cue, FileVersion, HistoryEntry, ImportResult,
  LibraryImportResult, LibraryPackInfo, LoudnessReport, MediaInfo, MusicTemplate, Pad, Peaks, ProcessOptions, Project,
  RecoveryState, Settings, SoundboardPage, StyleGroup, TemplateItem, Track,
} from './types';

export interface FileFilter { name: string; extensions: string[] }

/** Every method here is implemented in src/main/api-impl.ts and called from the renderer over IPC. */
export interface KeaApi {
  // app
  getAppInfo(): Promise<AppInfo>;
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  setRecovery(state: RecoveryState | null): Promise<void>;
  setPreventSleep(on: boolean): Promise<boolean>;
  showInFolder(path: string): Promise<void>;
  confirmQuit(): Promise<void>;
  diskFree(dir?: string): Promise<{ free: number; total: number }>;

  // dialogs
  pickFiles(opts: { kind: 'media' | 'sheet' | 'package' | 'backup' | 'libpack' | 'any'; multi?: boolean }): Promise<string[]>;
  pickFolder(): Promise<string | null>;
  pickSaveFile(defaultName: string, filters: FileFilter[]): Promise<string | null>;

  // library
  listCategories(): Promise<Category[]>;
  createCategory(name_vi: string, name_en?: string): Promise<Category>;
  updateCategory(id: number, patch: Partial<Pick<Category, 'name_vi' | 'name_en'>>): Promise<void>;
  deleteCategory(id: number): Promise<void>;
  reorderCategories(ids: number[]): Promise<void>;
  listTracks(): Promise<Track[]>;
  importTracks(paths: string[], categoryIds: number[], styleGroup: StyleGroup | ''): Promise<ImportResult<Track>>;
  updateTrack(id: number, patch: Partial<Track>): Promise<Track>;
  deleteTracks(ids: number[], deleteFiles: boolean): Promise<void>;
  reorderTracks(ids: number[]): Promise<void>;
  /** Imports every audio/video file in a folder (and its sub-folders). Duplicates (same audio hash) are skipped. */
  importTrackFolder(dir: string, categoryIds: number[], styleGroup: StyleGroup | ''): Promise<LibraryImportResult>;
  exportLibraryPack(dest: string, opts: { trackIds?: number[]; includeBuiltinFiles?: boolean; includeTemplates?: boolean }): Promise<LibraryPackInfo>;
  importLibraryPack(file: string): Promise<LibraryImportResult & { templates: number }>;

  // music templates (bộ nhạc mẫu)
  listTemplates(): Promise<MusicTemplate[]>;
  createTemplate(name: string, items: Partial<TemplateItem>[]): Promise<MusicTemplate>;
  renameTemplate(id: number, name: string): Promise<void>;
  setTemplateItems(id: number, items: Partial<TemplateItem>[]): Promise<void>;
  deleteTemplate(id: number): Promise<void>;
  templateFromProject(projectId: number, name: string): Promise<MusicTemplate>;
  applyTemplate(projectId: number, templateId: number, afterCueId: number | null): Promise<Cue[]>;

  // projects
  listProjects(): Promise<Project[]>;
  getProject(id: number): Promise<Project | null>;
  createProject(data: Partial<Project>): Promise<Project>;
  updateProject(id: number, patch: Partial<Project>): Promise<Project>;
  deleteProject(id: number): Promise<void>;
  duplicateProject(id: number, newName: string): Promise<Project>;
  exportPackage(projectId: number, dest: string): Promise<{ files: number; bytes: number }>;
  importPackage(file: string): Promise<Project>;

  // cues
  listCues(projectId: number): Promise<Cue[]>;
  addCuesFromFiles(projectId: number, paths: string[], afterCueId: number | null): Promise<ImportResult<Cue>>;
  addCuesFromTracks(projectId: number, trackIds: number[], afterCueId: number | null): Promise<Cue[]>;
  addEmptyCue(projectId: number, afterCueId: number | null): Promise<Cue>;
  updateCue(id: number, patch: Partial<Cue>): Promise<Cue>;
  deleteCues(ids: number[]): Promise<void>;
  duplicateCue(id: number): Promise<Cue>;
  reorderCues(projectId: number, orderedIds: number[]): Promise<void>;
  replaceCueFile(id: number, path: string): Promise<Cue>;
  renameCueFile(id: number, newBaseName: string): Promise<Cue>;
  importCueSheet(projectId: number, file: string): Promise<ImportResult<Cue>>;
  exportCueSheet(projectId: number, file: string): Promise<void>;

  // soundboard
  listPages(projectId: number | null): Promise<SoundboardPage[]>;
  createPage(name: string, projectId: number | null): Promise<SoundboardPage>;
  updatePage(id: number, patch: Partial<SoundboardPage>): Promise<void>;
  deletePage(id: number): Promise<void>;
  listPads(pageId: number): Promise<Pad[]>;
  getPad(id: number): Promise<Pad | null>;
  updatePad(id: number, patch: Partial<Pad>): Promise<Pad>;
  assignPadFile(id: number, path: string): Promise<Pad>;

  // history
  addHistory(e: Omit<HistoryEntry, 'id' | 'played_at'>): Promise<void>;
  listHistory(limit: number, projectId?: number | null): Promise<HistoryEntry[]>;
  clearHistory(): Promise<void>;
  exportHistory(file: string, projectId?: number | null): Promise<void>;

  // media
  probe(path: string): Promise<MediaInfo>;
  getPeaks(path: string): Promise<Peaks | null>;
  analyze(path: string): Promise<LoudnessReport>;
  processPreview(path: string, opts: ProcessOptions): Promise<string>;
  processApply(ownerType: 'cue' | 'track', ownerId: number, tmpPath: string, note: string): Promise<string>;
  undoVersion(ownerType: 'cue' | 'track', ownerId: number): Promise<string | null>;
  listVersions(ownerType: 'cue' | 'track', ownerId: number): Promise<FileVersion[]>;
  fileExists(path: string): Promise<boolean>;

  // conversion
  enqueueConvert(jobs: Pick<ConvertJob, 'input' | 'format' | 'addToProjectId' | 'replaceCueId' | 'addToLibrary' | 'categoryIds'>[]): Promise<ConvertJob[]>;
  listJobs(): Promise<ConvertJob[]>;
  cancelJob(id: string): Promise<void>;
  clearFinishedJobs(): Promise<void>;

  // backup
  listBackups(): Promise<BackupInfo[]>;
  createBackup(label?: string): Promise<BackupInfo>;
  restoreBackup(file: string): Promise<void>;

  // pre-show
  preshowFiles(projectId: number): Promise<CheckItem[]>;
}

export type KeaEvent = 'jobs:update' | 'app:before-close' | 'library:changed' | 'cues:changed' | 'power:resume' | 'power:suspend';

export interface KeaBridge {
  invoke(method: string, args: unknown[]): Promise<unknown>;
  on(event: KeaEvent, cb: (payload: unknown) => void): () => void;
  pathForFile(file: File): string;
  platform: string;
}
