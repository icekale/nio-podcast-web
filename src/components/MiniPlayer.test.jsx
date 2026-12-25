import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Pause as PauseIcon, Play as PlayIcon } from 'lucide';
import { canonicalD } from 'morphicons/dom';
import { bubbleSecondsFromPointer } from '../playerProgress';
import { MiniPlayer } from './MiniPlayer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('bubbleSecondsFromPointer', () => {
  it('maps pointer x within the track to seconds', () => {
    // track 从 x=100 到 x=500（宽 400），duration 200s；x=300 即 50% → 100s
    expect(bubbleSecondsFromPointer(300, 100, 400, 200)).toBe(100);
  });

  it('clamps positions left of the track to zero', () => {
    expect(bubbleSecondsFromPointer(50, 100, 400, 200)).toBe(0);
  });

  it('clamps positions right of the track to the duration', () => {
    expect(bubbleSecondsFromPointer(900, 100, 400, 200)).toBe(200);
  });

  it('returns zero for empty duration', () => {
    expect(bubbleSecondsFromPointer(300, 100, 400, 0)).toBe(0);
    expect(bubbleSecondsFromPointer(300, 100, 400, NaN)).toBe(0);
  });
});

describe('MiniPlayer skip buttons', () => {
  const playerWith = queue => ({
    currentEpisode: { id: 1, title: 'A', albumPic: '', albumName: 'NIO', duration: 0 },
    queue,
    queueIndex: 0,
    positionSeconds: 0,
    durationSeconds: 0,
  });

  it('hides favorite when the episode has no real album', () => {
    const player = playerWith([{ id: 1, title: 'A', albumId: 0, audioUrl: 'https://cdn.example/a.mp3' }]);
    player.currentEpisode = { ...player.currentEpisode, albumId: 0, albumName: '垫乐' };
    render(<MiniPlayer player={player} isPlaying={false} onToggle={() => {}} onToggleFavorite={() => {}} />);
    expect(screen.queryByRole('button', { name: /收藏/ })).not.toBeInTheDocument();
  });

  it('disables skips when no playable neighbor exists', () => {
    render(<MiniPlayer player={playerWith([
      { id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' },
      { id: 2, title: 'B', audioUrl: '' },
    ])} isPlaying={false} onToggle={() => {}} />);
    expect(screen.getByRole('button', { name: '上一首' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一首' })).toBeDisabled();
  });

  it('enables skip toward a playable neighbor, skipping unplayable ones', () => {
    render(<MiniPlayer player={playerWith([
      { id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' },
      { id: 2, title: 'B', audioUrl: '' },
      { id: 3, title: 'C', audioUrl: 'https://cdn.example/c.mp3' },
    ])} isPlaying={false} onToggle={() => {}} />);
    expect(screen.getByRole('button', { name: '上一首' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一首' })).toBeEnabled();
  });

  it('keeps the current icon as the first frame of a play-pause morph', () => {
    const player = playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]);
    const { container, rerender } = render(<MiniPlayer player={player} isPlaying={false} onToggle={() => {}} />);
    const iconPath = () => container.querySelector('.mini-toggle path')?.getAttribute('d');
    const playPath = iconPath();

    rerender(<MiniPlayer player={player} isPlaying onToggle={() => {}} />);

    expect(playPath).toBe(canonicalD(PlayIcon));
    expect(iconPath()).toBe(playPath);
  });

  it('settles on the pause icon after a play-pause morph', async () => {
    const player = playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]);
    const { container, rerender } = render(<MiniPlayer player={player} isPlaying={false} onToggle={() => {}} />);
    const iconPath = () => container.querySelector('.mini-toggle path')?.getAttribute('d');

    rerender(<MiniPlayer player={player} isPlaying onToggle={() => {}} />);

    await waitFor(() => expect(iconPath()).toBe(canonicalD(PauseIcon)));
  });

  it('settles on the last requested icon after an interrupted morph', async () => {
    const player = playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]);
    const { container, rerender } = render(<MiniPlayer player={player} isPlaying={false} onToggle={() => {}} />);
    const iconPath = () => container.querySelector('.mini-toggle path')?.getAttribute('d');

    rerender(<MiniPlayer player={player} isPlaying onToggle={() => {}} />);
    rerender(<MiniPlayer player={player} isPlaying={false} onToggle={() => {}} />);

    await waitFor(() => expect(iconPath()).toBe(canonicalD(PlayIcon)));
  });

  it('updates the clock from the audio element', () => {
    const audio = document.createElement('audio');
    Object.defineProperty(audio, 'currentTime', { configurable: true, writable: true, value: 0 });
    const player = {
      ...playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]),
      currentEpisode: { id: 1, title: 'A', albumPic: '', albumName: 'NIO', duration: 200000 },
      positionSeconds: 0,
      durationSeconds: 200,
    };
    render(<MiniPlayer player={player} audioRef={{ current: audio }} isPlaying onToggle={() => {}} />);
    expect(screen.getByText('0:00')).toBeInTheDocument();
    audio.currentTime = 65;
    fireEvent.timeUpdate(audio);
    expect(screen.getByText('1:05')).toBeInTheDocument();
  });

  it('switches immediately when the user prefers reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const player = playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]);
    const { container, rerender } = render(<MiniPlayer player={player} isPlaying={false} onToggle={() => {}} />);

    rerender(<MiniPlayer player={player} isPlaying onToggle={() => {}} />);

    expect(container.querySelector('.mini-toggle path')?.getAttribute('d')).toBe(canonicalD(PauseIcon));
  });

  it('reflects loading without claiming pause', () => {
    const player = playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]);
    const { container } = render(<MiniPlayer player={player} isPlaying playbackStatus="loading" onToggle={() => {}} />);

    expect(screen.getByRole('button', { name: '加载中' })).toBeInTheDocument();
    expect(container.querySelector('.mini-toggle .player-spinner')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '暂停' })).not.toBeInTheDocument();
    expect(screen.getByText('缓冲中…')).toBeInTheDocument();
  });

  it('reflects buffering during playback', () => {
    const player = playerWith([{ id: 1, title: 'A', audioUrl: 'https://cdn.example/a.mp3' }]);
    const { container, rerender } = render(<MiniPlayer player={player} isPlaying playbackStatus="buffering" onToggle={() => {}} />);

    expect(screen.getByRole('button', { name: '加载中' })).toBeInTheDocument();
    expect(container.querySelector('.player-spinner')).toBeInTheDocument();

    rerender(<MiniPlayer player={player} isPlaying playbackStatus="playing" onToggle={() => {}} />);

    expect(screen.getByRole('button', { name: '暂停' })).toBeInTheDocument();
    expect(container.querySelector('.player-spinner')).not.toBeInTheDocument();
    expect(screen.queryByText('缓冲中…')).not.toBeInTheDocument();
  });

});

describe('MiniPlayer progress slider', () => {
  const progressPlayer = (positionSeconds = 100, durationSeconds = 200) => ({
    currentEpisode: { id: 1, title: 'A', albumPic: '', albumName: 'NIO', duration: durationSeconds * 1000 },
    queue: [],
    queueIndex: 0,
    positionSeconds,
    durationSeconds,
  });

  it('exposes the current time and duration as aria-valuetext', () => {
    const onSeek = vi.fn();
    render(<MiniPlayer player={progressPlayer(100, 200)} isPlaying onToggle={() => {}} onSeek={onSeek} />);
    const slider = screen.getByRole('slider', { name: '播放进度' });

    expect(slider).toHaveAttribute('aria-valuetext', '1:40 / 3:20');
    fireEvent.change(slider, { target: { value: '150' } });

    expect(slider).toHaveAttribute('aria-valuetext', '2:30 / 3:20');
    expect(onSeek).toHaveBeenCalledTimes(1);
  });

  it('shows the bubble on focus and clears it on blur', () => {
    const { container } = render(<MiniPlayer player={progressPlayer(100, 200)} isPlaying onToggle={() => {}} onSeek={() => {}} />);
    const slider = screen.getByRole('slider', { name: '播放进度' });
    expect(container.querySelector('.mini-progress-bubble')).not.toBeInTheDocument();

    fireEvent.focus(slider);
    const bubble = container.querySelector('.mini-progress-bubble');
    expect(bubble).toBeInTheDocument();
    expect(bubble).toHaveTextContent('1:40 / 3:20');
    expect(bubble.style.getPropertyValue('--bubble-left')).toBe('50%');

    fireEvent.change(slider, { target: { value: '150' } });
    expect(bubble).toHaveTextContent('2:30 / 3:20');
    expect(bubble.style.getPropertyValue('--bubble-left')).toBe('75%');

    fireEvent.blur(slider);
    expect(container.querySelector('.mini-progress-bubble')).not.toBeInTheDocument();
  });

  it('clamps the bubble position at the start and end of the track', () => {
    const { container } = render(<MiniPlayer player={progressPlayer(0, 200)} isPlaying onToggle={() => {}} onSeek={() => {}} />);
    const slider = screen.getByRole('slider', { name: '播放进度' });

    fireEvent.focus(slider);
    expect(container.querySelector('.mini-progress-bubble').style.getPropertyValue('--bubble-left')).toBe('0%');

    fireEvent.change(slider, { target: { value: '200' } });
    expect(container.querySelector('.mini-progress-bubble').style.getPropertyValue('--bubble-left')).toBe('100%');
  });
});
