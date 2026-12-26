export const ALBUM_SEEN_STORAGE_KEY = 'nio_album_seen_v1';

// Legacy global timestamp, used to initialize individual subscriptions.
export function parseAlbumsSeenAt(raw) {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function readAlbumsSeenAt(storage = globalThis.localStorage) {
  try {
    return parseAlbumsSeenAt(storage?.getItem(ALBUM_SEEN_STORAGE_KEY));
  } catch {
    return 0;
  }
}

export function writeAlbumsSeenAt(timestamp = Date.now(), storage = globalThis.localStorage) {
  try {
    storage?.setItem(ALBUM_SEEN_STORAGE_KEY, String(Number(timestamp) || 0));
    return true;
  } catch {
    return false;
  }
}
