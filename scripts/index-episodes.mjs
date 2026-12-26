import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { getEpisodes } from '../src/api.js';
import { SHARDS } from '../src/episodeIndex.js';

const folder = new URL('../public/data/episodes/', import.meta.url);
const { albums } = JSON.parse(await readFile(new URL('../albums.json', folder), 'utf8'));
await mkdir(folder, { recursive: true });
const shards = [];
for (let i = 0; i < SHARDS; i++) {
  try { shards.push(JSON.parse(await readFile(new URL(i + '.json', folder), 'utf8'))); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    shards.push({});
  }
}

// A malformed record can cause the service to reject an entire page.
async function readPage(album, page, size, total, failures) {
  try {
    const result = await getEpisodes(album.id, page, size);
    if (!result.episodes.length) throw new Error('empty page');
    return result.episodes;
  } catch (error) {
    if (error.code !== 'INVALID_RESPONSE' || ++failures.count > 12) throw error;
    if (size === 1) {
      console.warn('Unavailable episode at position', page, 'in album', album.id);
      return [];
    }
    const half = size / 2;
    const first = await readPage(album, page * 2 - 1, half, total, failures);
    if ((page - 1) * size + half >= total) return first;
    return first.concat(await readPage(album, page * 2, half, total, failures));
  }
}

async function collect(album) {
  const { totalCount } = await getEpisodes(album.id, 1, 30);
  const rows = new Map();
  const failures = { count: 0 };
  for (let offset = 0; offset < totalCount; offset += 256) {
    const items = await readPage(album, offset / 256 + 1, 256, totalCount, failures);
    for (const item of items) {
      rows.set(item.id, [item.id, item.title, item.onlineTime, item.duration, item.audioUrl]);
    }
  }
  if (!rows.size || rows.size < totalCount - (failures.count ? 1 : 0)) throw new Error('incomplete album');
  return [...rows.values()];
}

let next = 0;
let failed = 0;
async function worker() {
  while (next < albums.length) {
    const album = albums[next++];
    const shard = shards[album.id % SHARDS];
    const old = shard[album.id];
    if (old?.length === album.episodeCount && old[0]?.[0] === album.latestEpisode?.id && process.env.NIO_CATALOG_MODE !== 'full') continue;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        shard[album.id] = await collect(album);
        break;
      } catch (error) {
        if (attempt === 3) {
          console.warn('Album', album.id, error.message);
          failed++;
        }
      }
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
const known = new Set(albums.map(album => String(album.id)));
let total = 0;
for (const [i, shard] of shards.entries()) {
  for (const id of Object.keys(shard)) {
    if (!known.has(id)) delete shard[id];
    else total += shard[id].length;
  }
  const file = new URL(i + '.json', folder);
  const temp = new URL(i + '.json.tmp', folder);
  const lines = Object.entries(shard).map(([id, rows]) => JSON.stringify(id) + ':[' + rows.map(row => JSON.stringify(row)).join(',\n') + ']');
  await writeFile(temp, '{\n' + lines.join(',\n') + '\n}\n');
  await rename(temp, file);
}
console.log('Indexed', total, 'episodes across', albums.length, 'albums. Refresh failures:', failed);
if (albums.some(album => !shards[album.id % SHARDS][album.id])) process.exitCode = 1;
