import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleAlert, RotateCcw } from 'lucide-react';
import { lookupEpisode } from '../episodeIndex';
import { formatClock } from '../format';
import { getEpisodes } from '../api';
import { Artwork } from '../components/Artwork';
import { EpisodeRow, LaterEpisodeAction } from '../components/EpisodeRow';

const MAX_DEEP_LINK_AUTO_PAGES = 10;

export const AlbumScreen = memo(function AlbumScreen({ album, episodeId, startSeconds, onBack, onPlay, onAddLater, onEpisodesRendered, currentEpisodeId = null, isPlaying = false, positionSeconds = 0, durationSeconds = 0 }) {
  const [ascending, setAscending] = useState(false);
  const [episodes, setEpisodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [retryPage, setRetryPage] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const requestSeq = useRef(0);

  const loadPage = useCallback(async pageNumber => {
    const sequence = ++requestSeq.current;
    if (pageNumber === 1) { setEpisodes([]); setHasMore(false); }
    setLoading(true);
    setError(null);
    try {
      const result = await getEpisodes(album.id, pageNumber, 30, undefined, ascending);
      if (sequence !== requestSeq.current) return;
      setEpisodes(previous => pageNumber === 1 ? result.episodes : [...previous, ...result.episodes]);
      setPage(pageNumber);
      setRetryPage(null);
      setHasMore(result.hasMore);
    } catch (reason) {
      if (sequence !== requestSeq.current) return;
      setError(reason);
      setRetryPage(pageNumber);
    } finally {
      if (sequence === requestSeq.current) setLoading(false);
    }
  }, [album.id, ascending]);

  useEffect(() => {
    loadPage(1);
  }, [loadPage]);

  const signaledAlbumRef = useRef(null);
  useLayoutEffect(() => {
    if (!episodes.length || signaledAlbumRef.current === album.id) return;
    signaledAlbumRef.current = album.id;
    onEpisodesRendered?.();
  }, [album.id, episodes.length, onEpisodesRendered]);

  const [indexed, setIndexed] = useState(null);
  const inPage = episodes.find(item => String(item.id) === String(episodeId));
  const target = inPage ?? (indexed?.id === episodeId && indexed.albumId === album.id ? indexed : null);
  useEffect(() => {
    if (!startSeconds || inPage) return;
    let active = true;
    lookupEpisode(album, episodeId).then(item => {
      if (active) setIndexed(item);
    }).catch(() => { if (active) setIndexed(null); });
    return () => { active = false; };
  }, [album, episodeId, inPage, startSeconds]);

  // ponytail: bound automatic deep-link lookup to 10 pages; older links can continue manually.
  useEffect(() => {
    if (startSeconds || !episodeId || !episodes.length) return undefined;
    const target = episodes.some(episode => String(episode.id) === String(episodeId));
    if (!target) {
      if (hasMore && !loading && !error && page < MAX_DEEP_LINK_AUTO_PAGES) loadPage(page + 1);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      const row = document.querySelector(`.episode-row[data-episode-id="${episodeId}"]`);
      row?.scrollIntoView({ block: 'center' });
      row?.classList.add('is-target');
      window.setTimeout(() => row?.classList.remove('is-target'), 1600);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [startSeconds, episodeId, episodes, error, hasMore, loadPage, loading, page]);

  return (
    <div className="screen album-screen">
      <header className="top-bar">
        <button type="button" className="icon-button album-back-button" aria-label="返回专辑列表" onClick={onBack}>
          <ArrowLeft size={25} />
          <span className="album-back-label">返回</span>
        </button>
        <div className="album-header-copy"><h1>{album.name}</h1><span>{album.episodeCount || album.count || 0} 集</span></div>
        <span className="icon-button-spacer" />
      </header>
      <section className="album-content" aria-labelledby="album-episodes-title">
        <div className="album-intro"><Artwork src={album.imageUrl} darkSrc={album.imageUrlDark} alt="" className="album-hero-art" /><div><h2 id="album-episodes-title">节目列表</h2><p>{album.description || 'NIO Radio 精选内容'}</p></div></div>
        {startSeconds && target && <div className="shared-start">
          <strong>{target.title}</strong>
          {target.duration > 0 && startSeconds >= target.duration / 1000
            ? <span>分享时间已超出节目时长</span>
            : <button type="button" className="secondary-button" onClick={() => onPlay(target, [target], startSeconds)}>从 {formatClock(startSeconds)} 播放</button>}
        </div>}
        <div className="list-tools">
          <select className="compact-select" aria-label="节目排序" value={ascending ? 'asc' : 'desc'} onChange={e => setAscending(e.target.value === 'asc')}>
            <option value="desc">倒序 · 最新在前</option>
            <option value="asc">正序 · 最早在前</option>
          </select>
        </div>
        {error ? <div className="inline-error" role="alert"><CircleAlert size={18} /><span>节目加载失败，请检查网络后重试</span><button type="button" onClick={() => loadPage(retryPage ?? page)}><RotateCcw size={16} />重新加载</button></div> : null}
        {loading && !episodes.length ? <div className="loading-state" role="status">正在加载节目…</div> : null}
        {episodes.length ? <ul className="episode-list album-episode-list">{episodes.map(episode => {
          const current = currentEpisodeId != null && String(currentEpisodeId) === String(episode.id);
          const total = durationSeconds || (Number(episode.duration) || 0) / 1000;
          const progress = current && total > 0 ? Math.min(Math.max((positionSeconds / total) * 100, 0), 100) : 0;
          return <EpisodeRow key={episode.id} episode={episode} onPlay={item => onPlay(item, episodes)} active={current} isPlaying={isPlaying} progress={progress} action={<LaterEpisodeAction episode={episode} onAdd={onAddLater} />} />;
        })}</ul> : null}
        {!loading && !error && !episodes.length ? <div className="empty-state">这个专辑还没有节目</div> : null}
        {hasMore && !loading ? <button type="button" className="secondary-button load-more-button" onClick={() => loadPage(page + 1)}>加载更多</button> : null}
        {loading && episodes.length ? <div className="loading-more" role="status">正在加载下一页…</div> : null}
      </section>
    </div>
  );
});
