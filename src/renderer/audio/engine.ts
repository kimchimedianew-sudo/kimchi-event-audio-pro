/**
 * KIMCHI EVENT AUDIO PRO – audio engine (Web Audio API).
 *
 * Program context (to stage speakers):
 *   Deck A players ─┐
 *   Deck B players ─┼─(duck)─► master ─► deviceGuard ─► mute ─► destination (Program Output device)
 *   Soundboard voices┘                   └─► L/R analysers (level meter)
 * Preview context (headphones) is a completely separate AudioContext bound to the Preview Output device,
 * so preview audio physically cannot reach the program bus.
 *
 * Safety rules enforced here: nothing ever starts without an explicit call from a user action;
 * if the selected program device disappears the output is muted instead of falling back to another speaker.
 */

export type DeckName = 'A' | 'B';
export type DeckStatus = 'empty' | 'loading' | 'ready' | 'playing' | 'paused' | 'error';

export interface PlayItem {
  key: string; // unique id, e.g. "cue:12" or "track:5"
  cueId?: number;
  trackId?: number;
  title: string;
  subtitle?: string;
  url: string;
  path: string;
  volume: number; // linear
  startAt: number;
  endAt: number | null;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  afterEnd: 'stop' | 'next' | 'loop';
  techNote?: string;
  directorNote?: string;
  cuePoints?: { time: number; label: string }[];
}

export interface DeckState {
  status: DeckStatus;
  item: PlayItem | null;
  position: number;
  end: number; // effective end (out point or file duration)
  remaining: number;
  fading: 'in' | 'out' | null;
  loop: boolean;
  error?: string;
}

export interface EngineSnapshot {
  A: DeckState;
  B: DeckState;
  pads: number[]; // pad ids currently sounding
  muted: boolean;
  master: number;
  deckBVolume: number;
  soundboardVolume: number;
  ducking: boolean;
  deviceLost: '' | 'program' | 'preview';
  preview: { playing: boolean; title: string; position: number; duration: number; key: string };
  deckAMode: 'manual' | 'autoNext' | 'loop';
  deckBMode: 'bgm' | 'manual' | 'loop';
}

export interface EngineHooks {
  /** Returns the next item for a deck (used for Auto Next / background playlists). */
  next(deck: DeckName, current: PlayItem | null): PlayItem | null;
  /** Called when an item actually starts sounding (for the play history). */
  onStarted(deck: DeckName | 'SB', item: { title: string; path: string; cueId?: number }): void;
  /** Called when a deck finished an item and stopped (manual mode). */
  onEnded(deck: DeckName, item: PlayItem): void;
  onError(msg: string): void;
}

const RAMP_SHORT = 0.03;

class Player {
  el: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  vol: GainNode; // per-item volume
  fade: GainNode; // fades
  item: PlayItem | null = null;
  fadingOut = false;
  autoFadeStarted = false;
  stopTimer: number | null = null;
  fadeState: 'in' | 'out' | null = null;
  fadeUntil = 0;

  constructor(private ctx: AudioContext, out: AudioNode) {
    this.el = new Audio();
    this.el.crossOrigin = 'anonymous';
    this.el.preload = 'auto';
    this.source = ctx.createMediaElementSource(this.el);
    this.vol = ctx.createGain();
    this.fade = ctx.createGain();
    this.source.connect(this.vol).connect(this.fade).connect(out);
  }

  get playing() {
    return !this.el.paused && !this.el.ended;
  }

  get end(): number {
    const d = isFinite(this.el.duration) ? this.el.duration : 0;
    const e = this.item?.endAt;
    return e != null && e > 0 && (d === 0 || e < d) ? e : d;
  }

  async load(item: PlayItem): Promise<void> {
    this.clearStopTimer();
    this.item = item;
    this.fadingOut = false;
    this.autoFadeStarted = false;
    this.fadeState = null;
    this.vol.gain.value = item.volume;
    this.fade.gain.cancelScheduledValues(this.ctx.currentTime);
    this.fade.gain.value = 1;
    this.el.pause();
    this.el.loop = false;
    this.el.src = item.url;
    await new Promise<void>((resolve, reject) => {
      const ok = () => {
        cleanup();
        resolve();
      };
      const bad = () => {
        cleanup();
        reject(new Error(this.el.error?.message || 'Không phát được file'));
      };
      const cleanup = () => {
        this.el.removeEventListener('loadedmetadata', ok);
        this.el.removeEventListener('error', bad);
      };
      this.el.addEventListener('loadedmetadata', ok);
      this.el.addEventListener('error', bad);
      this.el.load();
    });
    this.el.currentTime = Math.max(0, item.startAt || 0);
  }

  async play(fadeIn: number) {
    this.clearStopTimer();
    const now = this.ctx.currentTime;
    const g = this.fade.gain;
    g.cancelScheduledValues(now);
    if (fadeIn > 0) {
      g.setValueAtTime(0.0001, now);
      g.linearRampToValueAtTime(1, now + fadeIn);
      this.fadeState = 'in';
      this.fadeUntil = performance.now() + fadeIn * 1000;
    } else {
      g.setValueAtTime(0, now);
      g.linearRampToValueAtTime(1, now + 0.01);
      this.fadeState = null;
    }
    this.fadingOut = false;
    await this.el.play();
  }

  /** Smoothly ramps to `target` and optionally pauses/stops at the end. */
  rampTo(target: number, seconds: number, then?: () => void) {
    this.clearStopTimer();
    const now = this.ctx.currentTime;
    const g = this.fade.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(target, now + Math.max(0.005, seconds));
    this.fadeState = target > g.value ? 'in' : target < g.value ? 'out' : null;
    this.fadeUntil = performance.now() + seconds * 1000;
    if (target === 0) this.fadingOut = true;
    if (then) this.stopTimer = window.setTimeout(() => {
      this.stopTimer = null;
      then();
    }, seconds * 1000 + 20);
  }

  pause(immediate = false) {
    if (immediate) {
      this.el.pause();
      return;
    }
    this.rampTo(0, RAMP_SHORT, () => this.el.pause());
  }

  async resume() {
    const now = this.ctx.currentTime;
    this.fade.gain.cancelScheduledValues(now);
    this.fade.gain.setValueAtTime(0, now);
    this.fade.gain.linearRampToValueAtTime(1, now + RAMP_SHORT);
    this.fadingOut = false;
    this.fadeState = null;
    await this.el.play();
  }

  /** Stops and rewinds to the in-point (item stays loaded). */
  stop(immediate = false) {
    const done = () => {
      this.el.pause();
      if (this.item) this.el.currentTime = Math.max(0, this.item.startAt || 0);
      this.fadingOut = false;
      this.autoFadeStarted = false;
      this.fadeState = null;
    };
    if (immediate) {
      this.clearStopTimer();
      const now = this.ctx.currentTime;
      this.fade.gain.cancelScheduledValues(now);
      this.fade.gain.setValueAtTime(0, now);
      done();
    } else this.rampTo(0, RAMP_SHORT, done);
  }

  unload() {
    this.clearStopTimer();
    this.el.pause();
    this.el.removeAttribute('src');
    this.el.load();
    this.item = null;
  }

  clearStopTimer() {
    if (this.stopTimer != null) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
  }
}

class Deck {
  players: [Player, Player];
  active = 0;
  status: DeckStatus = 'empty';
  error = '';
  bus: GainNode; // deck fader
  duck: GainNode;
  preloaded: { item: PlayItem; player: number } | null = null;
  preloading = false;
  handedOff = false;
  loadToken = 0;

  constructor(public name: DeckName, ctx: AudioContext, out: AudioNode) {
    this.bus = ctx.createGain();
    this.duck = ctx.createGain();
    this.bus.connect(this.duck).connect(out);
    this.players = [new Player(ctx, this.bus), new Player(ctx, this.bus)];
  }
  get cur() {
    return this.players[this.active];
  }
  get other() {
    return this.players[1 - this.active];
  }
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  duck: boolean;
}

export class AudioEngine {
  ctx: AudioContext;
  master: GainNode;
  guard: GainNode; // muted when program device is lost
  mute: GainNode;
  sbBus: GainNode;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  A: Deck;
  B: Deck;
  previewCtx: AudioContext | null = null;
  previewEl: HTMLAudioElement | null = null;
  previewGain: GainNode | null = null;
  previewKey = '';
  previewTitle = '';
  private voices = new Map<number, Voice[]>();
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private listeners = new Set<() => void>();
  private snap: EngineSnapshot;
  private timer: number;
  private muted = false;
  deviceLost: '' | 'program' | 'preview' = '';
  programDeviceId = '';
  previewDeviceId = '';
  deckAMode: EngineSnapshot['deckAMode'] = 'manual';
  deckBMode: EngineSnapshot['deckBMode'] = 'bgm';
  crossfade = 3;
  duckEnabled = true;
  duckLevel = 0.3;
  duckAttack = 0.4;
  duckRelease = 1.5;
  private ducking = false;
  hooks: EngineHooks = { next: () => null, onStarted: () => {}, onEnded: () => {}, onError: () => {} };

  constructor(latencyHint: AudioContextLatencyCategory = 'balanced') {
    this.ctx = new AudioContext({ latencyHint, sampleRate: 48000 });
    this.master = this.ctx.createGain();
    this.guard = this.ctx.createGain();
    this.mute = this.ctx.createGain();
    this.sbBus = this.ctx.createGain();
    this.master.connect(this.guard).connect(this.mute).connect(this.ctx.destination);
    const split = this.ctx.createChannelSplitter(2);
    this.analyserL = this.ctx.createAnalyser();
    this.analyserR = this.ctx.createAnalyser();
    this.analyserL.fftSize = this.analyserR.fftSize = 2048;
    this.master.connect(split);
    split.connect(this.analyserL, 0);
    split.connect(this.analyserR, 1);
    this.A = new Deck('A', this.ctx, this.master);
    this.B = new Deck('B', this.ctx, this.master);
    this.sbBus.connect(this.master);
    this.snap = this.buildSnapshot();
    this.timer = window.setInterval(() => this.tick(), 40);
    navigator.mediaDevices?.addEventListener?.('devicechange', () => void this.checkDevices());
  }

  // ------------------------------------------------------------------ subscription
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  getSnapshot = () => this.snap;
  private emit() {
    this.snap = this.buildSnapshot();
    this.listeners.forEach((l) => l());
  }

  private deckState(d: Deck): DeckState {
    const p = d.cur;
    const end = p.end;
    const pos = p.item ? p.el.currentTime : 0;
    return {
      status: d.status,
      item: p.item,
      position: pos,
      end,
      remaining: Math.max(0, end - pos),
      fading: p.fadeState && performance.now() < p.fadeUntil ? p.fadeState : p.fadingOut ? 'out' : null,
      loop: !!p.item?.loop,
      error: d.error,
    };
  }

  private buildSnapshot(): EngineSnapshot {
    return {
      A: this.deckState(this.A),
      B: this.deckState(this.B),
      pads: [...this.voices.keys()],
      muted: this.muted,
      master: this.master.gain.value,
      deckBVolume: this.B.bus.gain.value,
      soundboardVolume: this.sbBus.gain.value,
      ducking: this.ducking,
      deviceLost: this.deviceLost,
      preview: {
        playing: !!this.previewEl && !this.previewEl.paused,
        title: this.previewTitle,
        position: this.previewEl?.currentTime ?? 0,
        duration: isFinite(this.previewEl?.duration ?? NaN) ? this.previewEl!.duration : 0,
        key: this.previewKey,
      },
      deckAMode: this.deckAMode,
      deckBMode: this.deckBMode,
    };
  }

  // ------------------------------------------------------------------ settings
  setMaster(v: number) {
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
    this.emitSoon();
  }
  setDeckVolume(deck: DeckName, v: number) {
    this[deck].bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
    this.emitSoon();
  }
  setSoundboardVolume(v: number) {
    this.sbBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
    this.emitSoon();
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.mute.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.01);
    this.emit();
  }
  private emitSoon() {
    setTimeout(() => this.emit(), 60);
  }

  async setProgramDevice(id: string) {
    this.programDeviceId = id;
    const c = this.ctx as any;
    if (typeof c.setSinkId === 'function') await c.setSinkId(id || '');
    await this.checkDevices();
  }
  async setPreviewDevice(id: string) {
    this.previewDeviceId = id;
    if (this.previewCtx && typeof (this.previewCtx as any).setSinkId === 'function') {
      await (this.previewCtx as any).setSinkId(id || '');
    }
  }

  /** Called on 'devicechange': never re-route to another speaker; mute and warn instead. */
  async checkDevices(): Promise<'' | 'program' | 'preview'> {
    let outs: MediaDeviceInfo[] = [];
    try {
      outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    } catch {
      return this.deviceLost;
    }
    const has = (id: string) => !id || outs.some((d) => d.deviceId === id);
    const before = this.deviceLost;
    if (!has(this.programDeviceId)) {
      this.deviceLost = 'program';
      this.guard.gain.setValueAtTime(0, this.ctx.currentTime);
    } else if (this.previewDeviceId && !has(this.previewDeviceId)) {
      this.deviceLost = 'preview';
      this.stopPreview();
    } else {
      this.deviceLost = '';
    }
    if (before !== this.deviceLost) this.emit();
    return this.deviceLost;
  }

  /** User confirmed the device is back: re-bind and un-mute. */
  async reconnectProgram(): Promise<boolean> {
    const st = await this.checkDevices();
    if (st === 'program') return false;
    const c = this.ctx as any;
    if (typeof c.setSinkId === 'function') await c.setSinkId(this.programDeviceId || '');
    this.guard.gain.setTargetAtTime(1, this.ctx.currentTime, 0.05);
    this.emit();
    return true;
  }

  async resumeContext() {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  // ------------------------------------------------------------------ decks
  isKeyActive(key: string) {
    return [this.A, this.B].some((d) => d.players.some((p) => p.item?.key === key && p.playing));
  }
  isPathPlaying(path: string) {
    return [this.A, this.B].some((d) => d.players.some((p) => p.item?.path === path && p.playing)) ||
      (!!this.previewEl && !this.previewEl.paused && this.previewKey.endsWith(path));
  }

  /** Loads an item into a deck without playing it (used by "prepare" and crash recovery). */
  async cue(deck: DeckName, item: PlayItem, position?: number) {
    const d = this[deck];
    const token = ++d.loadToken;
    const p = d.cur.playing ? d.other : d.cur;
    if (d.cur.playing) d.cur.stop();
    d.active = d.players.indexOf(p);
    d.status = 'loading';
    d.error = '';
    d.preloaded = null;
    d.handedOff = false;
    this.emit();
    try {
      await p.load(item);
      if (token !== d.loadToken) return;
      if (position != null && position > 0) p.el.currentTime = position;
      d.status = 'ready';
    } catch (e: any) {
      d.status = 'error';
      d.error = e.message;
      this.hooks.onError(`${item.title}: ${e.message}`);
    }
    this.emit();
  }

  /** Plays an item on a deck. If something is playing on that deck it is cross-faded (or cut when xf = 0). */
  async play(deck: DeckName, item: PlayItem, opts: { crossfade?: number; from?: number } = {}) {
    await this.resumeContext();
    const d = this[deck];
    const token = ++d.loadToken;
    const xf = opts.crossfade ?? 0;
    const old = d.cur;
    const wasPlaying = old.playing;
    const p = wasPlaying ? d.other : d.cur.item?.key === item.key && d.status !== 'error' && !old.playing ? d.cur : d.other;
    d.status = 'loading';
    d.error = '';
    d.preloaded = null;
    d.handedOff = false;
    this.emit();
    try {
      if (p.item?.key !== item.key || p.el.error || !p.el.src) await p.load(item);
      else {
        p.item = item;
        p.vol.gain.value = item.volume;
      }
      if (token !== d.loadToken) return;
      if (opts.from != null) p.el.currentTime = opts.from;
      else if (p !== old || !wasPlaying) {
        // fresh start from the in-point unless we are resuming the same prepared position
        if (p.el.currentTime < (item.startAt || 0) || p.el.currentTime >= p.end - 0.05) p.el.currentTime = item.startAt || 0;
      }
      if (wasPlaying && old !== p) {
        if (xf > 0) old.rampTo(0, xf, () => old.stop(true));
        else old.stop();
      }
      d.active = d.players.indexOf(p);
      await p.play(xf > 0 && wasPlaying ? Math.max(xf, item.fadeIn) : item.fadeIn);
      d.status = 'playing';
      this.hooks.onStarted(deck, { title: item.title, path: item.path, cueId: item.cueId });
    } catch (e: any) {
      d.status = 'error';
      d.error = e.message;
      this.hooks.onError(`${item.title}: ${e.message}`);
    }
    this.updateDuck();
    this.emit();
  }

  async togglePause(deck: DeckName) {
    const d = this[deck];
    const p = d.cur;
    if (!p.item) return;
    if (p.playing && !p.fadingOut) {
      p.pause();
      d.status = 'paused';
    } else if (d.status === 'paused' || d.status === 'ready' || (p.playing && p.fadingOut)) {
      await this.resumeContext();
      if (d.status === 'ready') {
        await p.play(p.item.fadeIn);
        this.hooks.onStarted(deck, { title: p.item.title, path: p.item.path, cueId: p.item.cueId });
      } else await p.resume();
      d.status = 'playing';
    }
    this.updateDuck();
    this.emit();
  }

  stop(deck: DeckName) {
    const d = this[deck];
    d.loadToken++;
    d.players.forEach((p) => p.item && p.stop());
    if (d.cur.item) d.status = 'ready';
    d.preloaded = null;
    this.updateDuck();
    setTimeout(() => this.emit(), 50);
  }

  restart(deck: DeckName) {
    const p = this[deck].cur;
    if (!p.item) return;
    p.el.currentTime = p.item.startAt || 0;
    p.autoFadeStarted = false;
    if (p.fadingOut) {
      p.rampTo(1, RAMP_SHORT);
      p.fadingOut = false;
    }
    this.emit();
  }

  seek(deck: DeckName, t: number) {
    const p = this[deck].cur;
    if (!p.item) return;
    p.el.currentTime = Math.max(0, Math.min(t, p.end - 0.05));
    p.autoFadeStarted = false;
    this.emit();
  }

  toggleLoop(deck: DeckName) {
    const p = this[deck].cur;
    if (!p.item) return;
    p.item = { ...p.item, loop: !p.item.loop };
    this.emit();
  }

  fadeOut(deck: DeckName, seconds: number) {
    const d = this[deck];
    const p = d.cur;
    if (!p.playing) return;
    p.rampTo(0, seconds, () => {
      p.stop(true);
      if (d.cur === p) d.status = 'ready';
      this.updateDuck();
      this.emit();
      if (p.item) this.hooks.onEnded(deck, p.item);
    });
    this.emit();
  }

  async fadeIn(deck: DeckName, seconds: number) {
    const d = this[deck];
    const p = d.cur;
    if (!p.item) return;
    await this.resumeContext();
    if (!p.playing) {
      if (p.el.currentTime >= p.end - 0.05) p.el.currentTime = p.item.startAt || 0;
      await p.play(seconds);
      d.status = 'playing';
      this.hooks.onStarted(deck, { title: p.item.title, path: p.item.path, cueId: p.item.cueId });
    } else {
      p.rampTo(1, seconds);
      p.fadingOut = false;
    }
    this.updateDuck();
    this.emit();
  }

  unload(deck: DeckName) {
    const d = this[deck];
    d.loadToken++;
    d.players.forEach((p) => p.unload());
    d.status = 'empty';
    d.preloaded = null;
    this.updateDuck();
    this.emit();
  }

  /** PANIC: silence everything right now (15 ms ramp to avoid a speaker-damaging click). */
  panic() {
    const now = this.ctx.currentTime;
    for (const d of [this.A, this.B]) {
      d.loadToken++;
      d.preloaded = null;
      for (const p of d.players) {
        p.clearStopTimer();
        p.fade.gain.cancelScheduledValues(now);
        p.fade.gain.setValueAtTime(p.fade.gain.value, now);
        p.fade.gain.linearRampToValueAtTime(0, now + 0.015);
        setTimeout(() => p.stop(true), 20);
      }
      if (d.cur.item) d.status = 'ready';
    }
    this.stopAllPads(true);
    this.stopPreview();
    this.updateDuck();
    setTimeout(() => this.emit(), 30);
  }

  // ------------------------------------------------------------------ tick: out points, fades, auto next
  private lastEmit = 0;
  private tick() {
    for (const d of [this.A, this.B]) this.tickDeck(d);
    const now = performance.now();
    if (now - this.lastEmit > 90) {
      this.lastEmit = now;
      this.emit();
    }
  }

  private effectiveAction(d: Deck, item: PlayItem): 'loop' | 'next' | 'stop' {
    if (item.loop) return 'loop';
    if (item.afterEnd === 'loop') return 'loop';
    if (item.afterEnd === 'next') return 'next';
    if (d.name === 'A') return this.deckAMode === 'autoNext' ? 'next' : this.deckAMode === 'loop' ? 'loop' : 'stop';
    return this.deckBMode === 'bgm' ? 'next' : this.deckBMode === 'loop' ? 'loop' : 'stop';
  }

  private tickDeck(d: Deck) {
    const p = d.cur;
    if (!p.item || d.status !== 'playing') return;
    const item = p.item;
    const t = p.el.currentTime;
    const end = p.end;
    if (!end) return;
    const action = this.effectiveAction(d, item);
    const xf = action === 'next' ? (d.name === 'B' ? this.crossfade : Math.min(this.crossfade, item.fadeOut || this.crossfade)) : 0;

    // pre-load the next item a few seconds before it is needed
    if (action === 'next' && !d.preloaded && !d.preloading && end - t < xf + 4) {
      const next = this.hooks.next(d.name, item);
      if (next) {
        d.preloading = true;
        const other = d.other;
        other.load(next).then(() => {
          d.preloaded = { item: next, player: d.players.indexOf(other) };
        }).catch((e) => this.hooks.onError(`${next.title}: ${e.message}`)).finally(() => {
          d.preloading = false;
        });
      }
    }
    // automatic fade-out before the out-point
    if (action !== 'loop' && item.fadeOut > 0 && !p.autoFadeStarted && !p.fadingOut && t >= end - item.fadeOut && action !== 'next') {
      p.autoFadeStarted = true;
      p.rampTo(0, Math.max(0.05, end - t));
    }
    // cross-fade hand-off
    if (action === 'next' && xf > 0 && d.preloaded && !d.handedOff && t >= end - xf) {
      d.handedOff = true;
      this.handOff(d, xf);
      return;
    }
    if (t >= end - 0.03 || p.el.ended) {
      if (action === 'loop') {
        p.el.currentTime = item.startAt || 0;
        if (p.fadingOut || p.autoFadeStarted) {
          p.rampTo(1, 0.02);
          p.fadingOut = false;
          p.autoFadeStarted = false;
        }
        if (p.el.paused) void p.el.play();
        return;
      }
      if (action === 'next' && d.preloaded && !d.handedOff) {
        d.handedOff = true;
        this.handOff(d, 0);
        return;
      }
      p.stop(true);
      d.status = 'ready';
      this.updateDuck();
      this.hooks.onEnded(d.name, item);
      this.emit();
    }
  }

  private handOff(d: Deck, xf: number) {
    const pre = d.preloaded!;
    const old = d.cur;
    const np = d.players[pre.player];
    d.preloaded = null;
    if (xf > 0) old.rampTo(0, xf, () => old.stop(true));
    else old.stop(true);
    d.active = pre.player;
    np.play(xf > 0 ? xf : pre.item.fadeIn).then(() => {
      d.status = 'playing';
      d.handedOff = false;
      this.hooks.onStarted(d.name, { title: pre.item.title, path: pre.item.path, cueId: pre.item.cueId });
      this.emit();
    }).catch((e) => {
      d.status = 'error';
      d.error = e.message;
      this.hooks.onError(e.message);
    });
  }

  // ------------------------------------------------------------------ ducking
  private updateDuck() {
    const aActive = this.A.cur.playing && !this.A.cur.fadingOut;
    const padActive = [...this.voices.values()].some((vs) => vs.some((v) => v.duck));
    const want = this.duckEnabled && (aActive || padActive) && this.B.cur.playing;
    const keep = this.duckEnabled && (aActive || padActive);
    const target = keep ? this.duckLevel : 1;
    if (want !== this.ducking || target !== this.B.duck.gain.value) {
      const now = this.ctx.currentTime;
      const g = this.B.duck.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(target, now + (keep ? this.duckAttack : this.duckRelease));
    }
    this.ducking = keep;
  }

  // ------------------------------------------------------------------ soundboard
  private loadBuffer(url: string): Promise<AudioBuffer> {
    let b = this.buffers.get(url);
    if (!b) {
      b = fetch(url).then((r) => {
        if (!r.ok) throw new Error('Không đọc được file hiệu ứng');
        return r.arrayBuffer();
      }).then((ab) => this.ctx.decodeAudioData(ab));
      b.catch(() => this.buffers.delete(url));
      this.buffers.set(url, b);
    }
    return b;
  }
  preloadPad(url: string) {
    void this.loadBuffer(url).catch(() => {});
  }
  forgetBuffer(url: string) {
    this.buffers.delete(url);
  }

  async playPad(pad: { id: number; url: string; path: string; label: string; volume: number; mode: 'once' | 'loop'; overlap: 'overlay' | 'replace'; duck: boolean }) {
    await this.resumeContext();
    const existing = this.voices.get(pad.id);
    if (pad.mode === 'loop' && existing?.length) {
      this.stopPad(pad.id); // a looping pad toggles off
      return;
    }
    if (pad.overlap === 'replace') this.stopAllPads(false);
    let buf: AudioBuffer;
    try {
      buf = await this.loadBuffer(pad.url);
    } catch (e: any) {
      this.hooks.onError(`${pad.label}: ${e.message}`);
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = pad.mode === 'loop';
    const gain = this.ctx.createGain();
    gain.gain.value = pad.volume;
    src.connect(gain).connect(this.sbBus);
    const v: Voice = { src, gain, duck: pad.duck };
    const list = this.voices.get(pad.id) ?? [];
    list.push(v);
    this.voices.set(pad.id, list);
    src.onended = () => {
      const l = this.voices.get(pad.id);
      if (l) {
        const i = l.indexOf(v);
        if (i >= 0) l.splice(i, 1);
        if (!l.length) this.voices.delete(pad.id);
      }
      this.updateDuck();
      this.emit();
    };
    src.start();
    this.hooks.onStarted('SB', { title: pad.label, path: pad.path });
    this.updateDuck();
    this.emit();
  }

  stopPad(id: number, immediate = false) {
    const now = this.ctx.currentTime;
    for (const v of this.voices.get(id) ?? []) {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(v.gain.gain.value, now);
      v.gain.gain.linearRampToValueAtTime(0, now + (immediate ? 0.015 : 0.08));
      try {
        v.src.stop(now + (immediate ? 0.02 : 0.1));
      } catch {
        /* already stopped */
      }
    }
  }
  stopAllPads(immediate: boolean) {
    for (const id of [...this.voices.keys()]) this.stopPad(id, immediate);
  }

  // ------------------------------------------------------------------ preview (headphones only)
  canPreview(devices: MediaDeviceInfo[]): { ok: boolean; reason?: string } {
    if (!this.previewDeviceId) return { ok: false, reason: 'NO_PREVIEW_DEVICE' };
    const outs = devices.filter((d) => d.kind === 'audiooutput');
    const pv = outs.find((d) => d.deviceId === this.previewDeviceId);
    if (!pv) return { ok: false, reason: 'PREVIEW_DEVICE_MISSING' };
    const programId = this.programDeviceId || 'default';
    const pg = outs.find((d) => d.deviceId === programId);
    if (pv.deviceId === programId || (pg && pg.groupId && pg.groupId === pv.groupId)) return { ok: false, reason: 'SAME_DEVICE' };
    return { ok: true };
  }

  async preview(key: string, title: string, url: string, from = 0) {
    if (!this.previewCtx) {
      this.previewCtx = new AudioContext({ latencyHint: 'playback' });
      if (typeof (this.previewCtx as any).setSinkId === 'function') await (this.previewCtx as any).setSinkId(this.previewDeviceId);
      this.previewEl = new Audio();
      this.previewEl.crossOrigin = 'anonymous';
      const src = this.previewCtx.createMediaElementSource(this.previewEl);
      this.previewGain = this.previewCtx.createGain();
      src.connect(this.previewGain).connect(this.previewCtx.destination);
      this.previewEl.addEventListener('ended', () => this.emit());
    } else if (typeof (this.previewCtx as any).setSinkId === 'function' && (this.previewCtx as any).sinkId !== this.previewDeviceId) {
      await (this.previewCtx as any).setSinkId(this.previewDeviceId);
    }
    await this.previewCtx.resume();
    const el = this.previewEl!;
    if (this.previewKey !== key) {
      el.src = url;
      this.previewKey = key;
      this.previewTitle = title;
      await new Promise<void>((res, rej) => {
        const ok = () => {
          el.removeEventListener('loadedmetadata', ok);
          res();
        };
        el.addEventListener('loadedmetadata', ok);
        el.addEventListener('error', () => rej(new Error('Không phát được file')), { once: true });
      });
    }
    el.currentTime = from;
    await el.play();
    this.emit();
  }
  previewSeek(t: number) {
    if (this.previewEl) this.previewEl.currentTime = t;
  }
  setPreviewVolume(v: number) {
    if (this.previewGain) this.previewGain.gain.value = v;
  }
  stopPreview() {
    if (this.previewEl) this.previewEl.pause();
    this.emit();
  }

  // ------------------------------------------------------------------ meters
  private bufL = new Float32Array(2048);
  private bufR = new Float32Array(2048);
  readLevels(): { l: number; r: number; lPeak: number; rPeak: number } {
    this.analyserL.getFloatTimeDomainData(this.bufL);
    this.analyserR.getFloatTimeDomainData(this.bufR);
    const calc = (b: Float32Array) => {
      let peak = 0;
      let sum = 0;
      for (let i = 0; i < b.length; i++) {
        const v = Math.abs(b[i]);
        if (v > peak) peak = v;
        sum += v * v;
      }
      return { rms: Math.sqrt(sum / b.length), peak };
    };
    const L = calc(this.bufL);
    const R = calc(this.bufR);
    return { l: L.rms, r: R.rms, lPeak: L.peak, rPeak: R.peak };
  }

  anythingPlaying() {
    return this.A.cur.playing || this.B.cur.playing || this.voices.size > 0;
  }

  dispose() {
    clearInterval(this.timer);
    void this.ctx.close();
    void this.previewCtx?.close();
  }
}
