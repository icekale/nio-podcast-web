import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';

const episode = (id, title, onlineTime) => ({
  id,
  title,
  albumId: id,
  albumName: 'NIO 精选',
  albumPic: 'https://cdn.example/cover.jpg',
  duration: 60000,
  onlineTime,
  audioUrl: `https://cdn.example/${id}.aac`,
});

const catalog = {
  generatedAt: Date.now(),
  albums: [
    { id: 1, name: 'NIO 精选', description: '精选内容', imageUrl: 'https://cdn.example/cover.jpg', episodeCount: 1, latestEpisode: episode(1, '第一集', 200) },
    { id: 2, name: '另一张专辑', description: '更多内容', imageUrl: 'https://cdn.example/cover-2.jpg', episodeCount: 1, latestEpisode: episode(2, '第二集', 100) },
  ],
};

const liveRegion = container => container.querySelector('.sr-only[role="status"]');
const advance = async ms => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe('playback announcements', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders a persistent polite status region at the app root', () => {
    const { container } = render(<App initialCatalog={catalog} />);
    const region = liveRegion(container);

    expect(region).toBeInTheDocument();
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
    expect(region).toHaveClass('sr-only');
    expect(region).toHaveTextContent('');

    fireEvent.click(screen.getByRole('button', { name: '全部专辑' }));
    expect(liveRegion(container)).toBe(region);
  });

  it('announces play, pause, resume, and auto-next without updating on timeupdate', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    const region = liveRegion(container);
    const audio = container.querySelector('audio');

    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    await advance(400);
    expect(region).toHaveTextContent('正在播放：第一集');

    fireEvent.click(container.querySelector('.mini-toggle'));
    await advance(400);
    expect(region).toHaveTextContent('已暂停：第一集');

    fireEvent.click(container.querySelector('.mini-toggle'));
    await advance(400);
    expect(region).toHaveTextContent('继续播放：第一集');

    Object.defineProperty(audio, 'currentTime', { configurable: true, writable: true, value: 30 });
    fireEvent.timeUpdate(audio);
    await advance(1000);
    expect(region).toHaveTextContent('继续播放：第一集');

    fireEvent.ended(audio);
    await advance(400);
    expect(region).toHaveTextContent('自动播放下一集：第二集');
  });

  it('debounces rapid announcements to the latest action', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    const region = liveRegion(container);

    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    fireEvent.click(container.querySelector('.mini-toggle'));
    await advance(400);

    expect(region).toHaveTextContent('已暂停：第一集');
    expect(region).not.toHaveTextContent('正在播放');
  });

  it('announces queue play-next and removal', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    const region = liveRegion(container);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    await advance(400);

    fireEvent.click(screen.getByRole('button', { name: '打开播放列表' }));
    const dialog = screen.getByRole('dialog', { name: '播放列表' });

    fireEvent.click(within(dialog).getByRole('button', { name: '管理 第二集' }));
    fireEvent.click(within(dialog).getByRole('menuitem', { name: '下一首播放' }));
    await advance(400);
    expect(region).toHaveTextContent('已设为下一首播放：第二集');

    fireEvent.click(within(dialog).getByRole('button', { name: '管理 第一集' }));
    fireEvent.click(within(dialog).getByRole('menuitem', { name: '移出列表' }));
    await advance(400);
    expect(region).toHaveTextContent('已从播放列表移除：第一集');
  });

  it('announces playback failures', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    const region = liveRegion(container);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    await advance(0);

    fireEvent.error(container.querySelector('audio'));
    await advance(400);

    expect(region).toHaveTextContent('播放失败：音频加载失败，请检查网络后重试');
  });
});
