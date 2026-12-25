import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';

const episode = (id, title, onlineTime = Date.now()) => ({
  id,
  title,
  albumId: 1,
  albumName: 'NIO 精选',
  albumPic: 'https://cdn.example/cover.jpg',
  duration: 60000,
  onlineTime,
  audioUrl: `https://cdn.example/${id}.aac`,
});

const catalog = {
  generatedAt: Date.now(),
  albums: [
    { id: 1, name: 'NIO 精选', description: '精选内容', imageUrl: 'https://cdn.example/cover.jpg', episodeCount: 2, latestEpisode: episode(1, '第一集', 200) },
    { id: 2, name: '另一张专辑', description: '更多内容', imageUrl: 'https://cdn.example/cover-2.jpg', episodeCount: 1, latestEpisode: episode(2, '第二集', 100) },
  ],
};

describe('playback buffering status', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows loading on play click and settles on playing when the play promise resolves', async () => {
    let resolvePlay;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise(resolve => { resolvePlay = resolve; }));
    render(<App initialCatalog={catalog} />);

    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    const player = screen.getByRole('region', { name: '当前播放' });
    expect(within(player).getByRole('button', { name: '加载中' })).toBeInTheDocument();
    expect(player.querySelector('.player-spinner')).toBeInTheDocument();
    expect(within(player).getByText('缓冲中…')).toBeInTheDocument();
    expect(within(player).queryByRole('button', { name: '暂停' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /加载中…/ })).toBeInTheDocument();
    expect(screen.getByText('缓冲中…')).toBeInTheDocument();

    await act(async () => { resolvePlay(); });

    await waitFor(() => expect(within(player).getByRole('button', { name: '暂停' })).toBeInTheDocument());
    expect(player.querySelector('.player-spinner')).not.toBeInTheDocument();
    expect(within(player).queryByText('缓冲中…')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '暂停' })).toHaveLength(2);
  });

  it('shows buffering when playback waits and recovers on canplay or playing', async () => {
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    const player = await screen.findByRole('region', { name: '当前播放' });
    await within(player).findByRole('button', { name: '暂停' });
    const audio = document.querySelector('audio');

    fireEvent.waiting(audio);
    expect(within(player).getByRole('button', { name: '加载中' })).toBeInTheDocument();
    expect(within(player).getByText('缓冲中…')).toBeInTheDocument();

    fireEvent.canPlay(audio);
    expect(within(player).getByRole('button', { name: '暂停' })).toBeInTheDocument();
    expect(within(player).queryByText('缓冲中…')).not.toBeInTheDocument();

    fireEvent.stalled(audio);
    expect(within(player).getByRole('button', { name: '加载中' })).toBeInTheDocument();

    fireEvent.playing(audio);
    expect(within(player).getByRole('button', { name: '暂停' })).toBeInTheDocument();
  });

  it('lets the user pause while loading without surfacing an abort error', async () => {
    let rejectPlay;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise((_, reject) => { rejectPlay = reject; }));
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    const player = screen.getByRole('region', { name: '当前播放' });

    fireEvent.click(within(player).getByRole('button', { name: '加载中' }));
    expect(within(player).getByRole('button', { name: '播放' })).toBeInTheDocument();

    await act(async () => { rejectPlay(new Error('aborted')); });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(player).getByRole('button', { name: '播放' })).toBeInTheDocument();
  });

  it('shows the retryable error after fifteen seconds without progress and recovers on retry', async () => {
    vi.useFakeTimers();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise(() => {}));
    render(<App initialCatalog={catalog} />);

    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    const audio = document.querySelector('audio');
    expect(screen.getByRole('button', { name: '加载中' })).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.loadedMetadata(audio);
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(screen.getByRole('alert')).toHaveTextContent('音频加载失败，请检查网络后重试');
    expect(screen.getByRole('button', { name: '播放' })).toBeInTheDocument();

    play.mockImplementation(() => Promise.resolve());
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '当前播放' })).getByRole('button', { name: '暂停' })).toBeInTheDocument();
  });

  it('keeps retrying after a timeout when the superseded play request aborts', async () => {
    vi.useFakeTimers();
    const rejectPlay = [];
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(
      () => new Promise((_, reject) => { rejectPlay.push(reject); }),
    );
    render(<App initialCatalog={catalog} />);

    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    expect(screen.getByRole('button', { name: '加载中' })).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(screen.getByRole('alert')).toHaveTextContent('音频加载失败，请检查网络后重试');

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(rejectPlay).toHaveLength(2);

    // A real browser rejects the timed-out play() promise when retry calls load().
    await act(async () => {
      rejectPlay[0](new DOMException('The play() request was interrupted by a call to load().', 'AbortError'));
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: '当前播放' })).getByRole('button', { name: '加载中' })).toBeInTheDocument();

    // The retry still has its own 15s timeout.
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(screen.getByRole('alert')).toHaveTextContent('音频加载失败，请检查网络后重试');
  });

  it('times out after fifteen seconds when playback stalls mid-stream', async () => {
    vi.useFakeTimers();
    render(<App initialCatalog={catalog} />);

    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(within(screen.getByRole('region', { name: '当前播放' })).getByRole('button', { name: '暂停' })).toBeInTheDocument();

    fireEvent.waiting(document.querySelector('audio'));
    expect(screen.getByRole('button', { name: '加载中' })).toBeInTheDocument();

    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(screen.getByRole('alert')).toHaveTextContent('音频加载失败，请检查网络后重试');
  });
});
