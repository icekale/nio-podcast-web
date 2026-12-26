import { useMemo, useState } from 'react';
import { useEpisodeIndex } from '../hooks/useEpisodeIndex';
import { useVisibleAlbums } from '../hooks/useVisibleAlbums';
import { beijingDate } from '../listeningStats';
import { EpisodeRow } from './EpisodeRow';

function HistoryList({ albums, date, onPlay, player, liveId }) {
  const { items, error, retry } = useEpisodeIndex(albums);
  const matches = useMemo(() => {
    const day = date.slice(5);
    const year = date.slice(0, 4);
    return (items || []).filter(item => {
      if (!(item.onlineTime > 0) || !item.audioUrl) return false;
      const published = beijingDate(item.onlineTime);
      return published.slice(5) === day && published.slice(0, 4) < year;
    });
  }, [items, date]);
  const { visibleAlbums: visible, hasMore, loadMore } = useVisibleAlbums(matches, 8, date);
  if (error) return <div className="inline-error" role="alert">历史节目加载失败<button onClick={retry}>重试</button></div>;
  if (!items && albums.length) return <p role="status">正在查找往年今天的节目…</p>;
  if (!matches.length) return <p>往年今天没有收录节目</p>;
  return <>
    <ul className="episode-list" aria-label="那年今日">
      {visible.map(item => <EpisodeRow key={item.id} episode={item} dateLabel={beijingDate(item.onlineTime)}
        active={liveId == null && player.currentEpisode?.id === item.id} isPlaying={player.isPlaying}
        onPlay={episode => onPlay(episode, visible)} />)}
    </ul>
    {hasMore && <button type="button" className="text-action" onClick={loadMore}>更多往年节目</button>}
  </>;
}

export function OnThisDay({ albums, now, onPlay, player, liveId }) {
  const [open, setOpen] = useState(false);
  return <details className="city-options" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>那年今日</summary>
    {open && <HistoryList albums={albums} date={beijingDate(now)} onPlay={onPlay} player={player} liveId={liveId} />}
  </details>;
}
