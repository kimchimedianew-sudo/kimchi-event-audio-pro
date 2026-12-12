import fs from 'node:fs';
import { Readable } from 'node:stream';
import { protocol } from 'electron';
import { extOf, isMediaPath } from '../shared/defaults';

const MIME: Record<string, string> = {
  mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg',
  oga: 'audio/ogg', opus: 'audio/ogg', aiff: 'audio/aiff', aif: 'audio/aiff', mp4: 'video/mp4', webm: 'video/webm',
};

export function registerSchemes() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'kea', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  ]);
}

/** kea://media/<encoded absolute path> — streams local audio with HTTP Range support (needed for seeking). */
export function handleMediaProtocol() {
  protocol.handle('kea', async (req) => {
    const u = new URL(req.url);
    if (u.hostname !== 'media') return new Response('Not found', { status: 404 });
    const file = decodeURIComponent(u.pathname.slice(1));
    if (!isMediaPath(file)) return new Response('Forbidden', { status: 403 });
    let size: number;
    try {
      const st = await fs.promises.stat(file);
      if (!st.isFile()) throw new Error('not a file');
      size = st.size;
    } catch {
      return new Response('Not found', { status: 404 });
    }
    const headers: Record<string, string> = {
      'Content-Type': MIME[extOf(file)] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    };
    const range = req.headers.get('range');
    const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
    if (m && (m[1] || m[2])) {
      let start = m[1] ? parseInt(m[1], 10) : size - parseInt(m[2], 10);
      let end = m[1] && m[2] ? parseInt(m[2], 10) : size - 1;
      start = Math.max(0, start);
      end = Math.min(size - 1, end);
      if (start > end || start >= size) {
        return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
      }
      const stream = fs.createReadStream(file, { start, end });
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
      });
    }
    const stream = fs.createReadStream(file);
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 200, headers: { ...headers, 'Content-Length': String(size) },
    });
  });
}
