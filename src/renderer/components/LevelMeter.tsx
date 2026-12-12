import { useEffect, useRef } from 'react';
import { useApp } from '../store';

const toDb = (v: number) => (v <= 0.00001 ? -90 : 20 * Math.log10(v));

/** Program bus L/R meter: RMS bar + peak hold, scale -60..0 dBFS, red above -3 dB. */
export function LevelMeter({ height = 140 }: { height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const engine = useApp((s) => s.engine);
  useEffect(() => {
    if (!engine) return;
    let raf = 0;
    const hold = [-90, -90];
    const holdT = [0, 0];
    const draw = () => {
      const c = ref.current;
      if (c) {
        const dpr = window.devicePixelRatio || 1;
        const w = c.clientWidth;
        const h = c.clientHeight;
        if (c.width !== w * dpr) {
          c.width = w * dpr;
          c.height = h * dpr;
        }
        const g = c.getContext('2d')!;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = '#060a12';
        g.fillRect(0, 0, w, h);
        const lv = engine.readLevels();
        const vals = [[lv.l, lv.lPeak], [lv.r, lv.rPeak]];
        const bw = (w - 26) / 2 - 4;
        const y = (d: number) => h - ((Math.max(-60, Math.min(0, d)) + 60) / 60) * h;
        vals.forEach(([rms, peak], i) => {
          const x0 = 22 + i * (bw + 6);
          const top = y(toDb(rms * 1.414));
          const grad = g.createLinearGradient(0, h, 0, 0);
          grad.addColorStop(0, '#16a34a');
          grad.addColorStop(0.75, '#22c55e');
          grad.addColorStop(0.86, '#eab308');
          grad.addColorStop(0.95, '#ef4444');
          g.fillStyle = grad;
          g.fillRect(x0, top, bw, h - top);
          const pd = toDb(peak);
          const now = performance.now();
          if (pd > hold[i] || now - holdT[i] > 1500) {
            hold[i] = pd;
            holdT[i] = now;
          }
          g.fillStyle = hold[i] > -1 ? '#ef4444' : '#e5e7eb';
          g.fillRect(x0, y(hold[i]) - 1, bw, 2);
        });
        g.fillStyle = '#64748b';
        g.font = '9px system-ui';
        for (const d of [0, -6, -12, -24, -40, -60]) g.fillText(String(d), 0, Math.max(9, y(d) + 3));
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine]);
  return (
    <div className="meter" style={{ height }}>
      <canvas ref={ref} style={{ width: '100%', height: '100%' }} />
      <div className="meter-labels"><span>L</span><span>R</span></div>
    </div>
  );
}
