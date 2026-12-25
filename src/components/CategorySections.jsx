import { memo, useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { groupAlbumsByCategory, sortAlbumsForDirectory } from '../catalog';
import { AlbumResults } from './AlbumResults';
import { sameArrayItems } from '../hooks/useStableArray';

const SECTION_LIMIT = 12;
const REST_LIMIT = 12;

const baseGroupCache = new WeakMap();
const favoriteSortCache = new WeakMap();
const lastSortedCache = new WeakMap();
const sliceCache = new WeakMap();

function baseGroups(albums) {
  let cached = baseGroupCache.get(albums);
  if (!cached) {
    cached = groupAlbumsByCategory(albums);
    baseGroupCache.set(albums, cached);
  }
  return cached;
}

function sortedForFavorites(albums, favoriteIds = []) {
  const albumIds = new Set(albums.map(album => Number(album.id)));
  const relevant = favoriteIds.map(Number).filter(id => albumIds.has(id));
  if (!relevant.length) return albums;
  const key = relevant.join(',');
  let byKey = favoriteSortCache.get(albums);
  if (!byKey) {
    byKey = new Map();
    favoriteSortCache.set(albums, byKey);
  }
  if (!byKey.has(key)) {
    const sorted = sortAlbumsForDirectory(albums, relevant);
    const previous = lastSortedCache.get(albums);
    const stable = sameArrayItems(albums, sorted)
      ? albums
      : (previous && sameArrayItems(previous, sorted) ? previous : sorted);
    lastSortedCache.set(albums, stable);
    byKey.set(key, stable);
  }
  return byKey.get(key);
}

function limitedAlbums(albums, limit) {
  if (albums.length <= limit) return albums;
  let byLimit = sliceCache.get(albums);
  if (!byLimit) {
    byLimit = new Map();
    sliceCache.set(albums, byLimit);
  }
  if (!byLimit.has(limit)) byLimit.set(limit, albums.slice(0, limit));
  return byLimit.get(limit);
}

export const CategorySections = memo(function CategorySections({ albums, onOpenAlbum, favoriteIds = [], onToggleFavorite }) {
  const [expandedCategory, setExpandedCategory] = useState(null);
  const [expandedRest, setExpandedRest] = useState(false);
  const { groups, rest } = useMemo(() => {
    const base = baseGroups(albums);
    return {
      groups: base.groups.map(group => ({ ...group, albums: sortedForFavorites(group.albums, favoriteIds) })),
      rest: sortedForFavorites(base.rest, favoriteIds),
    };
  }, [albums, favoriteIds]);

  return (
    <>
      {groups.map(group => (
        <section key={group.id} className="category-section" aria-labelledby={`category-${group.id}`}>
          <button
            type="button"
            className="category-heading"
            id={`category-${group.id}`}
            aria-expanded={expandedCategory === group.id}
            onClick={() => setExpandedCategory(expandedCategory === group.id ? null : group.id)}
          >
            <span className="category-label">{group.label}</span>
            <span className="category-count">{group.albums.length}</span>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
          <AlbumResults
            albums={expandedCategory === group.id ? group.albums : limitedAlbums(group.albums, SECTION_LIMIT)}
            resetKey={`category:${group.id}`}
            onOpenAlbum={onOpenAlbum}
            grid
            favoriteIds={favoriteIds}
            onToggleFavorite={onToggleFavorite}
          />
        </section>
      ))}
      {rest.length ? (
        <section className="category-section" aria-labelledby="category-more">
          <button
            type="button"
            className="category-heading"
            id="category-more"
            aria-expanded={expandedRest}
            onClick={() => setExpandedRest(previous => !previous)}
          >
            <span className="category-label">更多专辑</span>
            <span className="category-count">{rest.length}</span>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
          <AlbumResults albums={expandedRest ? rest : limitedAlbums(rest, REST_LIMIT)} resetKey="category:rest" onOpenAlbum={onOpenAlbum} grid favoriteIds={favoriteIds} onToggleFavorite={onToggleFavorite} />
        </section>
      ) : null}
    </>
  );
});
