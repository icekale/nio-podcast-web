import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Search, X } from 'lucide-react';
import { sortAlbumsForDirectory } from '../catalog';
import { AlbumResults } from '../components/AlbumResults';
import { CatalogNotice } from '../components/CatalogNotice';
import { CategorySections } from '../components/CategorySections';
import { EpisodeRow } from '../components/EpisodeRow';
import { useEpisodeIndex } from '../hooks/useEpisodeIndex';
import { useVisibleAlbums } from '../hooks/useVisibleAlbums';
import { useStableArray } from '../hooks/useStableArray';

function EpisodeResults({ albums, query, onPlay }) {
  const { items, error, retry } = useEpisodeIndex(albums);
  const matches = useMemo(() => {
    if (!items) return [];
    if (!query) return items;
    return items.filter(item => [item.title, item.albumName, item.host].some(value => value?.toLowerCase().includes(query)));
  }, [items, query]);
  const { visibleAlbums: visible, hasMore, loadMore } = useVisibleAlbums(matches, 30, query);
  if (error) return <div className="inline-error" role="alert">节目索引加载失败<button onClick={retry}>重试</button></div>;
  if (!items && albums.length) return <div className="loading-state" role="status">正在加载节目索引…</div>;
  return <>
    <div className="section-heading-row"><h1>全部节目</h1><span className="section-count" aria-live="polite">{matches.length}</span></div>
    <ul className="episode-list">{visible.map(item => <EpisodeRow key={item.id} episode={item} onPlay={episode => onPlay(episode, visible)} />)}</ul>
    {hasMore && <button className="secondary-button load-more-button" onClick={loadMore}>加载更多</button>}
    {!matches.length && <div className="empty-state">没有找到匹配的节目</div>}
  </>;
}

export const SearchScreen = memo(function SearchScreen({ catalog, episodes = false, onPlay, searchQuery = '', onBack, onQueryChange, onOpenAlbum, pinnedFirst = false, favoriteIds, onToggleFavorite, stale = false, refreshing = false, catalogError = null, onRetry }) {
  const [debouncedQuery, setDebouncedQuery] = useState(searchQuery);
  const inputRef = useRef(null);
  const normalizedQuery = debouncedQuery.trim().toLowerCase();
  const searching = normalizedQuery.length > 0;
  const clearQuery = useCallback(() => {
    onQueryChange('');
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [onQueryChange]);
  const filtered = useMemo(() => {
    if (!searching) return [];
    return catalog.albums.filter(album => `${album.name} ${album.description} ${album.host}`.toLowerCase().includes(normalizedQuery));
  }, [catalog.albums, normalizedQuery, searching]);
  const ordered = useMemo(() => (pinnedFirst && filtered.length ? sortAlbumsForDirectory(filtered, favoriteIds) : filtered), [favoriteIds, filtered, pinnedFirst]);
  const results = useStableArray(ordered);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery), 120);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)')?.matches) inputRef.current?.focus();
  }, []);

  return (
    <div className="screen search-screen">
      <header className="top-bar">
        <button type="button" className="icon-button" aria-label="返回" onClick={onBack}><ArrowLeft size={25} /></button>
        <div className="search-field-wrap"><Search size={18} aria-hidden="true" /><input ref={inputRef} type="search" value={searchQuery} onChange={event => onQueryChange(event.target.value)} aria-label={episodes ? '搜索节目' : '搜索专辑'} placeholder={episodes ? '搜索节目' : '搜索专辑'} /></div>
        {searchQuery ? <button type="button" className="icon-button" aria-label="清空搜索" onClick={clearQuery}><X size={20} /></button> : <span className="icon-button-spacer" />}
      </header>
      <CatalogNotice stale={stale} refreshing={refreshing} catalogError={catalogError} onRetry={onRetry} />
      <section className="search-results">
        <div className="mode-switch" role="group" aria-label="搜索范围">
          <button aria-pressed={!episodes} onClick={() => onQueryChange(searchQuery, false)}>专辑</button>
          <button aria-pressed={episodes} onClick={() => onQueryChange(searchQuery, true)}>节目</button>
        </div>
        {episodes ? <EpisodeResults albums={catalog.albums} query={normalizedQuery} onPlay={onPlay} /> : <>
        <div className="section-heading-row"><h1>全部专辑</h1><span key={searching ? filtered.length : catalog.albums.length} className="section-count" aria-live="polite">{searching ? filtered.length : catalog.albums.length}</span></div>
        {searching ? (
          <>
            <AlbumResults albums={results} resetKey={`search:${normalizedQuery}`} onOpenAlbum={onOpenAlbum} grid favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} />
            {!filtered.length ? <div className="empty-state">没有找到匹配的专辑</div> : null}
          </>
        ) : (
          <CategorySections albums={catalog.albums} onOpenAlbum={onOpenAlbum} favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} />
        )}
        </>}
      </section>
    </div>
  );
});
