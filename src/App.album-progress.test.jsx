import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({ getEpisodes: vi.fn(), getDaytimeEpisodes: vi.fn() }));

import { getEpisodes } from './api';
import App from './App';

const catalog = {
  generatedAt: 1,
  albums: [{
    id: 1,
    name: '测试专辑',
    description: '测试',
    imageUrl: '',
    episodeCount: 2,
    latestEpisode: { id: 1, title: '第一集', onlineTime: Date.now(), duration: 60000, audioUrl: 'https://cdn.example/1.aac' },
  }],
};

const episodes = [
  { id: 1, title: '第一集', albumName: '测试专辑', duration: 60000, audioUrl: 'https://cdn.example/1.aac' },
  { id: 2, title: '第二集', albumName: '测试专辑', duration: 60000, audioUrl: 'https://cdn.example/2.aac' },
];

const albumRow = (container, id) => container.querySelector(`.episode-row[data-episode-id="${id}"]`);

describe('album current row and progress', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/album/1');
    window.localStorage.clear();
    getEpisodes.mockReset().mockResolvedValue({ episodes, hasMore: false });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('marks the active album row with aria-current, a playing icon, and a progress bar', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    await waitFor(() => expect(albumRow(container, 2)).toBeInTheDocument());
    const row = albumRow(container, 2);
    const main = row.querySelector('.episode-main');

    expect(row).not.toHaveAttribute('aria-current');
    expect(row.querySelector('.episode-progress-track')).not.toBeInTheDocument();
    expect(albumRow(container, 1).querySelector('.episode-progress-track')).not.toBeInTheDocument();

    fireEvent.click(main);
    const audio = document.querySelector('audio');
    await waitFor(() => expect(audio).toHaveAttribute('src', episodes[1].audioUrl));

    expect(row).toHaveAttribute('aria-current', 'true');
    expect(main).toHaveAttribute('aria-current', 'true');
    expect(row).toHaveClass('is-active');
    expect(albumRow(container, 1)).not.toHaveAttribute('aria-current');
    expect(row.querySelector('.episode-playing-icon svg')).toBeInTheDocument();
    expect(row.querySelector('.episode-progress-track')).toBeInTheDocument();
    expect(row.querySelector('.episode-progress-fill').style.width).toBe('0%');

    Object.defineProperty(audio, 'duration', { configurable: true, value: 120 });
    Object.defineProperty(audio, 'currentTime', { configurable: true, writable: true, value: 30 });
    fireEvent.loadedMetadata(audio);
    fireEvent.timeUpdate(audio);

    expect(row.querySelector('.episode-progress-fill').style.width).toBe('25%');
    expect(row).toHaveTextContent('已听25%');
    expect(container.querySelectorAll('.episode-progress-track')).toHaveLength(1);

    const playingIcon = row.querySelector('.episode-playing-icon').innerHTML;
    fireEvent.pause(audio);
    expect(row).toHaveAttribute('aria-current', 'true');
    expect(row.querySelector('.episode-playing-icon').innerHTML).not.toBe(playingIcon);
    expect(row.querySelector('.episode-progress-fill').style.width).toBe('25%');
  });

  it('resumes after switching, persists speed and distinguishes completion from pause', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    await waitFor(() => expect(albumRow(container, 2)).toBeInTheDocument());
    const play = id => fireEvent.click(albumRow(container, id).querySelector('.episode-main'));
    play(1);
    const audio = container.querySelector('audio');
    audio.currentTime = 23;
    fireEvent.timeUpdate(audio);
    play(2);
    expect(albumRow(container, 1)).toHaveTextContent('已听38%');
    play(1);
    expect(audio.currentTime).toBe(23);
    fireEvent.ended(audio);
    expect(albumRow(container, 1)).toHaveTextContent('已听完');
    fireEvent.click(screen.getByRole('button', { name: '管理 第一集' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '收藏单集' }));
    expect(JSON.parse(localStorage.nio_saved_episodes_v1)[0].id).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: '打开播放列表' }));
    fireEvent.change(screen.getByLabelText('播放倍速'), { target: { value: '1.5' } });
    expect(audio.playbackRate).toBe(1.5);
    expect(localStorage.nio_speed_v1).toBe('1.5');
  });

  it('throttles album progress updates to once per second', async () => {
    let now = 5000;
    const dateNow = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const { container } = render(<App initialCatalog={catalog} />);
    await waitFor(() => expect(albumRow(container, 1)).toBeInTheDocument());
    fireEvent.click(albumRow(container, 1).querySelector('.episode-main'));
    const audio = document.querySelector('audio');
    await waitFor(() => expect(audio).toHaveAttribute('src', episodes[0].audioUrl));
    Object.defineProperty(audio, 'duration', { configurable: true, value: 120 });
    Object.defineProperty(audio, 'currentTime', { configurable: true, writable: true, value: 30 });
    fireEvent.loadedMetadata(audio);
    fireEvent.timeUpdate(audio);
    const fill = albumRow(container, 1).querySelector('.episode-progress-fill');
    expect(fill.style.width).toBe('25%');

    audio.currentTime = 60;
    fireEvent.timeUpdate(audio);
    expect(fill.style.width).toBe('25%');

    now += 1000;
    fireEvent.timeUpdate(audio);
    expect(fill.style.width).toBe('50%');
    expect(dateNow).toHaveBeenCalled();
  });

  it('announces adding an album episode to later playback', async () => {
    const { container } = render(<App initialCatalog={catalog} />);
    await waitFor(() => expect(albumRow(container, 1)).toBeInTheDocument());
    fireEvent.click(within(albumRow(container, 1)).getByRole('button', { name: '管理 第一集' }));
    fireEvent.click(screen.getByRole('menuitem', { name: '稍后播放' }));

    const region = container.querySelector('.sr-only[role="status"]');
    await waitFor(() => expect(region).toHaveTextContent('已添加到稍后播放：第一集'), { timeout: 1500 });
  });
});
