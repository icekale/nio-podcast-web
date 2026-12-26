import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Heart, List, Loader2, Square } from 'lucide-react';
import { Pause, Play } from 'lucide';
import { MorphIcon } from 'morphicons/react';
import { getBeijingDayKey, prioritizeCities, selectHomeEpisodes } from '../catalog';
import { Artwork } from '../components/Artwork';
import { CatalogNotice } from '../components/CatalogNotice';
import { EpisodeRow } from '../components/EpisodeRow';
import { formatDuration } from '../format';
import { syncIosStatusBar } from '../iosSupport';
import { useVisibleAlbums } from '../hooks/useVisibleAlbums';

import { useStored } from '../hooks/useStored';

const cityIds = value => Array.isArray(value) ? value.filter(Number.isInteger) : [];

export const HomeScreen = memo(function HomeScreen({ catalog, daytimeEpisodes = null, liveEpisodes, liveId, onPlayLive, onStopLive, playbackStatus = 'idle', positionSeconds = null, player, stale, refreshing = false, catalogError = null, updatesCount = 0, onRetry, onPlay, onPlayAll, onResume, onTogglePlayback, onOpenAlbums, onOpenFavorites }) {
  const [cities, setCities] = useStored('nio_cities_v1', cityIds);
  const cityOptions = useMemo(() => catalog.albums.filter(album => album.name?.trim().endsWith('城市资讯'))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh')), [catalog.albums]);
  const recommendationRef = useRef(null);
  const headerRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const [today, setToday] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => {
      const current = Date.now();
      setToday(previous => getBeijingDayKey(previous) === getBeijingDayKey(current) ? previous : current);
    };
    const timer = window.setInterval(refresh, 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const selection = useMemo(() => {
    const fallback = selectHomeEpisodes(catalog.albums, today);
    if (!daytimeEpisodes?.length) return fallback;
    const daytimeIds = new Set(daytimeEpisodes.map(episode => String(episode.id)));
    const dailyEpisodes = fallback.heading === '今日更新' ? fallback.episodes : [];
    return {
      ...fallback,
      heading: '日间',
      episodes: [...daytimeEpisodes, ...dailyEpisodes.filter(episode => !daytimeIds.has(String(episode.id)))],
    };
  }, [catalog.albums, daytimeEpisodes, today]);
  const { recordings, episodes } = useMemo(() => {
    const ordered = prioritizeCities(selection.episodes, catalog.albums, cities, today);
    if (!liveEpisodes?.length) return { recordings: ordered, episodes: ordered };
    const liveIds = new Set(liveEpisodes.map(episode => String(episode.id)));
    const recordings = ordered.filter(episode => !liveIds.has(String(episode.id)));
    return { recordings, episodes: [...liveEpisodes, ...recordings] };
  }, [selection.episodes, liveEpisodes, catalog.albums, cities, today]);
  const recommendation = recordings[0];
  const liveActive = liveId != null;
  const loading = playbackStatus === 'loading' || playbackStatus === 'buffering';
  const playingRecommendation = Boolean(!liveActive && recommendation && player.currentEpisode?.id === recommendation.id);
  const { visibleAlbums: visibleEpisodes, hasMore, loadMore, sentinelRef } = useVisibleAlbums(episodes, 20, 'home');

  useEffect(() => {
    const handleScroll = () => {
      const next = window.scrollY > 0 && recommendationRef.current.getBoundingClientRect().bottom <= headerRef.current.getBoundingClientRect().bottom;
      setScrolled(previous => previous === next ? previous : next);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, []);

  useLayoutEffect(() => {
    const sync = () => syncIosStatusBar(document, window.matchMedia?.('(prefers-color-scheme: dark)')?.matches === true);
    document.documentElement.dataset.homeTop = String(!scrolled);
    sync();
    return () => {
      delete document.documentElement.dataset.homeTop;
      sync();
    };
  }, [scrolled]);

  const handlePlay = useCallback(item => {
    if (item.playbackMode === 'live') return onPlayLive(item);
    onPlay(item, recordings);
  }, [onPlay, onPlayLive, recordings]);
  const progressFor = episode => {
    const currentPosition = positionSeconds ?? player.positionSeconds;
    if (player.currentEpisode?.id === episode.id && player.durationSeconds > 0) {
      return Math.min((currentPosition / player.durationSeconds) * 100, 100);
    }
    return 0;
  };

  return (
    <div className="screen home-screen">
      <header ref={headerRef} className={`top-bar${scrolled ? ' top-bar-scrolled' : ''}`}>
        <button type="button" className="icon-button" aria-label="全部专辑" onClick={onOpenAlbums}><List size={24} /></button>
        <span className="top-title">NIO Radio</span>
        <div className="top-actions">
          {scrolled && liveActive ? (
            <button type="button" className="continue-button live-stop-button" onClick={onStopLive}>
              <Square size={14} fill="currentColor" aria-hidden="true" />直播中 · 停止
            </button>
          ) : scrolled && player.currentEpisode ? <button type="button" className="continue-button" onClick={onResume}>▶ 继续播放</button> : null}
          <button type="button" className={`icon-button${updatesCount > 0 ? ' has-update' : ''}`} aria-label="专辑收藏" onClick={onOpenFavorites}><Heart size={21} /></button>
        </div>
      </header>
      <CatalogNotice stale={stale} refreshing={refreshing} catalogError={catalogError} onRetry={onRetry} />

      <section ref={recommendationRef} className="recommendation-panel" aria-labelledby="recommendation-title">
        <div className="recommendation-copy">
          <span className="section-kicker">TODAY</span>
          <h1 id="recommendation-title">今日推荐</h1>
          {recommendation ? (
            <>
              <h2>{recommendation.title}</h2>
              <p>{recommendation.albumName || 'NIO Radio'} <span aria-hidden="true">·</span> {formatDuration(recommendation.duration)}</p>
            </>
          ) : <p>今天还没有新的节目</p>}
        </div>
        <Artwork src={recommendation?.albumPic} darkSrc={recommendation?.albumPicDark} alt="" className="recommendation-art" />
        <button type="button" className="primary-button" disabled={!recordings.length} onClick={() => (playingRecommendation ? onTogglePlayback() : onPlayAll(recordings))}>
          {playingRecommendation
            ? loading
              ? <><Loader2 className="player-spinner" size={18} aria-hidden="true" /> 加载中…</>
              : player.isPlaying
                ? <><MorphIcon icon={Pause} reducedMotion="user" size={18} fill="currentColor" aria-hidden="true" /> 暂停</>
                : <><MorphIcon icon={Play} reducedMotion="user" size={18} fill="currentColor" aria-hidden="true" /> 继续播放</>
            : <><MorphIcon icon={Play} reducedMotion="user" size={18} fill="currentColor" aria-hidden="true" /> 全部播放</>}
        </button>
      </section>

      <section className="updates-section" aria-labelledby="updates-title">
        <div className="section-heading-row">
          <h2 id="updates-title">{selection.heading}</h2>
          <span className="section-count">{episodes.length}</span>
        </div>
        {cityOptions.length > 0 && <details className="city-options">
          <summary>城市偏好{cities.length ? ' · ' + cities.length : ''}</summary>
          <div className="list-tools">
            {cityOptions.map(album => <label className="compact-check" key={album.id}>
              <input type="checkbox" checked={cities.includes(album.id)} onChange={() => setCities(ids => ids.includes(album.id) ? ids.filter(id => id !== album.id) : [...ids, album.id])} />
              {album.name.trim().replace(/城市资讯$/, '')}
            </label>)}
          </div>
        </details>}
        {episodes.length ? (
          <>
            <ul className="episode-list">
              {visibleEpisodes.map(episode => {
                const active = (liveId ?? player.currentEpisode?.id) === episode.id;
                return <EpisodeRow key={episode.id} episode={episode} onPlay={handlePlay} active={active} isPlaying={liveId != null ? liveId === episode.id : player.isPlaying} progress={progressFor(episode)} />;
              })}
            </ul>
            {hasMore ? <div ref={sentinelRef} className="load-more-sentinel" aria-hidden="true" /> : null}
            {hasMore && typeof IntersectionObserver !== 'function' ? <button type="button" className="secondary-button load-more-button" onClick={loadMore}>加载更多</button> : null}
          </>
        ) : <div className="empty-state">暂无可播放的节目</div>}
      </section>
    </div>
  );
});
