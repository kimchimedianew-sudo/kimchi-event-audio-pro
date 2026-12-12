import { useApp } from '../store';
import { useEngine } from './ui';
import { useT } from '../i18n';
import { Waveform } from './Waveform';
import { LevelMeter } from './LevelMeter';
import { formatTime } from '../../shared/defaults';
import { engine } from '../controller';

export function RightPanel() {
  const t = useT();
  const snap = useEngine();
  const cues = useApp((s) => s.cues);
  const armedId = useApp((s) => s.armedCueId);
  const warn = useApp((s) => s.settings?.warnSeconds ?? 15);
  const showMode = useApp((s) => s.showMode);
  const A = snap.A;
  const item = A.item;
  const armed = cues.find((c) => c.id === armedId);
  const playing = A.status === 'playing';
  const remainingCls = !item ? '' : A.remaining <= 10 && playing ? 'crit' : A.remaining <= warn && playing ? 'warn' : '';
  const statusText: Record<string, string> = {
    empty: t('Trống', 'Empty'), loading: t('Đang tải…', 'Loading…'), ready: t('Sẵn sàng', 'Ready'), playing: t('ĐANG PHÁT', 'PLAYING'),
    paused: t('TẠM DỪNG', 'PAUSED'), error: t('LỖI', 'ERROR'),
  };
  const progress = item && A.end > 0 ? Math.min(1, (A.position - (item.startAt || 0)) / Math.max(0.01, A.end - (item.startAt || 0))) : 0;

  return (
    <aside className="right">
      <section className="np">
        <div className="np-head">
          <span className="np-label">NOW PLAYING · DECK A</span>
          <span className={'badge st-' + A.status}>{statusText[A.status]}{A.fading ? ` · FADE ${A.fading.toUpperCase()}` : ''}{A.loop ? ' · LOOP' : ''}</span>
        </div>
        <div className="np-title" title={item?.title}>{item?.title ?? '—'}</div>
        {item?.subtitle && <div className="np-sub">{item.subtitle}</div>}
        <div className={'big-remaining ' + remainingCls} data-testid="remaining">-{formatTime(A.remaining, true)}</div>
        {item && playing && A.remaining <= warn && <div className="ending-warn">{t('SẮP HẾT BÀI', 'ENDING SOON')}</div>}
        <div className="np-times">
          <span>{t('Đã phát', 'Elapsed')} {formatTime(Math.max(0, A.position - (item?.startAt || 0)))}</span>
          <span>{t('Tổng', 'Total')} {formatTime(item ? A.end - (item.startAt || 0) : 0)}</span>
        </div>
        <div className="progress"><div style={{ width: progress * 100 + '%' }} /></div>
        <Waveform
          path={item?.path} position={A.position} startAt={item?.startAt} endAt={item?.endAt} cuePoints={item?.cuePoints}
          onSeek={(x) => engine().seek('A', x)} disabled={showMode} height={70}
        />
        {showMode && item && <div className="hint">{t('Show Mode: tua bằng điểm Cue bên dưới', 'Show Mode: seek with cue points below')}</div>}
        {!!item?.cuePoints?.length && (
          <div className="cuepoints">
            {item.cuePoints.map((cp, i) => (
              <button key={i} className="chip" onClick={() => engine().seek('A', cp.time)} title={t('Nhảy tới điểm Cue', 'Jump to cue point')}>
                ◆ {formatTime(cp.time)} {cp.label}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="notes">
        {(item?.directorNote || item?.techNote) && (
          <>
            {item?.directorNote && <div className="note director"><b>{t('Lệnh đạo diễn', 'Director cue')}:</b> {item.directorNote}</div>}
            {item?.techNote && <div className="note"><b>{t('Ghi chú kỹ thuật', 'Tech note')}:</b> {item.techNote}</div>}
          </>
        )}
      </section>

      <section className="upnext">
        <div className="np-label">UP NEXT</div>
        {armed ? (
          <>
            <div className="upnext-title">{armed.title || armed.original_name}</div>
            <div className="np-sub">{armed.performer} {armed.duration ? '· ' + formatTime(armed.duration) : ''}</div>
            {armed.director_note && <div className="note director">{armed.director_note}</div>}
          </>
        ) : <div className="muted">{t('Không có tiết mục chờ', 'Nothing armed')}</div>}
      </section>

      <section className="deckb-mini">
        <div className="np-label">DECK B · {t('NHẠC NỀN', 'BACKGROUND')} {snap.ducking && snap.B.status === 'playing' ? '· DUCK' : ''}</div>
        <div className="row-between">
          <span className="ellipsis">{snap.B.item?.title ?? '—'}</span>
          <span className="mono">{snap.B.item ? '-' + formatTime(snap.B.remaining) : ''}</span>
        </div>
      </section>

      {snap.preview.playing && (
        <section className="preview-mini">
          <div className="np-label">🎧 PREVIEW</div>
          <div className="row-between">
            <span className="ellipsis">{snap.preview.title}</span>
            <span className="mono">{formatTime(snap.preview.position)} / {formatTime(snap.preview.duration)}</span>
            <button className="btn sm" onClick={() => engine().stopPreview()}>■</button>
          </div>
        </section>
      )}

      <section className="meter-wrap">
        <div className="np-label">PROGRAM L/R</div>
        <LevelMeter height={130} />
      </section>
    </aside>
  );
}
