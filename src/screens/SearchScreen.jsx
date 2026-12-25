import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Search, X } from 'lucide-react';
import { sortAlbumsForDirectory } from '../catalog';
import { AlbumResults } from '../components/AlbumResults';
import { CatalogNotice } from '../components/CatalogNotice';
import { CategorySections } from '../components/CategorySections';
import { useStableArray } from '../hooks/useStableArray';

export const SearchScreen = memo(function SearchScreen({ catalog, searchQuery = '', onBack, onQueryChange, onOpenAlbum, pinnedFirst = false, favoriteIds, onToggleFavorite, stale = false, refreshing = false, catalogError = null, onRetry }) {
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
        <div className="search-field-wrap"><Search size={18} aria-hidden="true" /><input ref={inputRef} type="search" value={searchQuery} onChange={event => onQueryChange(event.target.value)} aria-label="搜索专辑" placeholder="搜索专辑" /></div>
        {searchQuery ? <button type="button" className="icon-button" aria-label="清空搜索" onClick={clearQuery}><X size={20} /></button> : <span className="icon-button-spacer" />}
      </header>
      <CatalogNotice stale={stale} refreshing={refreshing} catalogError={catalogError} onRetry={onRetry} />
      <section className="search-results">
        <div className="section-heading-row"><h1>全部专辑</h1><span key={searching ? filtered.length : catalog.albums.length} className="section-count" aria-live="polite">{searching ? filtered.length : catalog.albums.length}</span></div>
        {searching ? (
          <>
            <AlbumResults albums={results} resetKey={`search:${normalizedQuery}`} onOpenAlbum={onOpenAlbum} grid favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} />
            {!filtered.length ? <div className="empty-state">没有找到匹配的专辑</div> : null}
          </>
        ) : (
          <CategorySections albums={catalog.albums} onOpenAlbum={onOpenAlbum} favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} />
        )}
      </section>
    </div>
  );
});
