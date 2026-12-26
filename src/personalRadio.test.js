import { expect, it } from 'vitest';
import { CUSTOM_WHITE_NOISE_ALBUM } from './customAlbums';
import { personalRadio, radioPreferences, timeSlot } from './personalRadio';

const now = Date.parse('2026-12-26T08:30:00+08:00');
const album = (id, name, category = 'news') => ({
  id, name, category,
  latestEpisode: { id, albumId: id, audioUrl: '/audio', onlineTime: now, duration: 600000 },
});
const options = {
  albums: [album(1, '南京城市资讯'), album(2, '上海城市资讯'), album(3, '故事', 'culture'),
    album(4, '新车', 'car'), album(5, '早报')],
  now, favorites: [4], cities: [2], daytime: [], preferences: radioPreferences({ topics: ['culture'] }),
};

it('prioritizes fresh subscriptions, selected cities and topics without duplicates or completed episodes', () => {
  const ids = mix => mix.episodes.map(item => item.id);
  expect(ids(personalRadio(options))).toEqual([4, 2, 3]);
  const daytime = [options.albums[1].latestEpisode, { id: 6, audioUrl: '/stream', playbackMode: 'live' }];
  expect(ids(personalRadio({ ...options, daytime, progress: { 4: { done: true } } }))).toEqual([2, 3, 5]);
});

it('fits remaining audio into a real-time budget with resume positions and speed applied', () => {
  const mix = personalRadio({ ...options, preferences: radioPreferences({ minutes: 15 }),
    progress: { 4: { position: 450, duration: 600 } }, speed: 1.5 });
  expect(mix.total).toBe(900);
  expect(mix.episodes.map(item => item.id)).toEqual([4, 2, 5]);
});

it('changes recommendations at Beijing hour boundaries and plays one rotating sound at night', () => {
  const hour = 3600000;
  expect([0, 1, 4, 9, 14].map(offset => timeSlot(now + offset * hour).label))
    .toEqual(['早间资讯', '上午新知', '午间放松', '傍晚路上', '深夜陪伴']);
  const radio = offset => personalRadio({ ...options, albums: [CUSTOM_WHITE_NOISE_ALBUM], now: now + offset * hour });
  expect(radio(0).episodes).toHaveLength(0);
  expect(radio(14).episodes[0].playbackMode).toBe('once');
  expect(radio(14).episodes[0].id).not.toEqual(radio(38).episodes[0].id);
});
