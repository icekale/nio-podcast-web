import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AlbumsScreen } from './AlbumsScreen';
import { FavoritesScreen } from './FavoritesScreen';
import { HomeScreen } from './HomeScreen';
import { SearchScreen } from './SearchScreen';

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
    host: 'NIO Radio',
    imageUrl: '',
    episodeCount: 1,
    latestEpisode: episode,
  }],
};

const player = {
  currentEpisode: null,
  isPlaying: false,
  queue: [],
  queueIndex: 0,
  positionSeconds: 0,
  durationSeconds: 0,
};

const screens = [
  ['Home', props => (
    <HomeScreen
      catalog={catalog}
      player={player}
      onPlay={() => {}}
      onPlayAll={() => {}}
      onResume={() => {}}
      onTogglePlayback={() => {}}
      onOpenAlbums={() => {}}
      onOpenFavorites={() => {}}
      {...props}
    />
  ), '.updates-section'],
  ['Albums', props => (
    <AlbumsScreen
      catalog={catalog}
      onBack={() => {}}
      onSearch={() => {}}
      onOpenAlbum={() => {}}
      favoriteIds={[]}
      onToggleFavorite={() => {}}
      {...props}
    />
  ), '.search-results'],
  ['Search', props => (
    <SearchScreen
      catalog={catalog}
      onBack={() => {}}
      onQueryChange={() => {}}
      onOpenAlbum={() => {}}
      favoriteIds={[]}
      onToggleFavorite={() => {}}
      {...props}
    />
  ), '.search-results'],
  ['Favorites', props => (
    <FavoritesScreen
      catalog={catalog}
      favoriteIds={[1]}
      onToggleFavorite={() => {}}
      onOpenAlbum={() => {}}
      onBack={() => {}}
      onBrowse={() => {}}
      {...props}
    />
  ), '.search-results'],
];

describe.each(screens)('%s catalog notice', (_name, renderScreen, contentSelector) => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation(query => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      onchange: null,
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(cleanup);

  it('renders the stale notice directly below the top bar and above the main list', () => {
    const onRetry = vi.fn();
    const { container } = render(renderScreen({ stale: true, onRetry }));

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('显示的是上次缓存的目录');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(notice.previousElementSibling).toHaveClass('top-bar');
    const content = container.querySelector(contentSelector);
    expect(notice.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '刷新目录' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders the catalog error notice as an alert above the main list', () => {
    const { container } = render(renderScreen({ stale: true, catalogError: new Error('offline'), onRetry: () => {} }));

    const notice = screen.getByRole('alert');
    expect(notice).toHaveTextContent('目录刷新失败，继续使用缓存内容');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    const content = container.querySelector(contentSelector);
    expect(notice.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders no notice when the catalog is fresh', () => {
    render(renderScreen({ stale: false, onRetry: () => {} }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
