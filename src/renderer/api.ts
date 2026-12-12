import type { KeaApi, KeaBridge } from '../shared/api';

declare global {
  interface Window {
    kea: KeaBridge;
  }
}

/** Typed proxy: api.listCues(1) -> IPC -> main process implementation. */
export const api = new Proxy({} as KeaApi, {
  get: (_t, name: string) => async (...args: unknown[]) => {
    try {
      return await window.kea.invoke(name, args);
    } catch (e: any) {
      // Electron prefixes remote errors; keep only the human message
      const msg = String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      throw new Error(msg);
    }
  },
});

export const isMac = () => window.kea?.platform === 'darwin';
export const mediaUrl = (p: string) => 'kea://media/' + encodeURIComponent(p);
export const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;
