import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Pause, Play } from 'lucide';
import { canonicalD } from 'morphicons/dom';
import { HomeScreen } from './HomeScreen';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const episode = {
  id: 1,
  title: '第一集',
  albumId: 1,
  albumName: 'NIO 精选',
  albumPic: '',
  duration: 60000,
  onlineTime: Date.now(),
  audioUrl: 'https://cdn.example/1.aac',
};

const catalog = {
  generatedAt: Date.now(),
  albums: [{
    id: 1,
    name: 'NIO 精选',
    description: '精选内容',
    imageUrl: '',
    episodeCount: 1,
    latestEpisode: episode,
  }],
};

const player = isPlaying => ({
  currentEpisode: episode,
  isPlaying,
  queue: [episode],
  queueIndex: 0,
  positionSeconds: 0,
  durationSeconds: 60,
});

const callbacks = {
  onRetry: () => {},
  onPlay: () => {},
  onPlayAll: () => {},
  onResume: () => {},
  onTogglePlayback: () => {},
  onSearch: () => {},
  onOpenAlbums: () => {},
};

describe('HomeScreen playback control', () => {
  it('remembers commute choices and replaces a different queue starting with the same item', () => {
    const onPlayAll = vi.fn();
    const props = { ...callbacks, catalog, onPlayAll, player: { ...player(true), queue: [episode, { id: 2 }] } };
    try {
      const { unmount } = render(<HomeScreen {...props} />);
      fireEvent.click(screen.getByText('我的电台'));
      fireEvent.change(screen.getByLabelText('通勤时长'), { target: { value: '15' } });
      fireEvent.click(screen.getByText('全部播放'));
      expect(onPlayAll).toHaveBeenCalledWith([episode]);
      unmount();
      render(<HomeScreen {...props} />);
      expect(screen.getByLabelText('通勤时长')).toHaveValue('15');
    } finally { localStorage.removeItem('nio_radio_v1'); }
  });

  it('keeps the brand title and syncs theme color across scroll and unmount', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    vi.stubGlobal('scrollY', 0);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { container, unmount } = render(<HomeScreen {...callbacks} catalog={catalog} player={player(false)} />);
    const panel = container.querySelector('.recommendation-panel');
    const header = container.querySelector('.top-bar');
    panel.getBoundingClientRect = () => ({ bottom: 400 });
    header.getBoundingClientRect = () => ({ bottom: 56 });
    expect(meta.content).toBe('#e7f7f7');
    vi.stubGlobal('scrollY', 200);
    fireEvent.scroll(window);
    expect(meta.content).toBe('#e7f7f7');
    panel.getBoundingClientRect = () => ({ bottom: 55 });
    fireEvent.scroll(window);
    expect(meta.content).toBe('#ffffff');
    expect(header.querySelector('.top-title')).toHaveTextContent('NIO Radio');
    vi.stubGlobal('scrollY', 0);
    fireEvent.scroll(window);
    expect(meta.content).toBe('#e7f7f7');
    unmount();
    expect(meta.content).toBe('#ffffff');
    expect(document.documentElement.dataset.homeTop).toBeUndefined();
    meta.remove();
  });
  it('keeps the current icon as the first frame of a play-pause morph', () => {
    const { container, rerender } = render(<HomeScreen {...callbacks} catalog={catalog} player={player(false)} />);
    const iconPath = () => container.querySelector('.primary-button path')?.getAttribute('d');
    const playPath = iconPath();

    rerender(<HomeScreen {...callbacks} catalog={catalog} player={player(true)} />);

    expect(screen.getByRole('button', { name: '暂停' })).toBeInTheDocument();
    expect(playPath).toBe(canonicalD(Play));
    expect(iconPath()).toBe(playPath);
  });

  it('settles on the pause icon after a play-pause morph', async () => {
    const { container, rerender } = render(<HomeScreen {...callbacks} catalog={catalog} player={player(false)} />);
    const iconPath = () => container.querySelector('.primary-button path')?.getAttribute('d');

    rerender(<HomeScreen {...callbacks} catalog={catalog} player={player(true)} />);

    await waitFor(() => expect(iconPath()).toBe(canonicalD(Pause)));
  });

  it('puts catalog daily updates after daytime entries without duplicates', () => {
    const catalogWithUpdates = {
      generatedAt: Date.now(),
      albums: [
        { id: 1, name: '专辑一', latestEpisode: { ...episode, id: 1, title: '每日一' } },
        { id: 2, name: '专辑二', latestEpisode: { ...episode, id: 2, title: '日间二旧' } },
        { id: 3, name: '专辑三', latestEpisode: { ...episode, id: 3, title: '每日三' } },
      ],
    };
    const daytimeEpisodes = [
      { ...episode, id: 2, title: '日间二' },
      { ...episode, id: 4, title: '日间四' },
    ];
    const { container } = render(<HomeScreen {...callbacks} catalog={catalogWithUpdates} daytimeEpisodes={daytimeEpisodes} player={player(false)} />);

    expect([...container.querySelectorAll('.episode-row')].map(row => row.dataset.episodeId)).toEqual(['2', '4', '1', '3']);
    expect(screen.getByRole('heading', { name: '日间' })).toBeInTheDocument();
  });

  it('does not append latest catalog updates when there are no updates today', () => {
    const staleCatalog = {
      generatedAt: Date.now(),
      albums: [{ id: 1, name: '旧专辑', latestEpisode: { ...episode, id: 1, title: '旧目录节目', onlineTime: 0 } }],
    };
    const daytimeEpisodes = [{ ...episode, id: 2, title: '日间节目' }];
    const { container } = render(<HomeScreen {...callbacks} catalog={staleCatalog} daytimeEpisodes={daytimeEpisodes} player={player(false)} />);

    expect([...container.querySelectorAll('.episode-row')].map(row => row.dataset.episodeId)).toEqual(['2']);
  });

  it('windows long home lists and loads more on demand', () => {
    const daytimeEpisodes = Array.from({ length: 25 }, (_, index) => ({ ...episode, id: index + 1, title: `节目${index + 1}` }));
    const { container } = render(<HomeScreen {...callbacks} catalog={{ generatedAt: Date.now(), albums: [] }} daytimeEpisodes={daytimeEpisodes} player={player(false)} />);
    expect(container.querySelectorAll('.episode-row')).toHaveLength(20);
    fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
    expect(container.querySelectorAll('.episode-row')).toHaveLength(25);
  });

  it('loads more when the list end becomes visible', () => {
    let trigger;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback) { trigger = callback; }
      observe() {}
      disconnect() {}
      unobserve() {}
    });
    const daytimeEpisodes = Array.from({ length: 25 }, (_, index) => ({ ...episode, id: index + 1, title: `节目${index + 1}` }));
    const { container } = render(<HomeScreen {...callbacks} catalog={{ generatedAt: Date.now(), albums: [] }} daytimeEpisodes={daytimeEpisodes} player={player(false)} />);
    expect(container.querySelectorAll('.episode-row')).toHaveLength(20);
    expect(screen.queryByRole('button', { name: '加载更多' })).not.toBeInTheDocument();
    act(() => trigger([{ isIntersecting: true }]));
    expect(container.querySelectorAll('.episode-row')).toHaveLength(25);
  });

  it('switches immediately when the user prefers reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { container, rerender } = render(<HomeScreen {...callbacks} catalog={catalog} player={player(false)} />);

    rerender(<HomeScreen {...callbacks} catalog={catalog} player={player(true)} />);

    expect(container.querySelector('.primary-button path')?.getAttribute('d')).toBe(canonicalD(Pause));
  });

  it('shows an explicit live stop action instead of continue in the scrolled top bar', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('scrollY', 0);
    const onStopLive = vi.fn();
    const onResume = vi.fn();
    const liveEpisode = { ...episode, id: 3, title: '特别现场', playbackMode: 'live', audioUrl: 'https://cdn.example/live.m3u8' };
    const { container } = render(<HomeScreen {...callbacks} onResume={onResume} onStopLive={onStopLive} catalog={catalog} player={player(false)} liveEpisodes={[liveEpisode]} liveId={3} />);
    const panel = container.querySelector('.recommendation-panel');
    const header = container.querySelector('.top-bar');
    panel.getBoundingClientRect = () => ({ bottom: 55 });
    header.getBoundingClientRect = () => ({ bottom: 56 });
    vi.stubGlobal('scrollY', 300);
    fireEvent.scroll(window);

    const topBar = within(header);
    expect(topBar.queryByRole('button', { name: /继续播放/ })).not.toBeInTheDocument();
    fireEvent.click(topBar.getByRole('button', { name: '直播中 · 停止' }));

    expect(onStopLive).toHaveBeenCalledTimes(1);
    expect(onResume).not.toHaveBeenCalled();
  });

  it('keeps the continue action for a paused point episode when live is not active', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('scrollY', 0);
    const onStopLive = vi.fn();
    const onResume = vi.fn();
    const liveEpisode = { ...episode, id: 3, title: '特别现场', playbackMode: 'live', audioUrl: 'https://cdn.example/live.m3u8' };
    const { container } = render(<HomeScreen {...callbacks} onResume={onResume} onStopLive={onStopLive} catalog={catalog} player={player(false)} liveEpisodes={[liveEpisode]} liveId={null} />);
    const panel = container.querySelector('.recommendation-panel');
    const header = container.querySelector('.top-bar');
    panel.getBoundingClientRect = () => ({ bottom: 55 });
    header.getBoundingClientRect = () => ({ bottom: 56 });
    vi.stubGlobal('scrollY', 300);
    fireEvent.scroll(window);

    const topBar = within(header);
    expect(topBar.queryByRole('button', { name: '直播中 · 停止' })).not.toBeInTheDocument();
    fireEvent.click(topBar.getByRole('button', { name: /继续播放/ }));

    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onStopLive).not.toHaveBeenCalled();
  });

  it('shows a loading state instead of pause on the recommendation control while loading', () => {
    render(<HomeScreen {...callbacks} catalog={catalog} player={player(true)} playbackStatus="loading" />);

    expect(screen.getByRole('button', { name: /加载中…/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '暂停' })).not.toBeInTheDocument();
  });

  it('keeps loaded rows, scroll and focus when the clock ticks or the tab becomes visible', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T04:00:00Z'));
    try {
      vi.stubGlobal('scrollY', 0);
      const daytimeEpisodes = Array.from({ length: 45 }, (_, index) => ({ ...episode, id: index + 1, title: `节目${index + 1}` }));
      const { container } = render(<HomeScreen {...callbacks} catalog={{ generatedAt: Date.now(), albums: [] }} daytimeEpisodes={daytimeEpisodes} player={player(false)} />);
      fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
      fireEvent.click(screen.getByRole('button', { name: '加载更多' }));
      expect(container.querySelectorAll('.episode-row')).toHaveLength(45);

      const target = container.querySelectorAll('.episode-main')[34];
      target.focus();
      expect(document.activeElement).toBe(target);
      vi.stubGlobal('scrollY', 1500);

      act(() => { vi.advanceTimersByTime(60 * 1000); });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(container.querySelectorAll('.episode-row')).toHaveLength(45);
      expect(window.scrollY).toBe(1500);
      expect(document.activeElement).toBe(target);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refreshes the home selection when the Beijing calendar day rolls over', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T15:59:30Z'));
    try {
      const dailyEpisode = { ...episode, id: 1, title: '今日节目', onlineTime: Date.parse('2026-12-25T04:00:00Z') };
      const catalogWithToday = {
        generatedAt: Date.now(),
        albums: [{ id: 1, name: 'NIO 精选', latestEpisode: dailyEpisode }],
      };
      render(<HomeScreen {...callbacks} catalog={catalogWithToday} player={player(false)} />);
      expect(screen.getByRole('heading', { name: '今日更新' })).toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(60 * 1000); });

      expect(screen.getByRole('heading', { name: '最新更新' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

});
