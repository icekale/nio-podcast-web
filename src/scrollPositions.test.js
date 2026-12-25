import { beforeEach, describe, expect, it } from 'vitest';
import { SCROLL_POSITIONS_STORAGE_KEY, applyScrollPosition, parseScrollPositions, readCurrentScroll, readScrollPositions, scrollKeyForPath, writeScrollPositions } from './scrollPositions';

describe('scroll position memory', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  });

  it('keys positions by route path and ignores the queue parameter', () => {
    expect(scrollKeyForPath('/albums')).toBe('/albums');
    expect(scrollKeyForPath('/album/5?queue=1')).toBe('/album/5');
    expect(scrollKeyForPath('/search?q=NIO&queue=1')).toBe('/search?q=NIO');
  });

  it('round-trips through session storage', () => {
    const positions = new Map([['/albums', 420], ['/album/5', 88]]);
    expect(writeScrollPositions(positions)).toBe(true);
    expect(JSON.parse(window.sessionStorage.getItem(SCROLL_POSITIONS_STORAGE_KEY))).toEqual({ '/albums': 420, '/album/5': 88 });
    expect(readScrollPositions()).toEqual(positions);
  });

  it('drops malformed entries and survives unavailable storage', () => {
    expect(parseScrollPositions('{bad json').size).toBe(0);
    expect(parseScrollPositions('[]').size).toBe(0);
    expect(parseScrollPositions(JSON.stringify({ '/a': 10, '/b': -2, '/c': 'x', '/d': null }))).toEqual(new Map([['/a', 10]]));
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(readScrollPositions(broken).size).toBe(0);
    expect(writeScrollPositions(new Map([['/', 1]]), broken)).toBe(false);
  });

  it('reads and applies the maximum document scroll position', () => {
    document.documentElement.scrollTop = 120;
    document.body.scrollTop = 80;
    expect(readCurrentScroll()).toBe(120);
    applyScrollPosition(360);
    expect(document.documentElement.scrollTop).toBe(360);
    expect(document.body.scrollTop).toBe(360);
    applyScrollPosition(-5);
    expect(document.documentElement.scrollTop).toBe(0);
  });
});
