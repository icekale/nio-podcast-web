import { getCustomEpisodes } from './customAlbums.js';

const BASE = 'https://gateway-front-external.nio.com/moat/100914/v2/audio/list';
const DAYTIME_PAGE_SIZE = 87;
const DAYTIME_SHORT_LIST = 30;
export const DAYTIME_REFRESH_MS = 60_000;
const DAYTIME_BASE = `https://gateway-front-external.nio.com/moat/100914/v3/radio/list?pageSize=${DAYTIME_PAGE_SIZE}`;
const FETCH_TIMEOUT_MS = 8000;
const EPISODE_CACHE_TTL_MS = 10 * 60 * 1000;
const EPISODE_CACHE_MAX_ENTRIES = 100;
const episodeCache = new Map();
const episodeRequests = new Map();
let daytimeCache = null;
let daytimeLastGood = null;
let daytimeRequest = null;

export class ApiError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.cause = cause;
  }
}

export function normalizeAudioUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  return url.startsWith('http://') ? `https://${url.slice(7)}` : url;
}

function mapEpisode(ep) {
  const host = Array.isArray(ep.host)
    ? ep.host.join(', ')
    : typeof ep.host === 'string'
      ? ep.host
      : '';
  return {
    id: ep.audioId,
    title: ep.audioName || '未命名节目',
    albumId: ep.albumId,
    albumName: ep.albumName || '',
    albumPic: ep.albumPic || '',
    albumDesc: ep.albumDesc || '',
    host: host || ep.singer || '',
    duration: ep.duration,
    onlineTime: ep.onlineTime,
    audioUrl: normalizeAudioUrl(ep.aacPlayUrl192 || ep.aacPlayUrl128 || ep.mp3PlayUrl64 || ''),
    fileSize: ep.aacFileSize192,
  };
}

function mapDaytimeEpisode(ep) {
  return mapEpisode({
    ...ep,
    albumPic: ep.albumPic || ep.audioPic || '',
    onlineTime: ep.onlineTime ?? ep.updateTime,
  });
}

function liveStreamUrl(address) {
  const url = typeof address === 'string' ? address : address?.hlsUrl || address?.url;
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('//')) return 'https:' + trimmed;
  if (!/^https?:\/\//i.test(trimmed)) return '';
  return normalizeAudioUrl(trimmed);
}

function splitRadioList(items, now) {
  const episodes = [];
  const streams = new Map();
  const previews = new Map();
  for (const item of items) {
    const episode = mapDaytimeEpisode(item);
    const state = String(item.liveState ?? '').trim().toLowerCase();
    const replay = Number(item.isReplay) === 1 || item.isReplay === 'true' || state === 'replay';
    if (!replay && !item.liveAddress && !state && !item.liveStartTime) {
      episodes.push(episode);
      continue;
    }

    const timestamp = Number(item.liveStartTime) || 0;
    const scale = timestamp > 0 && timestamp < 1e12 ? 1000 : 1;
    const start = timestamp * scale;
    const duration = Number(item.liveDuration) * scale;
    const scheduled = start > 0 && duration > 0 && Number.isFinite(new Date(start + duration).getTime());
    const id = episode.id ?? `live-${start}-${episode.title}`;
    const program = { ...episode, id, albumPic: item.audioPic || episode.albumPic };
    if (replay) {
      if (episode.audioUrl) episodes.push({ ...program, playbackMode: 'replay' });
      continue;
    }
    if (start > now && Number.isFinite(new Date(start).getTime()) && !['ended', 'finished', 'offline'].includes(state)) {
      previews.set(String(id), {
        ...program, playbackMode: 'upcoming', audioUrl: '', start,
        ...(scheduled && { end: start + duration }),
      });
      continue;
    }
    const outsideWindow = start > now || (scheduled && start + duration <= now);
    const inactive = ['ended', 'finished', 'offline', 'replay', 'upcoming', 'scheduled', 'preview'].includes(state);
    const audioUrl = liveStreamUrl(item.liveAddress);
    // Numeric status codes are not documented. Prefer the stream and its broadcast window.
    if (!inactive && !outsideWindow && (audioUrl || state === 'live' || scheduled)) {
      streams.set(String(id), { ...program, audioUrl, playbackMode: 'live' });
    } else if (episode.audioUrl) {
      episodes.push(episode);
    }
  }
  const upcomingEpisodes = [...previews.values()].filter(item => !streams.has(String(item.id)))
    .sort((a, b) => a.start - b.start);
  return { episodes, liveEpisodes: [...streams.values()], ...(upcomingEpisodes.length && { upcomingEpisodes }) };
}

async function requestEpisodes(albumId, page, pageSize, fetchImpl, ascending) {
  if (globalThis.navigator?.onLine === false) {
    throw new ApiError('OFFLINE', '当前处于离线状态');
  }
  if (typeof fetchImpl !== 'function') {
    throw new ApiError('NETWORK_ERROR', '无法连接音频服务');
  }

  const body = new URLSearchParams({
    albumId: String(albumId),
    sorttype: ascending ? '1' : '2',
    pagenum: String(page),
    pageSize: String(pageSize),
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);

  try {
    let response;
    try {
      response = await fetchImpl(BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: ctrl.signal,
      });
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new ApiError('TIMEOUT', '请求超时', error);
      }
      throw new ApiError('NETWORK_ERROR', '无法连接音频服务', error);
    }

    if (!response?.ok) {
      throw new ApiError('HTTP_ERROR', `音频服务返回 ${response?.status || '未知'} 状态`, response?.status);
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new ApiError('INVALID_RESPONSE', '音频服务返回了无法读取的数据', error);
    }

    const result = payload?.result;
    if (!result || !Array.isArray(result.dataList)) {
      throw new ApiError('INVALID_RESPONSE', '音频服务返回了无法读取的数据');
    }

    return {
      episodes: result.dataList.map(mapEpisode),
      totalCount: Number(result.totalCount) || 0,
      hasMore: result.haveNext === 1 || result.haveNext === true,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function requestDaytimeEpisodes(fetchImpl) {
  if (globalThis.navigator?.onLine === false) {
    throw new ApiError('OFFLINE', '当前处于离线状态');
  }
  if (typeof fetchImpl !== 'function') {
    throw new ApiError('NETWORK_ERROR', '无法连接音频服务');
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);

  try {
    let response;
    try {
      response = await fetchImpl(DAYTIME_BASE, { method: 'GET', cache: 'no-store', signal: ctrl.signal });
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new ApiError('TIMEOUT', '请求超时', error);
      }
      throw new ApiError('NETWORK_ERROR', '无法连接音频服务', error);
    }

    if (!response?.ok) {
      throw new ApiError('HTTP_ERROR', `日间服务返回 ${response?.status || '未知'} 状态`, response?.status);
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new ApiError('INVALID_RESPONSE', '日间服务返回了无法读取的数据', error);
    }

    const result = payload?.result;
    if (!Array.isArray(result) || result.some(item => !item || typeof item !== 'object')) {
      throw new ApiError('INVALID_RESPONSE', '日间服务返回了无法读取的数据');
    }

    const first = result[0] || {};
    const metadata = payload?.other?.dcvId || first.dcvId || {};
    return {
      ...splitRadioList(result, Number(payload.serverTime) || Date.now()),
      date: metadata.date || '',
      schemeId: metadata.schemeId,
      clockId: first.clockId,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getDaytimeEpisodes(fetchImpl = globalThis.fetch) {
  if (daytimeCache && daytimeCache.expiresAt > Date.now()) return daytimeCache.value;
  daytimeCache = null;
  if (daytimeRequest) return daytimeRequest;

  const expiresAt = Date.now() + DAYTIME_REFRESH_MS;
  const request = requestDaytimeEpisodes(fetchImpl)
    .then(result => {
      // A short list can still carry a fresh live start or end signal.
      const tooShort = daytimeLastGood?.length >= DAYTIME_SHORT_LIST
        && result.episodes.length < DAYTIME_SHORT_LIST;
      let value = result;
      if (tooShort) {
        const replays = result.episodes.filter(item => item.playbackMode === 'replay');
        const replayIds = new Set(replays.map(item => String(item.id)));
        value = { ...result, episodes: [...replays, ...daytimeLastGood.filter(item => !replayIds.has(String(item.id)))] };
      }
      if (value.episodes.length) daytimeLastGood = value.episodes;
      if (value.episodes.length || value.liveEpisodes.length || value.upcomingEpisodes?.length) {
        daytimeCache = { value, expiresAt };
      }
      return value;
    })
    .finally(() => {
      daytimeRequest = null;
    });
  daytimeRequest = request;
  return request;
}

export async function getEpisodes(albumId, page = 1, pageSize = 30, fetchImpl = globalThis.fetch, ascending = false) {
  const custom = getCustomEpisodes(albumId, page, pageSize, ascending);
  if (custom) return custom;
  const key = `${albumId}:${page}:${pageSize}:${ascending}`;
  const cached = episodeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (cached) episodeCache.delete(key);

  const inFlight = episodeRequests.get(key);
  if (inFlight) return inFlight;

  const request = requestEpisodes(albumId, page, pageSize, fetchImpl, ascending)
    .then(result => {
      episodeCache.set(key, { value: result, expiresAt: Date.now() + EPISODE_CACHE_TTL_MS });
      while (episodeCache.size > EPISODE_CACHE_MAX_ENTRIES) {
        episodeCache.delete(episodeCache.keys().next().value);
      }
      return result;
    })
    .finally(() => episodeRequests.delete(key));
  episodeRequests.set(key, request);
  return request;
}
