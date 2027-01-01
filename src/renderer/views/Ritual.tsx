import { useMemo, useState } from 'react';
import { useApp, toast } from '../store';
import { useT } from '../i18n';
import { useEngine } from '../components/ui';
import { catLabel } from '../components/LibraryShared';
import { fadeOut, playTrack } from '../controller';
import { formatTime } from '../../shared/defaults';
import type { Track } from '../../shared/types';

type Group = 'traditional' | 'modern';

/** "Nhạc mời đại biểu lên sân khấu – Cổ điển 02" → { name: "Nhạc mời đại biểu lên sân khấu", no: "02" } */
function splitTitle(title: string) {
  const m = /^(.*?)\s+[–-]\s+(?:Cổ điển|Hiện đại|Classic|Modern)\s+(\d+)$/i.exec(title);
  return m ? { name: m[1], no: m[2] } : { name: title, no: '' };
}

/**
 * Ceremony music: two sections (Classic / Modern), each a grid of big tiles.
 * One click on a tile plays it on Deck A (stage). Safety rules for a live show:
 * - clicking another tile cross-fades from the current music (no hard cut);
 * - clicking the tile that is already playing does nothing (a double click can never stop or restart the music);
 * - the music stops only with FADE OUT / STOP / PANIC; a tile never starts the next one by itself.
 */
export function RitualView() {
  const t = useT();
  const lang = useApp((s) => s.settings?.language ?? 'vi');
  const tracks = useApp((s) => s.tracks);
  const categories = useApp((s) => s.categories);
  const snap = useEngine();
  const [group, setGroup] = useState<Group | null>(null);

  const catOrder = useMemo(() => new Map(categories.map((c, i) => [c.id, i])), [categories]);
  const byGroup = useMemo(() => {
    const rank = (x: Track) => Math.min(...x.category_ids.map((id) => catOrder.get(id) ?? 999), 999);
    const list = (g: Group) =>
      tracks
        .filter((x) => x.style_group === g)
        .sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'vi'));
    return { traditional: list('traditional'), modern: list('modern') };
  }, [tracks, catOrder]);

  const A = snap.A;
  const playingId = A.item?.trackId ?? null;
  const live = A.status === 'playing' || A.status === 'paused';

  const click = (x: Track) => {
    if (x.file_missing) return toast(t('Thiếu file nhạc: ', 'Missing file: ') + x.file_path, 'error');
    if (live && playingId === x.id) {
      return toast(t('Bài này đang phát. Bấm FADE OUT để dừng.', 'Already playing. Press FADE OUT to stop.'), 'info');
    }
    void playTrack(x, 'A');
  };

  const sections: [Group, string, string][] = [
    ['traditional', t('NHẠC CỔ ĐIỂN', 'CLASSIC MUSIC'), 'CLASSIC EVENT MUSIC'],
    ['modern', t('NHẠC HIỆN ĐẠI', 'MODERN MUSIC'), 'MODERN EVENT MUSIC'],
  ];

  return (
    <div className="view ritual">
      <div className="view-head">
        <h2 style={{ margin: 0 }}>{t('Nhạc nghi thức', 'Ceremony music')}</h2>
        <span className="muted">{t('Bấm một ô để phát ra loa sân khấu (Deck A).', 'Click a tile to play it on stage (Deck A).')}</span>
        <div style={{ flex: 1 }} />
        {live && (
          <div className="rt-now" data-testid="ritual-now">
            <span className="muted">{t('Đang phát', 'Now playing')}:</span> <b className="ellipsis">{A.item?.title}</b>
            <span className="mono">-{formatTime(A.remaining)}</span>
          </div>
        )}
        <button className="btn rt-fade" disabled={!live} onClick={() => fadeOut('A')} data-testid="ritual-fade">FADE OUT</button>
      </div>

      <div className={'rt-sections' + (group ? ' compact' : '')}>
        {sections.map(([g, label, sub]) => (
          <button key={g} className={'rt-section ' + g + (group === g ? ' active' : '')} onClick={() => setGroup(g)} data-testid={'ritual-group-' + g}>
            <span className="rt-section-label">{label}</span>
            <span className="rt-section-sub">{sub} · {byGroup[g].length} {t('bài', 'tracks')}</span>
          </button>
        ))}
      </div>

      {group && (
        byGroup[group].length === 0 ? (
          <div className="empty">{t('Nhóm này chưa có bài nào. Thêm nhạc trong mục Thư viện nhạc.', 'No music in this section yet. Add some in the Music library.')}</div>
        ) : (
          <div className="rt-grid" data-testid="ritual-grid">
            {byGroup[group].map((x) => {
              const { name, no } = splitTitle(x.title);
              const cat = categories.find((c) => c.id === x.category_ids[0]);
              const on = live && playingId === x.id;
              const pct = on && A.end > 0 ? Math.min(100, (A.position / A.end) * 100) : 0;
              return (
                <button key={x.id} className={'rt-tile ' + group + (on ? ' on' : '') + (x.file_missing ? ' missing' : '')} onClick={() => click(x)} data-testid={'ritual-tile-' + x.id} title={x.title}>
                  <span className="rt-cat">{catLabel(cat, lang) || t('Chưa phân loại', 'Unclassified')}</span>
                  <span className="rt-name">{name}</span>
                  <span className="rt-foot">
                    {no && <span className="rt-no">{no}</span>}
                    <span className="mono">{on ? '-' + formatTime(A.remaining) : formatTime(x.duration)}</span>
                    {on && <span className="rt-live">{A.fading === 'out' ? 'FADE…' : A.status === 'paused' ? t('TẠM DỪNG', 'PAUSED') : t('ĐANG PHÁT', 'PLAYING')}</span>}
                    {x.file_missing && <span className="rt-live">{t('THIẾU FILE', 'MISSING')}</span>}
                  </span>
                  {on && <span className="rt-bar" style={{ width: pct + '%' }} />}
                </button>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
