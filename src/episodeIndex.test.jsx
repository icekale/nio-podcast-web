import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { parseHash } from './router';

const catalog = { generatedAt: Date.now(), albums: [{ id: 23, name: '往事', episodeCount: 500,
  latestEpisode: { id: 20, title: '今天', duration: 60000, onlineTime: 123, albumId: 23, audioUrl: '/new.aac' } }] };

function mount(path) {
  localStorage.clear();
  window.history.replaceState({}, '', path);
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => {
    if (url.endsWith('/7.json')) return { 23: [[1, '换电往事', 10, 950000, '/history.aac']] };
    return { result: { dataList: [], haveNext: false, totalCount: 0 } };
  } })));
  render(<App initialCatalog={catalog} />);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('searches historical episodes only on demand and plays a result', async () => {
  mount('/search?q=换电');
  expect(fetch.mock.calls.some(([url]) => url.includes('/data/episodes/'))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '节目' }));
  fireEvent.click(await screen.findByText('换电往事'));
  expect(document.querySelector('audio').src).toContain('/history.aac');
});

it('waits for an explicit click to start a deep historical link at its shared time', async () => {
  expect(parseHash('/album/23?ep=1&t=-2').startSeconds).toBeUndefined();
  mount('/album/23?ep=1&t=755');
  const play = await screen.findByText('从 12:35 播放');
  const audio = document.querySelector('audio');
  expect(audio.currentTime).toBe(0);
  fireEvent.click(play);
  expect(audio.currentTime).toBe(755);
  const writeText = vi.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  fireEvent.click(await screen.findByRole('button', { name: '打开播放列表' }));
  fireEvent.click(screen.getByRole('button', { name: '管理 换电往事' }));
  fireEvent.click(await screen.findByText('分享 12:35'));
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/album/23?ep=1&t=755'));
});
