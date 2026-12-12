import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Peaks } from '../../shared/types';

const cache = new Map<string, Promise<Peaks | null>>();
export function loadPeaks(path: string) {
  let p = cache.get(path);
  if (!p) {
    p = api.getPeaks(path).catch(() => null);
    cache.set(path, p);
    if (cache.size > 60) cache.delete(cache.keys().next().value!);
  }
  return p;
}

export function Waveform({ path, position, startAt = 0, endAt = null, cuePoints = [], onSeek, height = 72, disabled }: {
  path: string | null | undefined; position: number; startAt?: number; endAt?: number | null;
  cuePoints?: { time: number; label: string }[]; onSeek?: (t: number) => void; height?: number; disabled?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [peaks, setPeaks] = useState<Peaks | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setPeaks(null);
    if (!path) return;
    setLoading(true);
    loadPeaks(path).then((p) => {
      if (alive) {
        setPeaks(p);
        setLoading(false);
      }
    });
    return () => {
      alive = false;
    };
  }, [path]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== w * dpr || c.height !== h * dpr) {
      c.width = w * dpr;
      c.height = h * dpr;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#0b1220';
    g.fillRect(0, 0, w, h);
    if (!peaks || !peaks.data.length) return;
    const dur = peaks.duration || 1;
    const x = (t: number) => (t / dur) * w;
    const mid = h / 2;
    const n = peaks.data.length;
    // display gain: quiet files are scaled up so the shape is always readable
    let maxPeak = 0;
    for (const v of peaks.data) if (v > maxPeak) maxPeak = v;
    const gain = maxPeak > 0 ? Math.min(4, 0.95 / maxPeak) : 1;
    const inX = x(startAt || 0);
    const outX = endAt != null && endAt > 0 ? x(endAt) : w;
    const posX = x(position);
    for (let px = 0; px < w; px++) {
      const a = Math.floor((px / w) * n);
      const b = Math.max(a + 1, Math.floor(((px + 1) / w) * n));
      let m = 0;
      for (let i = a; i < b && i < n; i++) if (peaks.data[i] > m) m = peaks.data[i];
      const bh = Math.max(1, Math.min(1, m * gain) * (h - 6));
      const inside = px >= inX && px <= outX;
      g.fillStyle = !inside ? '#334155' : px < posX ? '#22c55e' : '#38bdf8';
      g.fillRect(px, mid - bh / 2, 1, bh);
    }
    // dim outside in/out
    g.fillStyle = 'rgba(0,0,0,0.45)';
    if (inX > 0) g.fillRect(0, 0, inX, h);
    if (outX < w) g.fillRect(outX, 0, w - outX, h);
    g.fillStyle = '#facc15';
    if (inX > 0) g.fillRect(inX - 1, 0, 2, h);
    if (outX < w) g.fillRect(outX - 1, 0, 2, h);
    // cue points
    g.font = '10px system-ui';
    for (const cp of cuePoints) {
      const cx = x(cp.time);
      g.fillStyle = '#f472b6';
      g.fillRect(cx, 0, 1.5, h);
      g.fillText(cp.label.slice(0, 14), cx + 3, 11);
    }
    // playhead
    g.fillStyle = '#ffffff';
    g.fillRect(posX - 1, 0, 2, h);
  }, [peaks, position, startAt, endAt, cuePoints, height]);

  return (
    <div className="waveform" style={{ height }}>
      <canvas
        ref={ref}
        style={{ width: '100%', height: '100%', cursor: onSeek && !disabled ? 'pointer' : 'default' }}
        onMouseDown={(e) => {
          if (!onSeek || disabled || !peaks) return;
          const r = (e.target as HTMLCanvasElement).getBoundingClientRect();
          onSeek(((e.clientX - r.left) / r.width) * peaks.duration);
        }}
      />
      {loading && <span className="wf-note">Đang tạo waveform…</span>}
      {!path && <span className="wf-note">—</span>}
    </div>
  );
}
