import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('./catalog', async importOriginal => ({
  ...(await importOriginal()),
  loadCatalog: vi.fn(),
}));

vi.mock('./api', async importOriginal => ({
  ...(await importOriginal()),
  getDaytimeEpisodes: vi.fn(),
}));

import App from './App';
import { getDaytimeEpisodes } from './api';
import { loadCatalog } from './catalog';

const catalogEpisode = {
  id: 1,
  title: '目录节目',
  albumId: 1,
  albumName: '目录专辑',
  albumPic: 'https://cdn.example/catalog.jpg',
  duration: 60000,
  onlineTime: Date.now(),
  audioUrl: 'https://cdn.example/catalog.aac',
};

const catalog = {
  generatedAt: Date.now(),
  albums: [{
    id: 1,
    name: '目录专辑',
    description: '目录内容',
    imageUrl: 'https://cdn.example/catalog.jpg',
    episodeCount: 1,
    latestEpisode: catalogEpisode,
  }],
};

const daytimeEpisode = {
  id: 2,
  title: '日间节目',
  albumId: 2,
  albumName: '日间专辑',
  albumPic: 'https://cdn.example/daytime.jpg',
  duration: 120000,
  onlineTime: Date.now(),
  audioUrl: 'https://cdn.example/daytime.aac',
};

const liveEpisode = {
  id: 3,
  title: '特别现场',
  albumPic: 'https://cdn.example/live-cover.jpg',
  playbackMode: 'live',
  audioUrl: 'https://cdn.example/live.m3u8',
};

const liveRegion = container => container.querySelector('.sr-only[role="status"]');

describe('live playback and the home top bar', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    loadCatalog.mockReset().mockResolvedValue({ catalog, stale: false });
    getDaytimeEpisodes.mockReset().mockResolvedValue({ episodes: [daytimeEpisode], liveEpisodes: [liveEpisode] });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const findLiveRow = async container => {
    await waitFor(() => expect(screen.getAllByText('特别现场').length).toBeGreaterThan(0));
    return [...container.querySelectorAll('.episode-row')].find(row => row.textContent.includes('特别现场'));
  };

  it('shows an explicit live stop action instead of continue in the scrolled top bar', async () => {
    const { container } = render(<App />);
    await waitFor(() => expect(screen.getAllByText('日间节目').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    expect(container.querySelector('audio')).toHaveAttribute('src', daytimeEpisode.audioUrl);

    const liveRow = await findLiveRow(container);
    fireEvent.click(within(liveRow).getByRole('button'));
    expect(screen.getByRole('region', { name: '当前播放' })).toHaveTextContent('特别现场');

    Object.defineProperty(window, 'scrollY', { configurable: true, value: 300 });
    fireEvent.scroll(window);

    const topBar = within(container.querySelector('.top-bar'));
    expect(topBar.queryByRole('button', { name: /继续播放/ })).not.toBeInTheDocument();
    const stop = topBar.getByRole('button', { name: '直播中 · 停止' });
    expect(screen.getByRole('region', { name: '当前播放' })).toHaveTextContent('特别现场');

    fireEvent.click(stop);

    await waitFor(() => expect(screen.getByRole('region', { name: '当前播放' })).toHaveTextContent('日间节目'));
    expect(within(screen.getByRole('region', { name: '当前播放' })).getByRole('button', { name: '播放' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '停止直播' })).not.toBeInTheDocument();
    expect(liveRow).not.toHaveClass('is-active');
    expect(container.querySelector('.top-bar').querySelector('.live-stop-button')).not.toBeInTheDocument();
  });

  it('announces live start and stop', async () => {
    const { container } = render(<App />);
    const region = liveRegion(container);
    const liveRow = await findLiveRow(container);

    fireEvent.click(within(liveRow).getByRole('button'));
    await waitFor(() => expect(region).toHaveTextContent('正在播放直播：特别现场'), { timeout: 1500 });

    fireEvent.click(screen.getByRole('button', { name: '停止直播' }));
    await waitFor(() => expect(region).toHaveTextContent('已停止直播'), { timeout: 1500 });
  });
});
