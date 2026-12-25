import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LivePlayer } from './LivePlayer';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const liveEpisode = {
  id: 3,
  title: '特别现场',
  albumPic: '',
  playbackMode: 'live',
  audioUrl: 'https://cdn.example/live.m3u8',
};

describe('LivePlayer connection state', () => {
  it('shows connecting until the stream starts playing', async () => {
    let resolvePlay;
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise(resolve => { resolvePlay = resolve; }));

    render(<LivePlayer episode={liveEpisode} onStop={() => {}} />);

    expect(screen.getByText('连接中…')).toBeInTheDocument();
    expect(screen.queryByText('正在直播')).not.toBeInTheDocument();

    await act(async () => { resolvePlay(); });

    await waitFor(() => expect(screen.getByText('正在直播')).toBeInTheDocument());
    expect(screen.queryByText('连接中…')).not.toBeInTheDocument();
  });

  it('returns to connecting when the stream stalls and recovers when playing resumes', async () => {
    const { container } = render(<LivePlayer episode={liveEpisode} onStop={() => {}} />);
    await waitFor(() => expect(screen.getByText('正在直播')).toBeInTheDocument());
    const audio = container.querySelector('audio');

    fireEvent.waiting(audio);
    expect(screen.getByText('连接中…')).toBeInTheDocument();

    fireEvent.playing(audio);
    expect(screen.getByText('正在直播')).toBeInTheDocument();

    fireEvent.stalled(audio);
    expect(screen.getByText('连接中…')).toBeInTheDocument();
  });

  it('keeps the retryable error when the stream fails', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValueOnce(new Error('offline')).mockResolvedValue();
    const { container } = render(<LivePlayer episode={liveEpisode} onStop={() => {}} />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('直播连接失败');

    fireEvent.click(screen.getByRole('button', { name: '重试' }));

    await waitFor(() => expect(screen.getByText('正在直播')).toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(play).toHaveBeenCalledTimes(2);
    expect(container.querySelector('audio')).toHaveAttribute('src', liveEpisode.audioUrl);
  });

  it('fails after fifteen seconds without playing and retries explicitly', async () => {
    vi.useFakeTimers();
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise(() => {}));
    render(<LivePlayer episode={liveEpisode} onStop={() => {}} />);

    expect(screen.getByText('连接中…')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });

    expect(screen.getByRole('alert')).toHaveTextContent('直播连接失败');

    play.mockImplementation(() => Promise.resolve());
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    expect(screen.getByText('正在直播')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
