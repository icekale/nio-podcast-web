import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({ getEpisodes: vi.fn(), getDaytimeEpisodes: vi.fn() }));

import { getEpisodes } from './api';
import App from './App';

const episode = id => ({
  id,
  title: `节目${id}`,
  albumId: 1,
  albumName: 'NIO 精选',
  albumPic: '',
  duration: 60000,
  onlineTime: Date.now() - id * 1000,
  audioUrl: `https://cdn.example/${id}.aac`,
});

const catalog = {
  generatedAt: Date.now(),
  albums: [{
    id: 1,
    name: 'NIO 精选',
    description: '精选内容',
    imageUrl: '',
    episodeCount: 30,
    latestEpisode: episode(1),
  }],
};

const albumEpisodes = Array.from({ length: 30 }, (_, index) => ({
  id: 100 + index,
  title: `专辑节目${index + 1}`,
  duration: 60000,
  audioUrl: `https://cdn.example/${100 + index}.aac`,
}));

function setScroll(position) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: position });
  document.documentElement.scrollTop = position;
  document.body.scrollTop = position;
}

function currentScrollTop() {
  return Math.max(document.documentElement.scrollTop, document.body.scrollTop);
}

describe('scroll position restoration', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    window.sessionStorage.clear();
    setScroll(0);
    getEpisodes.mockReset().mockResolvedValue({ episodes: albumEpisodes, hasMore: false });
  });

  afterEach(cleanup);

  it('restores the saved scroll position after a reload', async () => {
    const first = render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部专辑' }));
    await screen.findByRole('heading', { name: '全部专辑' });

    setScroll(640);
    fireEvent.scroll(window);
    await waitFor(() => {
      expect(JSON.parse(window.sessionStorage.getItem('nio_scroll_positions_v1') || '{}')['/albums']).toBe(640);
    });

    first.unmount();
    setScroll(0);
    render(<App initialCatalog={catalog} />);
    await screen.findByRole('heading', { name: '全部专辑' });

    expect(currentScrollTop()).toBe(640);
    expect(document.documentElement.scrollTop).toBe(640);
    expect(document.body.scrollTop).toBe(640);
  });

  it('restores directory and async album positions across Back and Forward', async () => {
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部专辑' }));
    await screen.findByRole('heading', { name: '全部专辑' });

    setScroll(900);
    fireEvent.click(screen.getByRole('button', { name: 'NIO 精选节目1' }));
    await screen.findByRole('heading', { name: '节目列表' });
    await screen.findByText('专辑节目1');

    // Leave the album at 320 without firing scroll: only the popstate handler can save it.
    setScroll(320);
    window.history.back();

    await screen.findByRole('heading', { name: '全部专辑' });
    await waitFor(() => expect(currentScrollTop()).toBe(900));

    window.history.forward();
    await screen.findByRole('heading', { name: '节目列表' });
    await screen.findByText('专辑节目1');
    await waitFor(() => expect(currentScrollTop()).toBe(320));
  });

  it('restores an async album position once the first episodes render', async () => {
    window.sessionStorage.setItem('nio_scroll_positions_v1', JSON.stringify({ '/album/1': 480 }));
    window.history.replaceState({ nioDepth: 0 }, '', '/album/1');
    let resolveEpisodes;
    getEpisodes.mockReturnValue(new Promise(resolve => { resolveEpisodes = resolve; }));

    render(<App initialCatalog={catalog} />);
    await screen.findByRole('heading', { name: '节目列表' });
    // Simulate the browser clamping the short loading page to the top.
    setScroll(0);

    resolveEpisodes({ episodes: albumEpisodes, hasMore: false });
    await screen.findByText('专辑节目1');
    await waitFor(() => expect(currentScrollTop()).toBe(480));
  });

  it('cancels the deferred album restore after a manual scroll', async () => {
    window.sessionStorage.setItem('nio_scroll_positions_v1', JSON.stringify({ '/album/1': 480 }));
    window.history.replaceState({ nioDepth: 0 }, '', '/album/1');
    let resolveEpisodes;
    getEpisodes.mockReturnValue(new Promise(resolve => { resolveEpisodes = resolve; }));

    render(<App initialCatalog={catalog} />);
    await screen.findByRole('heading', { name: '节目列表' });
    setScroll(120);
    fireEvent.scroll(window);

    resolveEpisodes({ episodes: albumEpisodes, hasMore: false });
    await screen.findByText('专辑节目1');
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(currentScrollTop()).toBe(120);
  });
});
