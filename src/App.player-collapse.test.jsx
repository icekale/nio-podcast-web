import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';

const episode = (id, title) => ({
  id,
  title,
  albumId: 1,
  albumName: 'NIO 精选',
  albumPic: '',
  duration: 60000,
  onlineTime: Date.now(),
  audioUrl: `https://cdn.example/${id}.aac`,
});

const catalog = {
  generatedAt: Date.now(),
  albums: [
    { id: 1, name: 'NIO 精选', description: '精选内容', imageUrl: '', episodeCount: 1, latestEpisode: episode(1, '第一集') },
  ],
};

function setScroll(position) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: position });
  document.documentElement.scrollTop = position;
  document.body.scrollTop = position;
}

function scrollTo(position) {
  setScroll(position);
  fireEvent.scroll(window);
}

const originalMatchMedia = window.matchMedia;

function mockDesktopLayout(matches) {
  window.matchMedia = vi.fn().mockImplementation(query => ({
    matches: query === '(min-width: 1024px)' ? matches : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    onchange: null,
    dispatchEvent: vi.fn(),
  }));
}

async function renderPlayingPlayer() {
  render(<App initialCatalog={catalog} />);
  fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
  const player = await screen.findByRole('region', { name: '当前播放' });
  await within(player).findByRole('button', { name: '暂停' });
  return player;
}

describe('collapsible mobile mini player', () => {
  beforeEach(() => {
    window.history.replaceState({ nioDepth: 0 }, '', '/');
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.matchMedia = originalMatchMedia;
    setScroll(0);
  });

  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  it('collapses after scrolling down past the threshold and expands on scroll up', async () => {
    const player = await renderPlayingPlayer();
    expect(player).not.toHaveClass('is-collapsed');

    scrollTo(20);
    scrollTo(40);
    expect(player).not.toHaveClass('is-collapsed');

    scrollTo(100);
    expect(player).toHaveClass('is-collapsed');

    scrollTo(90);
    expect(player).not.toHaveClass('is-collapsed');
  });

  it('stays expanded at the top of the page', async () => {
    const player = await renderPlayingPlayer();
    scrollTo(80);
    expect(player).toHaveClass('is-collapsed');

    scrollTo(0);
    expect(player).not.toHaveClass('is-collapsed');
  });

  it('does not collapse on desktop layout', async () => {
    mockDesktopLayout(true);
    const player = await renderPlayingPlayer();

    scrollTo(200);

    expect(player).not.toHaveClass('is-collapsed');
  });

  it('stays expanded while the episode is loading', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => new Promise(() => {}));
    render(<App initialCatalog={catalog} />);
    fireEvent.click(screen.getByRole('button', { name: '全部播放' }));
    const player = screen.getByRole('region', { name: '当前播放' });
    expect(within(player).getByRole('button', { name: '加载中' })).toBeInTheDocument();

    scrollTo(200);

    expect(player).not.toHaveClass('is-collapsed');
  });

  it('stays expanded while a player control has keyboard focus', async () => {
    const player = await renderPlayingPlayer();
    const keyboardFocus = {
      closest: selector => (selector === '.mini-player' ? player : null),
      matches: selector => selector === ':focus-visible',
    };
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(keyboardFocus);

    scrollTo(200);
    expect(player).not.toHaveClass('is-collapsed');
  });

  it('still collapses after a player control was only tapped', async () => {
    const player = await renderPlayingPlayer();
    const tappedFocus = {
      closest: selector => (selector === '.mini-player' ? player : null),
      matches: () => false,
    };
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(tappedFocus);

    scrollTo(200);
    expect(player).toHaveClass('is-collapsed');
  });

  it('expands again after navigating to another screen', async () => {
    const player = await renderPlayingPlayer();
    scrollTo(100);
    expect(player).toHaveClass('is-collapsed');

    fireEvent.click(screen.getByRole('button', { name: '全部专辑' }));
    await screen.findByRole('heading', { name: '全部专辑' });

    await waitFor(() => expect(screen.getByRole('region', { name: '当前播放' })).not.toHaveClass('is-collapsed'));
  });
});
