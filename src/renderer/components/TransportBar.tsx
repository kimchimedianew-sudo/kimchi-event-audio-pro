import { useApp, saveSettings, type BgmSource } from '../store';
import { useEngine, Slider, pct } from './ui';
import { useT } from '../i18n';
import {
  engine, fadeIn, fadeOut, nextBgm, nextCue, panic, playBgm, playPause, prevCue, stopDeck, toggleMute,
} from '../controller';
import { displayCombo } from '../hotkeys';

export function TransportBar() {
  const t = useT();
  const snap = useEngine();
  const s = useApp((x) => x.settings)!;
  const categories = useApp((x) => x.categories);
  const bgm = useApp((x) => x.bgmSource);
  const hk = s.hotkeys;
  const A = snap.A;
  const aPlaying = A.status === 'playing' && A.fading !== 'out';
  const bPlaying = snap.B.status === 'playing';

  const setMode = async (k: 'deckAMode' | 'deckBMode', v: string) => {
    const ns = await saveSettings({ [k]: v } as any);
    engine().deckAMode = ns.deckAMode;
    engine().deckBMode = ns.deckBMode;
  };
  const vol = (k: 'masterVolume' | 'deckBVolume' | 'soundboardVolume', v: number) => {
    const e = engine();
    if (k === 'masterVolume') e.setMaster(v);
    if (k === 'deckBVolume') e.setDeckVolume('B', v);
    if (k === 'soundboardVolume') e.setSoundboardVolume(v);
    useApp.setState({ settings: { ...s, [k]: v } });
    void saveSettings({ [k]: v } as any);
  };
  const tip = (label: string, action: string) => `${label}${hk[action] ? ` (${displayCombo(hk[action])})` : ''}`;

  return (
    <footer className="transport">
      <div className="deck deck-a">
        <div className="deck-label">DECK A</div>
        <div className="btn-row">
          <button className="tbtn" onClick={() => void prevCue()} title={tip(t('Bài trước', 'Previous'), 'prevCue')}>⏮</button>
          <button className={'tbtn big ' + (aPlaying ? 'pause' : 'play')} data-testid="play-a" onClick={() => void playPause()}
            title={tip('Play / Pause', 'playPause')}>
            {aPlaying ? '❚❚' : '▶'}
          </button>
          <button className="tbtn big stop" data-testid="stop-a" onClick={() => stopDeck('A')} title={tip('Stop', 'stopA')}>■</button>
          <button className="tbtn" onClick={() => void nextCue()} title={tip(t('Bài tiếp', 'Next'), 'nextCue')}>⏭</button>
          <button className="tbtn" onClick={() => engine().restart('A')} title={tip('Restart', 'restart')}>↺</button>
          <button className={'tbtn ' + (A.loop ? 'on' : '')} onClick={() => engine().toggleLoop('A')} title={tip('Loop', 'toggleLoop')}>🔁</button>
          <button className="tbtn fadein" onClick={() => void fadeIn('A')} title={tip('Fade In', 'fadeIn')}>Fade In</button>
          <button className="tbtn fadeout" onClick={() => fadeOut('A')} title={tip('Fade Out', 'fadeOut')}>Fade Out</button>
        </div>
        <select className="mode" value={s.deckAMode} onChange={(e) => void setMode('deckAMode', e.target.value)} title={t('Chế độ phát Deck A', 'Deck A mode')}>
          <option value="manual">Manual</option>
          <option value="autoNext">Auto Next</option>
          <option value="loop">Loop</option>
        </select>
      </div>

      <div className="deck deck-b">
        <div className="deck-label">DECK B · BGM</div>
        <div className="btn-row">
          <button className={'tbtn ' + (bPlaying ? 'pause' : 'play')} data-testid="play-b" onClick={() => void playBgm()} title={tip('Play/Pause BGM', 'deckBPlayPause')}>
            {bPlaying ? '❚❚' : '▶'}
          </button>
          <button className="tbtn stop" onClick={() => stopDeck('B')} title="Stop B">■</button>
          <button className="tbtn" onClick={() => void nextBgm()} title={t('Bài nền tiếp theo', 'Next BGM')}>⏭</button>
          <button className="tbtn fadeout" onClick={() => fadeOut('B')}>Fade</button>
        </div>
        <div className="deckb-opts">
          <select className="mode" value={s.deckBMode} onChange={(e) => void setMode('deckBMode', e.target.value)}>
            <option value="bgm">Background (liên tục)</option>
            <option value="manual">Manual</option>
            <option value="loop">Loop</option>
          </select>
          <select className="mode" value={bgm.kind === 'project' ? 'p' : String(bgm.id)} title={t('Nguồn nhạc nền', 'BGM source')}
            onChange={(e) => {
              const v = e.target.value;
              const src: BgmSource = v === 'p' ? { kind: 'project' } : { kind: 'category', id: Number(v) };
              useApp.setState({ bgmSource: src });
            }}>
            <option value="p">{t('Tiết mục Deck B của dự án', 'Project Deck B cues')}</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{t('Thư viện', 'Library')}: {s.language === 'en' && c.name_en ? c.name_en : c.name_vi}</option>)}
          </select>
        </div>
        <Slider value={s.deckBVolume} onChange={(v) => vol('deckBVolume', v)} max={1} label="B" format={pct} />
      </div>

      <div className="master">
        <Slider value={s.masterVolume} onChange={(v) => vol('masterVolume', v)} max={1} label="MASTER" format={pct} />
        <Slider value={s.soundboardVolume} onChange={(v) => vol('soundboardVolume', v)} max={1} label="SFX" format={pct} />
        <div className="out-row">
          <button className={'tbtn sm ' + (snap.muted ? 'muted-on' : '')} onClick={toggleMute} title={tip('Mute', 'mute')}>
            {snap.muted ? '🔇 MUTED' : '🔈 Mute'}
          </button>
          <span className="device" title={t('Thiết bị Program Output', 'Program Output device')}>
            🔊 {s.programDeviceLabel || t('Mặc định hệ thống', 'System default')}
          </span>
        </div>
      </div>

      <button className="panic" data-testid="panic" onClick={panic} title={tip('PANIC STOP', 'panic')}>
        PANIC<br />STOP
        <small>{displayCombo(hk.panic)}</small>
      </button>
    </footer>
  );
}
