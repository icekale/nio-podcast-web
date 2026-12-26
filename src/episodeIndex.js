import { isCustomAlbumId, CUSTOM_WHITE_NOISE_EPISODES } from './customAlbums.js';

export const SHARDS = 16;
const requests = new Map();

async function loadShard(id) {
  if (!requests.has(id)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const request = fetch('/data/episodes/' + id + '.json', { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('无法加载节目索引');
        return response.json();
      })
      .catch(error => { requests.delete(id); throw error; })
      .finally(() => clearTimeout(timer));
    requests.set(id, request);
  }
  return requests.get(id);
}

function unpack(album, [id, title, onlineTime, duration, audioUrl]) {
  return { id, title, onlineTime, duration, audioUrl, albumId: album.id, albumName: album.name, albumPic: album.imageUrl, host: album.host };
}

export async function lookupEpisode(album, episodeId) {
  if (isCustomAlbumId(album.id)) return CUSTOM_WHITE_NOISE_EPISODES.find(item => item.id === episodeId);
  const rows = (await loadShard(album.id % SHARDS))[album.id] || [];
  const row = rows.find(item => String(item[0]) === String(episodeId));
  return row ? unpack(album, row) : null;
}

export async function loadEpisodeIndex(albums, since = null) {
  const shardIds = new Set(albums.filter(album => !isCustomAlbumId(album.id)).map(album => album.id % SHARDS));
  const shards = new Map(await Promise.all([...shardIds].map(async id => [id, await loadShard(id)])));
  const episodes = new Map();
  for (const album of albums) {
    if (isCustomAlbumId(album.id)) {
      for (const item of CUSTOM_WHITE_NOISE_EPISODES) episodes.set(String(item.id), item);
      continue;
    }
    for (const row of shards.get(album.id % SHARDS)[album.id] || []) {
      if (since && row[2] <= since[album.id]) continue;
      episodes.set(String(row[0]), unpack(album, row));
    }
    if (album.latestEpisode) episodes.set(String(album.latestEpisode.id), album.latestEpisode);
  }
  return [...episodes.values()].sort((a, b) => b.onlineTime - a.onlineTime);
}
