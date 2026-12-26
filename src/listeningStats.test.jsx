import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { listeningReport, recordListening } from './listeningStats';
import { OnThisDay } from './components/OnThisDay';

const episode = { id: 2, title: '晨间对话', albumName: '早咖啡', host: '小李', albumId: 23, duration: 600000,
  onlineTime: Date.now(), audioUrl: '/talk.aac' };
const albums = [{ id: 23, name: '早咖啡', latestEpisode: episode }];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('splits actual listening across Beijing years and Monday, ranking only named hosts and the top five albums', () => {
  const now = Date.parse('2027-01-01T00:00:10+08:00');
  recordListening(episode, now, 30000);
  recordListening(episode, now - 2 * 86400000, 60000);
  recordListening(episode, now - 7 * 86400000, 60000);
  expect(listeningReport('2026', now)).toMatchObject({
    week: 90000, total: 140000, weeklyAlbum: '早咖啡', host: '小李', period: '深夜',
    longest: { title: episode.title, ms: 140000 }, years: ['2027', '2026'],
  });
  expect(listeningReport('2027', now).total).toBe(10000);
  for (let i = 1; i < 7; i += 1) recordListening({ ...episode, id: i + 10, albumName: '节目' + i, host: 'NIO Radio' }, now + 60000, 10000 + i);
  const report = listeningReport('2027', now + 60000);
  expect(report.albums).toHaveLength(5);
  expect(report.albums[0][0]).toBe('节目6');
  expect(report.host).toBe('小李');
});

it('counts audible wall time at 2x, excluding seeks, pauses and waiting in the real player', async () => {
  window.history.replaceState({}, '', '/');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ result: [] }) })));
  let now = Date.parse('2026-12-26T08:00:00+08:00');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const { container } = render(<App initialCatalog={{ albums, generatedAt: now }} />);
  fireEvent.click(screen.getByText('全部播放'));
  const audio = container.querySelector('audio');
  audio.playbackRate = 2;
  fireEvent.playing(audio);
  now += 10000;
  audio.currentTime = 20;
  fireEvent.timeUpdate(audio);
  fireEvent.seeking(audio);
  audio.currentTime = 300;
  now += 5000;
  fireEvent.seeked(audio);
  fireEvent.playing(audio);
  now += 10000;
  audio.currentTime = 320;
  fireEvent.waiting(audio);
  now += 30000;
  fireEvent.playing(audio);
  now += 5000;
  audio.currentTime = 330;
  fireEvent.pause(audio);
  now += 60000;
  fireEvent.timeUpdate(audio);
  expect(listeningReport('2026', now).total).toBe(25000);
  fireEvent.click(screen.getByRole('button', { name: '专辑收藏' }));
  fireEvent.click(await screen.findByText('收听统计与年度报告'));
  expect(await screen.findByText('累计 25 秒')).toBeVisible();
});

it('loads older same-day episodes only on expansion and plays the selected recording', async () => {
  const now = Date.parse('2026-12-26T03:00:00Z');
  const old = Date.parse('2024-12-25T17:00:00Z');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({
    23: [[3, '两年前', old, 60000, '/old.aac'], [4, '前一天', old - 7200000, 60000, '/other.aac']],
  }) })));
  const onPlay = vi.fn();
  render(<OnThisDay albums={albums} now={now} player={{}} onPlay={onPlay} />);
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('那年今日'));
  const list = await screen.findByRole('list', { name: '那年今日' });
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  expect(list).toHaveTextContent('2024-12-26');
  fireEvent.click(within(list).getByText('两年前'));
  expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }), expect.any(Array));
});
