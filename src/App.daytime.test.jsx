import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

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
import * as iosSupport from './iosSupport';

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

describe('daytime home playlist', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    loadCatalog.mockReset().mockResolvedValue({ catalog, stale: false });
    getDaytimeEpisodes.mockReset();
  });

  afterEach(() => cleanup());

  it('shows a live-only response, plays on request and restores the paused recording when it ends', async () => {
    getDaytimeEpisodes
      .mockResolvedValueOnce({ episodes: [daytimeEpisode], liveEpisodes: [] })
      .mockResolvedValueOnce({ episodes: [], liveEpisodes: [liveEpisode] })
      .mockResolvedValueOnce({ episodes: [], liveEpisodes: [] });
    vi.useFakeTimers();
    try {
      const { container } = render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
      const recording = container.querySelector('audio');
      const pause = vi.spyOn(recording, 'pause');
      await act(() => vi.advanceTimersByTimeAsync(60000));
      const firstRow = container.querySelector('.episode-list .episode-row');
      expect(within(firstRow).getByText('LIVE')).toBeVisible();
      expect(firstRow).toHaveTextContent('特别现场');
      expect(firstRow.querySelector('img')).toHaveAttribute('src', liveEpisode.albumPic);
      expect(firstRow).not.toHaveTextContent('--:--');
      expect(container.querySelector('.section-count')).toHaveTextContent('3');
      expect(pause).not.toHaveBeenCalled();
      fireEvent.click(within(firstRow).getByRole('button'));
      expect(pause).toHaveBeenCalled();
      expect(firstRow).toHaveClass('is-active');
      const player = screen.getByRole('region', { name: '当前播放' });
      expect(player).toHaveTextContent('特别现场');
      expect(player.querySelector('img')).toHaveAttribute('src', liveEpisode.albumPic);
      expect(within(player).queryByRole('slider')).toBeNull();
      expect(player.querySelector('audio')).toHaveAttribute('src', liveEpisode.audioUrl);
      expect(JSON.stringify(localStorage)).not.toContain(liveEpisode.audioUrl);
      await act(() => vi.advanceTimersByTimeAsync(60000));
      expect(screen.queryByText('LIVE')).toBeNull();
      expect(container.querySelector('.section-count')).toHaveTextContent('2');
      expect(screen.getByRole('region', { name: '当前播放' })).toHaveTextContent('日间节目');
      expect(screen.getByRole('button', { name: '播放' })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses the non-empty daytime list for the home queue', async () => {
    getDaytimeEpisodes.mockResolvedValue({
      episodes: [daytimeEpisode],
      date: '2026-08-27',
      schemeId: 149,
      clockId: 1,
    });
    const apply = vi.spyOn(iosSupport, 'applyEpisodeToAudio');

    const { container } = render(<App />);

    await waitFor(() => expect(screen.getAllByText('日间节目').length).toBeGreaterThan(0));
    expect(screen.getByText('目录节目')).toBeInTheDocument();
    expect([...container.querySelectorAll('.episode-row')].map(row => row.dataset.episodeId)).toEqual(['2', '1']);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));

    expect(apply).toHaveBeenCalledWith(
      expect.any(HTMLAudioElement),
      expect.objectContaining({ id: daytimeEpisode.id, title: daytimeEpisode.title }),
      expect.objectContaining({ play: true }),
    );
    expect(getDaytimeEpisodes).toHaveBeenCalledTimes(1);
    apply.mockRestore();
  });

  it('falls back to the catalog when the daytime request fails', async () => {
    getDaytimeEpisodes.mockRejectedValue(new Error('offline'));

    render(<App />);

    await waitFor(() => expect(screen.getAllByText('目录节目').length).toBeGreaterThan(0));
    expect(screen.queryByText('日间节目')).not.toBeInTheDocument();
  });

  it('falls back to the catalog when the daytime list is empty', async () => {
    getDaytimeEpisodes.mockResolvedValue({ episodes: [], date: '2026-08-27', schemeId: 149, clockId: 1 });

    render(<App />);

    await waitFor(() => expect(screen.getAllByText('目录节目').length).toBeGreaterThan(0));
    expect(screen.queryByText('日间节目')).not.toBeInTheDocument();
  });

  it('keeps loaded rows and focus when a refresh returns identical daytime content', async () => {
    const episodes = Array.from({ length: 25 }, (_, index) => ({ ...daytimeEpisode, id: index + 10, title: `日间节目${index + 1}` }));
    getDaytimeEpisodes.mockImplementation(() => Promise.resolve({ episodes: episodes.map(item => ({ ...item })), liveEpisodes: [] }));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    try {
      const { container } = render(<App />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(container.querySelectorAll('.episode-row')).toHaveLength(20);
      fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
      expect(container.querySelectorAll('.episode-row')).toHaveLength(26);

      const target = container.querySelectorAll('.episode-main')[21];
      target.focus();
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 900 });

      await act(() => vi.advanceTimersByTimeAsync(60000));
      document.dispatchEvent(new Event('visibilitychange'));
      await act(() => vi.advanceTimersByTimeAsync(0));

      expect(getDaytimeEpisodes.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(container.querySelectorAll('.episode-row')).toHaveLength(26);
      expect(document.activeElement).toBe(target);
      expect(window.scrollY).toBe(900);
    } finally {
      vi.useRealTimers();
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    }
  });

  it('keeps the daytime list when a later refresh fails', async () => {
    const now = Date.now();
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(now);
    getDaytimeEpisodes
      .mockResolvedValueOnce({
        episodes: [daytimeEpisode],
        date: '2026-08-27',
        schemeId: 149,
        clockId: 1,
      })
      .mockRejectedValueOnce(new Error('offline'));
    try {
      render(<App />);
      await waitFor(() => expect(screen.getAllByText('日间节目').length).toBeGreaterThan(0));
      dateNow.mockReturnValue(now + 5 * 60 * 1000 + 1);
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(getDaytimeEpisodes).toHaveBeenCalledTimes(2));
      expect(screen.getAllByText('日间节目').length).toBeGreaterThan(0);
    } finally {
      dateNow.mockRestore();
    }
  });
});
