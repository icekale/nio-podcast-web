import { closeQueueHash } from './router';

export const SCROLL_POSITIONS_STORAGE_KEY = 'nio_scroll_positions_v1';

export function scrollKeyForPath(url) {
  return closeQueueHash(url);
}

export function parseScrollPositions(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return new Map();
    const entries = Object.entries(parsed)
      .filter(([key, value]) => typeof key === 'string' && key.length > 0 && value != null && value !== '' && typeof value !== 'boolean' && Number.isFinite(Number(value)) && Number(value) >= 0)
      .map(([key, value]) => [key, Number(value)]);
    return new Map(entries);
  } catch {
    return new Map();
  }
}

export function readScrollPositions(storage = globalThis.sessionStorage) {
  try {
    return parseScrollPositions(storage?.getItem(SCROLL_POSITIONS_STORAGE_KEY) || '{}');
  } catch {
    return new Map();
  }
}

export function writeScrollPositions(positions, storage = globalThis.sessionStorage) {
  try {
    storage?.setItem(SCROLL_POSITIONS_STORAGE_KEY, JSON.stringify(Object.fromEntries(positions)));
    return true;
  } catch {
    return false;
  }
}

export function readCurrentScroll(doc = globalThis.document, win = globalThis.window) {
  return Math.max(
    Number(win?.scrollY) || 0,
    Number(doc?.scrollingElement?.scrollTop) || 0,
    Number(doc?.documentElement?.scrollTop) || 0,
    Number(doc?.body?.scrollTop) || 0,
  );
}

export function applyScrollPosition(position, doc = globalThis.document) {
  const value = Math.max(0, Number(position) || 0);
  if (doc.scrollingElement) doc.scrollingElement.scrollTop = value;
  doc.documentElement.scrollTop = value;
  doc.body.scrollTop = value;
}
