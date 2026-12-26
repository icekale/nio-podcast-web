import { createContext, useCallback, useMemo } from 'react';
import { useStored, storedMap } from './hooks/useStored';
import { uniqueEpisodes } from './playerState';

export const EpisodeLibrary = createContext(null);
export const SPEEDS = [0.8, 1, 1.25, 1.5, 2];
const readRate = rate => SPEEDS.includes(rate) ? rate : 1;
const readFavorites = items => Array.isArray(items) ? uniqueEpisodes(items) : [];

export function resumePoint(entry) {
  if (entry?.done || !Number.isFinite(entry?.position)) return 0;
  return entry.position > 0 && entry.position < entry.duration ? entry.position : 0;
}

export function useEpisodeLibrary(announce) {
  const [progress, updateProgress] = useStored('nio_episode_progress_v1', storedMap);
  const [favorites, updateFavorites] = useStored('nio_saved_episodes_v1', readFavorites);
  const [speed, setSpeed] = useStored('nio_speed_v1', readRate);
  const savedIds = useMemo(() => new Set(favorites.map(item => String(item.id))), [favorites]);
  const toggle = useCallback(episode => {
    const saved = savedIds.has(String(episode.id));
    const ok = updateFavorites(items => {
      const others = items.filter(item => String(item.id) !== String(episode.id));
      return saved ? others : [episode, ...others];
    });
    announce(ok ? (saved ? '已取消单集收藏' : '已收藏单集') : '仅在本次访问中生效，无法保存');
  }, [announce, savedIds, updateFavorites]);
  const remember = useCallback((state, done = false) => {
    const { currentEpisode: episode, positionSeconds, durationSeconds } = state;
    if (!episode || episode.playbackMode === 'loop-one') return;
    const duration = durationSeconds || Number(episode.duration) / 1000;
    if (!done && !(positionSeconds > 0 && duration > 0)) return;
    const entry = done ? { done: true } : { position: positionSeconds, duration };
    updateProgress(items => ({ ...items, [episode.id]: entry }));
  }, [updateProgress]);
  return useMemo(() => ({ progress, favorites, savedIds, toggle, speed, setSpeed, remember }),
    [progress, favorites, savedIds, toggle, speed, setSpeed, remember]);
}
