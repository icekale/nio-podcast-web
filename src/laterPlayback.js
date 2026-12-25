import { normalizeEpisode, SERIALIZED_EPISODE_FIELDS, uniqueEpisodes } from './playerState';

export const LATER_PLAYBACK_STORAGE_KEY = 'nio_play_later_v1';

const MAX_LATER_EPISODES = 50;

function serializeEpisode(episode) {
  const normalized = normalizeEpisode(episode);
  if (!normalized) return null;
  const serialized = {};
  for (const field of SERIALIZED_EPISODE_FIELDS) {
    if (normalized[field] !== undefined) serialized[field] = normalized[field];
  }
  return serialized;
}


export function addLaterEpisode(items, episode) {
  const normalized = normalizeEpisode(episode);
  if (!normalized || items.some(item => String(item.id) === String(normalized.id))) {
    return { added: false, items };
  }
  if (items.length >= MAX_LATER_EPISODES) {
    return { added: false, reason: 'limit', items };
  }
  return { added: true, items: [...items, normalized] };
}

export function removeLaterEpisode(items, episodeId) {
  return items.filter(item => String(item.id) !== String(episodeId));
}

export function moveLaterEpisode(items, fromIndex, toIndex) {
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length || fromIndex === toIndex) return items;
  const next = [...items];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

export function parseLaterEpisodes(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '[]') : raw;
    if (!Array.isArray(parsed)) return [];
    return uniqueEpisodes(parsed).map(serializeEpisode).filter(Boolean).slice(0, MAX_LATER_EPISODES);
  } catch {
    return [];
  }
}

export function readLaterEpisodes(storage = globalThis.localStorage) {
  try {
    return parseLaterEpisodes(storage?.getItem(LATER_PLAYBACK_STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
}

export function writeLaterEpisodes(items, storage = globalThis.localStorage) {
  try {
    const serialized = uniqueEpisodes(items)
      .map(serializeEpisode)
      .filter(Boolean)
      .slice(0, MAX_LATER_EPISODES);
    storage?.setItem(LATER_PLAYBACK_STORAGE_KEY, JSON.stringify(serialized));
    return true;
  } catch {
    return false;
  }
}
