import { isCityChannelAlbum, TOPIC_CATEGORY_ORDER } from './catalog';
import { CUSTOM_WHITE_NOISE_EPISODES, isCustomAlbumId } from './customAlbums';
import { resumePoint } from './episodeLibrary';

export const COMMUTES = [15, 30, 45, 60];
export function radioPreferences(value) {
  return {
    enabled: value?.enabled === true,
    minutes: COMMUTES.includes(value?.minutes) ? value.minutes : 30,
    topics: Array.isArray(value?.topics) ? TOPIC_CATEGORY_ORDER.filter(id => value.topics.includes(id)) : [],
  };
}

export function timeSlot(now) {
  const hour = new Date(Number(now) + 8 * 3600000).getUTCHours();
  if (hour >= 22 || hour < 6) return { label: '深夜陪伴', night: true, topics: ['audio'], match: /夜|睡眠|舒缓|白噪音/ };
  if (hour < 9) return { label: '早间资讯', topics: ['news', 'business'], match: /早间|早报|早咖啡|城市资讯|财经/ };
  if (hour < 12) return { label: '上午新知', topics: ['business', 'culture'], match: /科技|知识|商业/ };
  if (hour < 14) return { label: '午间放松', topics: ['audio', 'lifestyle'], match: /音乐|娱乐|生活/ };
  if (hour >= 17 && hour < 20) return { label: '傍晚路上', topics: ['news', 'audio', 'lifestyle'], match: /晚间|晚报|脱口秀|音乐/ };
  return { label: '为你推荐', topics: [] };
}

export function personalRadio({ albums, daytime, cities, favorites, preferences, now, progress = {}, speed = 1 }) {
  const slot = timeSlot(now);
  const day = Math.floor((Number(now) + 8 * 3600000) / 86400000);
  const byAlbum = new Map(albums.map(album => [album.id, album]));
  const latest = albums.map(album => {
    if (!isCustomAlbumId(album.id)) return album.latestEpisode;
    if (!slot.night) return null;
    // A sound in a timed mix plays once, so the queue can advance.
    return { ...CUSTOM_WHITE_NOISE_EPISODES[day % CUSTOM_WHITE_NOISE_EPISODES.length], playbackMode: 'once' };
  });
  const candidates = [];
  const seen = new Set();
  for (const item of [...daytime, ...latest]) {
    if (!item?.audioUrl || item.playbackMode === 'live' || seen.has(String(item.id)) || progress[item.id]?.done) continue;
    const albumId = Number(item.albumId);
    const album = byAlbum.get(albumId);
    const local = cities.includes(albumId);
    const favorite = favorites.includes(albumId);
    const name = album?.name || item.albumName || '';
    if (!local && !favorite && isCityChannelAlbum({ name })) continue;
    const age = Math.max(0, (now - item.onlineTime) / 86400000);
    const noise = isCustomAlbumId(albumId);
    if (!noise && age > 7 && (local || album?.category === 'news')) continue;
    if (!noise && !favorite && age > 30) continue;
    seen.add(String(item.id));
    const topic = preferences.topics.includes(album?.category);
    const timely = noise || slot.topics.includes(album?.category);
    const fresh = age < 2 || noise;
    const score = (favorite && fresh ? 16 : 0) + (local ? 10 : 0) + (topic ? 8 : 0)
      + (favorite ? 4 : 0) + (fresh ? 4 : 0) + (timely ? 3 : 0) + (slot.match?.test(name) ? 4 : 0);
    const seconds = Math.ceil((item.duration / 1000 - resumePoint(progress[item.id])) / speed);
    if (seconds > 0) candidates.push({ item, seconds, score });
  }
  candidates.sort((a, b) => b.score - a.score || b.item.onlineTime - a.item.onlineTime);
  const episodes = [];
  const usedAlbums = new Set();
  let total = 0;
  for (const { item, seconds } of candidates) {
    const albumId = Number(item.albumId);
    if (usedAlbums.has(albumId) || total + seconds > preferences.minutes * 60) continue;
    episodes.push(item);
    total += seconds;
    usedAlbums.add(albumId);
    if (preferences.minutes * 60 - total < 30) break;
  }
  return { episodes, total, heading: slot.label };
}
