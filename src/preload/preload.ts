import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { KeaBridge, KeaEvent } from '../shared/api';

const bridge: KeaBridge = {
  invoke: (method, args) => ipcRenderer.invoke('kea:invoke', method, args),
  on(event: KeaEvent, cb) {
    const h = (_e: unknown, ev: string, payload: unknown) => {
      if (ev === event) cb(payload);
    };
    ipcRenderer.on('kea:event', h);
    return () => ipcRenderer.removeListener('kea:event', h);
  },
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  platform: process.platform,
};

contextBridge.exposeInMainWorld('kea', bridge);
