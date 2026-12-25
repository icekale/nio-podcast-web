import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({ getEpisodes: vi.fn(), getDaytimeEpisodes: vi.fn() }));

import { getEpisodes } from './api';
import App from './App';
import { ALBUM_SEEN_STORAGE_KEY } from './albumSeen';
import { FAVORITE_ALBUMS_STORAGE_KEY } from './favoriteAlbums';
import { LATER_PLAYBACK_STORAGE_KEY } from './laterPlayback';
import { PLAYER_STORAGE_KEY, createPlayerState, serializePlayerState } from './playerState';

const episode = (id, title = `节目${id}`, extra = {}) => ({
  id,
  title,
  albumId: 1,
  albumName: 'NIO 精选',
  albumPic: '',
  albumDesc: '',
  host: 'NIO Radio',
  duration: 60000,
  onlineTime: Date.now() - id * 1000,
  audioUrl: `https://cdn.example/${id}.aac`,
  ...extra,
});

const catalog = {
  generatedAt: Date.now(),
  albums: [
    { id: 1, name: 'NIO 精选', description: '精选内容', imageUrl: '', episodeCount: 2, latestEpisode: episode(1, '第一集') },
    { id: 2, name: '另一张专辑', description: '更多内容', imageUrl: '', episodeCount: 1, latestEpisode: episode(2, '第二集') },
    { id: 3, name: '第三张专辑', description: '第三内容', imageUrl: '', episodeCount: 1, latestEpisode: episode(3, '第三集') },
  ],
};

function dispatchStorage(key, newValue) {
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  });
}

function storedIds(key) {
  return JSON.parse(window.localStorage.getItem(key) || '[]').map(item => (typeof item === 'object' ? item.id : item));
}

describe('cross-tab storage sync', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    window.sessionStorage.clear();
    getEpisodes.mockReset();
  });

  afterEach(cleanup);

  it('keeps both albums when two tabs favorite different albums', async () => {
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部专辑' }));
    await screen.findByRole('heading', { name: '全部专辑' });

    // Another tab already saved album 2 while this tab still had an empty in-memory list.
    window.localStorage.setItem(FAVORITE_ALBUMS_STORAGE_KEY, JSON.stringify([2]));
    fireEvent.click(screen.getByRole('button', { name: '收藏 NIO 精选' }));

    expect(storedIds(FAVORITE_ALBUMS_STORAGE_KEY)).toEqual([1, 2]);
    expect(screen.getByRole('button', { name: '取消收藏 NIO 精选' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '取消收藏 另一张专辑' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('syncs favorites written by another tab through a storage event', async () => {
    window.localStorage.setItem(FAVORITE_ALBUMS_STORAGE_KEY, JSON.stringify([1]));
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部专辑' }));
    await screen.findByRole('heading', { name: '全部专辑' });
    expect(screen.getByRole('button', { name: '取消收藏 NIO 精选' })).toHaveAttribute('aria-pressed', 'true');

    window.localStorage.setItem(FAVORITE_ALBUMS_STORAGE_KEY, JSON.stringify([3]));
    dispatchStorage(FAVORITE_ALBUMS_STORAGE_KEY, JSON.stringify([3]));

    expect(screen.getByRole('button', { name: '取消收藏 第三张专辑' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '收藏 NIO 精选' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('merges later queue writes against the latest storage', async () => {
    window.localStorage.setItem(LATER_PLAYBACK_STORAGE_KEY, JSON.stringify([episode(1, '第一集')]));
    getEpisodes.mockResolvedValue({ episodes: [episode(4, '待添加节目')], hasMore: false });
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    fireEvent.click(await screen.findByRole('button', { name: '打开播放列表' }));
    const dialog = screen.getByRole('dialog', { name: '播放列表' });
    fireEvent.click(within(dialog).getByRole('tab', { name: '稍后播放' }));

    // Another tab added episode 2 while this tab was open.
    window.localStorage.setItem(LATER_PLAYBACK_STORAGE_KEY, JSON.stringify([episode(1, '第一集'), episode(2, '第二集')]));

    fireEvent.click(within(dialog).getByRole('button', { name: '添加节目' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '选择专辑 NIO 精选' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: '添加 待添加节目 到稍后播放' }));

    expect(storedIds(LATER_PLAYBACK_STORAGE_KEY)).toEqual([1, 2, 4]);
    fireEvent.click(within(dialog).getByRole('button', { name: '返回稍后播放' }));
    expect(within(dialog).getByText('第一集')).toBeInTheDocument();
    expect(within(dialog).getByText('第二集')).toBeInTheDocument();
    expect(within(dialog).getByText('待添加节目')).toBeInTheDocument();
  });

  it('syncs later playback changes from another tab', async () => {
    window.localStorage.setItem(LATER_PLAYBACK_STORAGE_KEY, JSON.stringify([episode(1, '第一集')]));
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    fireEvent.click(await screen.findByRole('button', { name: '打开播放列表' }));
    const dialog = screen.getByRole('dialog', { name: '播放列表' });
    fireEvent.click(within(dialog).getByRole('tab', { name: '稍后播放' }));
    expect(within(dialog).queryByText('第二集')).not.toBeInTheDocument();

    const next = JSON.stringify([episode(1, '第一集'), episode(2, '第二集')]);
    window.localStorage.setItem(LATER_PLAYBACK_STORAGE_KEY, next);
    dispatchStorage(LATER_PLAYBACK_STORAGE_KEY, next);

    expect(within(dialog).getByText('第二集')).toBeInTheDocument();
  });

  it('syncs the album seen watermark from another tab', async () => {
    const now = Date.now();
    window.localStorage.setItem(FAVORITE_ALBUMS_STORAGE_KEY, JSON.stringify([1]));
    window.localStorage.setItem(ALBUM_SEEN_STORAGE_KEY, String(now - 60 * 60 * 1000));
    render(<App initialCatalog={catalog} />);
    await screen.findByText('今日推荐');
    expect(document.querySelector('.has-update')).not.toBeNull();

    const seenAt = now + 60 * 1000;
    window.localStorage.setItem(ALBUM_SEEN_STORAGE_KEY, String(seenAt));
    dispatchStorage(ALBUM_SEEN_STORAGE_KEY, String(seenAt));

    await waitFor(() => expect(document.querySelector('.has-update')).toBeNull());
  });

  it('ignores a stale player save when another tab has newer state', async () => {
    const older = { ...createPlayerState(), currentEpisode: episode(1, '第一集'), queue: [episode(1, '第一集')], queueIndex: 0, updatedAt: 1000 };
    window.localStorage.setItem(PLAYER_STORAGE_KEY, serializePlayerState(older));
    render(<App initialCatalog={catalog} />);
    await waitFor(() => expect(document.querySelector('audio').getAttribute('src')).toBe(older.currentEpisode.audioUrl));

    const newer = { ...createPlayerState(), currentEpisode: episode(2, '第二集'), queue: [episode(2, '第二集')], queueIndex: 0, updatedAt: 2000 };
    const newerRaw = serializePlayerState(newer);
    window.localStorage.setItem(PLAYER_STORAGE_KEY, newerRaw);

    window.dispatchEvent(new Event('pagehide'));
    fireEvent.timeUpdate(document.querySelector('audio'));

    expect(window.localStorage.getItem(PLAYER_STORAGE_KEY)).toBe(newerRaw);
  });

  it('syncs player state from another tab and does not overwrite it', async () => {
    const older = { ...createPlayerState(), currentEpisode: episode(1, '第一集'), queue: [episode(1, '第一集')], queueIndex: 0, updatedAt: 1000 };
    window.localStorage.setItem(PLAYER_STORAGE_KEY, serializePlayerState(older));
    render(<App initialCatalog={catalog} />);
    await screen.findByRole('region', { name: '当前播放' });

    const newer = { ...createPlayerState(), currentEpisode: episode(2, '第二集'), queue: [episode(2, '第二集')], queueIndex: 0, updatedAt: 2000 };
    const newerRaw = serializePlayerState(newer);
    window.localStorage.setItem(PLAYER_STORAGE_KEY, newerRaw);
    dispatchStorage(PLAYER_STORAGE_KEY, newerRaw);

    await waitFor(() => expect(screen.getByRole('region', { name: '当前播放' })).toHaveTextContent('第二集'));
    await waitFor(() => expect(document.querySelector('audio').getAttribute('src')).toBe(newer.currentEpisode.audioUrl));
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.getItem(PLAYER_STORAGE_KEY)).toBe(newerRaw);
  });
});
