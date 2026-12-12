import fs from 'node:fs';
import path from 'node:path';
import {
  app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, powerSaveBlocker, shell, type MenuItemConstructorOptions,
} from 'electron';
import { Db } from './db';
import { Store } from './store';
import { JobQueue } from './jobs';
import { createApi } from './api-impl';
import { configureFfmpeg } from './ffmpeg';
import { handleMediaProtocol, registerSchemes } from './protocol';
import { createBackup } from './backup';
import type { KeaApi } from '../shared/api';
import type { RecoveryState } from '../shared/types';
import { AUDIO_EXT, VIDEO_EXT } from '../shared/defaults';

const APP_NAME = 'Kimchi Event Audio Pro';
// fully offline: no Chromium component updates, pings or background network traffic
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('disable-domain-reliability');
app.setName(APP_NAME);
if (process.env.KEA_DATA_DIR) app.setPath('userData', process.env.KEA_DATA_DIR);

// ------------------------------------------------------------------ logging
const logDir = path.join(app.getPath('userData'), 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, 'app.log');
function log(...args: unknown[]) {
  const line = `[${new Date().toISOString()}] ${args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`;
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024) fs.renameSync(logFile, logFile + '.1');
    fs.appendFileSync(logFile, line);
  } catch {
    /* ignore */
  }
  if (!app.isPackaged) process.stdout.write(line);
}
process.on('uncaughtException', (e) => log('uncaughtException', e));
process.on('unhandledRejection', (e) => log('unhandledRejection', e as any));

// Two instances writing one database would corrupt data: allow exactly one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerSchemes();
  void main();
}

let win: BrowserWindow | null = null;
let allowClose = false;
let blockerId: number | null = null;

async function main() {
  await app.whenReady();
  const dataDir = app.getPath('userData');
  const resourcesDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..', 'resources');
  const wasm = path.join(__dirname, 'sql-wasm.wasm');
  const db = await Db.open(path.join(dataDir, 'kimchi.sqlite'), wasm);
  const pre = new Store(db, {
    dataDir, mediaDir: path.join(dataDir, 'Media'), tmpDir: path.join(dataDir, 'tmp'), cacheDir: path.join(dataDir, 'cache'),
    backupDir: path.join(dataDir, 'Backups'), sfxDir: path.join(resourcesDir, 'sfx'),
  });
  const settings = pre.getSettings();
  const store = settings.storageDir && fs.existsSync(settings.storageDir)
    ? new Store(db, { ...pre.dirs, mediaDir: settings.storageDir })
    : pre;
  // clean old previews
  fs.rmSync(store.dirs.tmpDir, { recursive: true, force: true });
  fs.mkdirSync(store.dirs.tmpDir, { recursive: true });

  configureFfmpeg({ override: settings.ffmpegPath, resourcesDir });

  // built-in music library + bundled sound effects (also re-links paths if the app was moved or reinstalled)
  try {
    const r = store.syncResources(resourcesDir);
    log('library sync', r);
  } catch (e) {
    log('library sync failed', e);
  }
  void store.ensureHashes().catch((e) => log('hashing failed', e));

  // crash detection: flag is set while running and cleared on a clean exit
  const restoredMarker = path.join(dataDir, '.restored');
  const lastSessionCrashed = store.getMeta('running') === '1' && !fs.existsSync(restoredMarker);
  fs.rmSync(restoredMarker, { force: true });
  let recovery: RecoveryState | null = null;
  try {
    recovery = JSON.parse(store.getMeta('recovery') ?? 'null');
  } catch {
    recovery = null;
  }
  store.setMeta('running', '1');
  db.flushSync();
  log('start', { version: app.getVersion(), lastSessionCrashed, dataDir });

  if (settings.autoBackupOnStart) {
    try {
      createBackup(db, store.dirs.backupDir, 'auto');
    } catch (e) {
      log('auto backup failed', e);
    }
  }

  handleMediaProtocol();

  const send = (ev: string, payload?: unknown) => win?.webContents.send('kea:event', ev, payload);
  const jobs = new JobQueue(store, (j) => send('jobs:update', j), (what) => send(what === 'cues' ? 'cues:changed' : 'library:changed'));

  const filters = {
    media: [{ name: 'Âm thanh / Video', extensions: [...AUDIO_EXT, ...VIDEO_EXT] }],
    sheet: [{ name: 'Excel / CSV', extensions: ['xlsx', 'csv'] }],
    package: [{ name: 'Gói dự án Kimchi', extensions: ['keapack'] }],
    libpack: [{ name: 'Gói thư viện nhạc Kimchi', extensions: ['kealib'] }],
    backup: [{ name: 'Sao lưu', extensions: ['sqlite'] }],
    any: [],
  };

  const api = createApi({
    store, jobs,
    appInfo: () => ({
      version: app.getVersion(), platform: process.platform, arch: process.arch, dataDir, mediaDir: store.dirs.mediaDir,
      lastSessionCrashed, recovery,
    }),
    dialogs: {
      async pickFiles(o) {
        const r = await dialog.showOpenDialog(win!, {
          properties: o.multi ? ['openFile', 'multiSelections'] : ['openFile'],
          filters: filters[o.kind],
          defaultPath: o.kind === 'backup' ? store.dirs.backupDir : undefined,
        });
        return r.canceled ? [] : r.filePaths;
      },
      async pickFolder() {
        const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] });
        return r.canceled ? null : r.filePaths[0];
      },
      async pickSaveFile(defaultName, f) {
        const r = await dialog.showSaveDialog(win!, { defaultPath: defaultName, filters: f });
        return r.canceled || !r.filePath ? null : r.filePath;
      },
    },
    showInFolder: (p) => shell.showItemInFolder(p),
    setPreventSleep(on) {
      if (on && blockerId == null) blockerId = powerSaveBlocker.start('prevent-display-sleep');
      if (!on && blockerId != null) {
        powerSaveBlocker.stop(blockerId);
        blockerId = null;
      }
      return blockerId != null && powerSaveBlocker.isStarted(blockerId);
    },
    confirmQuit() {
      allowClose = true;
      app.quit();
    },
    relaunch() {
      allowClose = true;
      fs.writeFileSync(path.join(dataDir, '.restored'), '1'); // the restored DB is not a crash
      app.relaunch();
      app.exit(0);
    },
    emitChanged: (what) => send(what === 'cues' ? 'cues:changed' : 'library:changed'),
  });

  ipcMain.handle('kea:invoke', async (_e, method: string, args: unknown[]) => {
    const fn = (api as any)[method] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (typeof fn !== 'function') throw new Error('Unknown method ' + method);
    try {
      return await fn(...args);
    } catch (e: any) {
      log('api error', method, e);
      throw e;
    }
  });

  powerMonitor.on('suspend', () => send('power:suspend'));
  powerMonitor.on('resume', () => send('power:resume'));

  buildMenu();
  createWindow();

  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.on('activate', () => {
    if (!win) createWindow();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (e) => {
    // Cmd+Q / system quit: let the renderer confirm first if audio is playing
    if (!allowClose && win) {
      e.preventDefault();
      win.webContents.send('kea:event', 'app:before-close');
    }
  });
  app.on('will-quit', () => {
    try {
      if (!db.isOpen()) return;
      store.setMeta('running', null);
      db.close();
    } catch (e) {
      log('close error', e);
    }
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, backgroundColor: '#0b0f17', title: APP_NAME, show: false,
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, // timers must keep running when minimized (fades, out-points)
      autoplayPolicy: 'no-user-gesture-required',
      spellcheck: false,
    },
  });
  allowClose = false;
  win.once('ready-to-show', () => win?.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('render-process-gone', (_e, details) => {
    log('renderer gone', details);
    // reload the UI; the renderer restores state but never auto-plays
    setTimeout(() => win?.webContents.reload(), 800);
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') win?.webContents.toggleDevTools();
  });
  win.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    win?.webContents.send('kea:event', 'app:before-close');
  });
  win.on('closed', () => {
    win = null;
  });
}

function buildMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null); // no hidden reload/zoom accelerators during a show
    return;
  }
  const tpl: MenuItemConstructorOptions[] = [
    { label: APP_NAME, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Sửa', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'Cửa sổ', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'togglefullscreen' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

export type { KeaApi };
