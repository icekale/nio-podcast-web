import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useVisibleAlbums } from './useVisibleAlbums';

describe('useVisibleAlbums', () => {
  it('pages by the given size', () => {
    const albums = Array.from({ length: 25 }, (_, index) => index);
    const { result } = renderHook(() => useVisibleAlbums(albums, 20));
    expect(result.current.visibleAlbums).toHaveLength(20);
    expect(result.current.hasMore).toBe(true);
    act(() => result.current.loadMore());
    expect(result.current.visibleAlbums).toHaveLength(25);
    expect(result.current.hasMore).toBe(false);
  });

  it('defaults to 100 items', () => {
    const albums = Array.from({ length: 101 }, (_, index) => index);
    const { result } = renderHook(() => useVisibleAlbums(albums));
    expect(result.current.visibleAlbums).toHaveLength(100);
    expect(result.current.hasMore).toBe(true);
  });

  it('keeps the loaded count when a new array holds the same list', () => {
    const albums = Array.from({ length: 150 }, (_, index) => ({ id: index }));
    const { result, rerender } = renderHook(({ items }) => useVisibleAlbums(items, 20, 'category:car'), { initialProps: { items: albums } });
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    expect(result.current.visibleAlbums).toHaveLength(80);

    rerender({ items: albums.map(album => ({ ...album })) });

    expect(result.current.visibleAlbums).toHaveLength(80);
    expect(result.current.hasMore).toBe(true);
  });

  it('clamps the visible count when the list shrinks', () => {
    const albums = Array.from({ length: 30 }, (_, index) => ({ id: index }));
    const { result, rerender } = renderHook(({ items }) => useVisibleAlbums(items, 20, 'home'), { initialProps: { items: albums } });
    act(() => result.current.loadMore());
    expect(result.current.visibleAlbums).toHaveLength(30);

    rerender({ items: albums.slice(0, 12) });

    expect(result.current.visibleAlbums).toHaveLength(12);
    expect(result.current.hasMore).toBe(false);
  });

  it('resets the loaded count when the explicit reset key changes', () => {
    const first = Array.from({ length: 150 }, (_, index) => ({ id: index }));
    const second = Array.from({ length: 150 }, (_, index) => ({ id: index + 1000 }));
    const { result, rerender } = renderHook(({ items, resetKey }) => useVisibleAlbums(items, 20, resetKey), { initialProps: { items: first, resetKey: 'category:car' } });
    act(() => result.current.loadMore());
    expect(result.current.visibleAlbums).toHaveLength(40);

    rerender({ items: second, resetKey: 'category:news' });

    expect(result.current.visibleAlbums).toHaveLength(20);
    expect(result.current.visibleAlbums[0].id).toBe(1000);
  });
});
