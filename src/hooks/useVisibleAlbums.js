import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const ALBUM_PAGE_SIZE = 100;

export function useLoadMoreOnView(enabled, onLoadMore, resetKey) {
  const sentinelRef = useRef(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!enabled || !node || typeof IntersectionObserver !== 'function') return undefined;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) onLoadMore();
    }, { rootMargin: '240px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, onLoadMore, resetKey]);
  return sentinelRef;
}

export function useVisibleAlbums(albums, pageSize = ALBUM_PAGE_SIZE, resetKey = '') {
  const [pagination, setPagination] = useState({ resetKey, pageSize, count: pageSize });
  if (pagination.resetKey !== resetKey || pagination.pageSize !== pageSize) {
    setPagination({ resetKey, pageSize, count: pageSize });
  }
  const currentCount = pagination.resetKey === resetKey && pagination.pageSize === pageSize
    ? pagination.count
    : pageSize;
  const visibleCount = Math.min(currentCount, albums.length);
  const hasMore = visibleCount < albums.length;
  const loadMore = useCallback(() => {
    setPagination(previous => {
      const base = previous.resetKey === resetKey && previous.pageSize === pageSize ? previous.count : pageSize;
      return { resetKey, pageSize, count: Math.min(base + pageSize, albums.length) };
    });
  }, [albums.length, pageSize, resetKey]);
  const visibleAlbums = useMemo(() => albums.slice(0, visibleCount), [albums, visibleCount]);
  const sentinelRef = useLoadMoreOnView(hasMore, loadMore, visibleCount);
  return {
    visibleAlbums,
    hasMore,
    loadMore,
    sentinelRef,
  };
}
