import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useApp } from '../store';
import type { EngineSnapshot } from '../audio/engine';

const EMPTY: EngineSnapshot = {
  A: { status: 'empty', item: null, position: 0, end: 0, remaining: 0, fading: null, loop: false },
  B: { status: 'empty', item: null, position: 0, end: 0, remaining: 0, fading: null, loop: false },
  pads: [], muted: false, master: 1, deckBVolume: 1, soundboardVolume: 1, ducking: false, deviceLost: '',
  preview: { playing: false, title: '', position: 0, duration: 0, key: '' }, deckAMode: 'manual', deckBMode: 'bgm',
};

export function useEngine(): EngineSnapshot {
  const e = useApp((s) => s.engine);
  return useSyncExternalStore(
    (cb) => (e ? (e.subscribe(cb) as unknown as () => void) : () => {}),
    () => (e ? e.getSnapshot() : EMPTY),
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.shiftKey) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="btn ghost sm" onClick={onClose} aria-label="close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Text input that commits on blur/Enter (avoids a DB write per keystroke). */
export function EditText({ value, onCommit, placeholder, className, disabled, multiline }: {
  value: string; onCommit: (v: string) => void; placeholder?: string; className?: string; disabled?: boolean; multiline?: boolean;
}) {
  const [v, setV] = useState(value);
  const ref = useRef(value);
  useEffect(() => {
    setV(value);
    ref.current = value;
  }, [value]);
  const commit = () => {
    if (v !== ref.current) {
      ref.current = v;
      onCommit(v);
    }
  };
  if (multiline) {
    return <textarea className={className} value={v} placeholder={placeholder} disabled={disabled} onChange={(e) => setV(e.target.value)} onBlur={commit} rows={3} />;
  }
  return (
    <input className={className} value={v} placeholder={placeholder} disabled={disabled} onChange={(e) => setV(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setV(ref.current);
          setTimeout(() => (e.target as HTMLInputElement).blur());
        }
      }} />
  );
}

export function Slider({ value, onChange, min = 0, max = 1, step = 0.01, label, format, vertical }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label?: string; format?: (v: number) => string; vertical?: boolean;
}) {
  return (
    <div className={'slider' + (vertical ? ' vertical' : '')}>
      {label && <span className="slider-label">{label}</span>}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <span className="slider-val">{format ? format(value) : Math.round(value * 100) + '%'}</span>
    </div>
  );
}

export const pct = (v: number) => Math.round(v * 100) + '%';
export const db = (v: number) => (v <= 0.0001 ? '-∞ dB' : (20 * Math.log10(v)).toFixed(1) + ' dB');

export function fmtBytes(n: number) {
  if (n < 1024) return n + ' B';
  if (n < 1024 ** 2) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 ** 3) return (n / 1024 ** 2).toFixed(1) + ' MB';
  return (n / 1024 ** 3).toFixed(2) + ' GB';
}
