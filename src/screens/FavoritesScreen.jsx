import { memo, useContext, useMemo } from 'react';
import { ArrowLeft, Heart } from 'lucide-react';
import { EpisodeLibrary } from '../episodeLibrary';
import { EpisodeRow } from '../components/EpisodeRow';
import { AlbumResults } from '../components/AlbumResults';
import { CatalogNotice } from '../components/CatalogNotice';

export const FavoritesScreen = memo(function FavoritesScreen({ catalog, onPlay, favoriteIds, updatedAlbums = [], onToggleFavorite, onOpenAlbum, onBack, onBrowse, stale = false, refreshing = false, catalogError = null, onRetry }) {
  const saved = useContext(EpisodeLibrary)?.favorites ?? [];
  const favorites = useMemo(() => {
    const byId = new Map(catalog.albums.map(album => [Number(album.id), album]));
    return favoriteIds.map(Number).filter(id => byId.has(id)).map(id => byId.get(id));
  }, [catalog.albums, favoriteIds]);
  return (
    <div className="screen favorites-screen">
      <header className="top-bar">
        <button type="button" className="icon-button" aria-label="返回主页" onClick={onBack}><ArrowLeft size={25} /></button>
        <span className="top-title">专辑收藏</span>
        <span className="icon-button-spacer" />
      </header>
      <CatalogNotice stale={stale} refreshing={refreshing} catalogError={catalogError} onRetry={onRetry} />
      <section className="search-results" aria-labelledby="favorites-title">
        <div className="section-heading-row"><h1 id="favorites-title">专辑收藏</h1><span className="section-count">{favorites.length}</span></div>
        {saved.length > 0 && <section className="favorites-updates" aria-label="单集收藏">
          <div className="section-heading-row"><h2>单集收藏</h2><span className="section-count">{saved.length}</span></div>
          <ul className="episode-list">{saved.map(item => <EpisodeRow key={item.id} episode={item} onPlay={episode => onPlay(episode, saved)} />)}</ul>
        </section>}
        {updatedAlbums.length ? (
          <section className="favorites-updates" aria-labelledby="favorites-updates-title">
            <div className="section-heading-row"><h2 id="favorites-updates-title">有更新</h2><span className="section-count">{updatedAlbums.length}</span></div>
            <AlbumResults albums={updatedAlbums} resetKey="favorites-updates" onOpenAlbum={onOpenAlbum} grid favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} />
          </section>
        ) : null}
        {favorites.length ? <AlbumResults albums={favorites} resetKey="favorites" onOpenAlbum={onOpenAlbum} grid favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} /> : (
          <div className="favorites-empty">
            <Heart size={32} aria-hidden="true" />
            <h2>还没有收藏专辑</h2>
            <p>在「全部专辑」里点击专辑标题右侧的 ☆ 即可订阅，之后这里会显示有更新的专辑。</p>
            <button type="button" className="secondary-button" onClick={onBrowse}>去全部专辑看看</button>
          </div>
        )}
      </section>
    </div>
  );
});
