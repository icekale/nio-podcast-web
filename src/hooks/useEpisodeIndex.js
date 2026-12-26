import { useEffect, useState } from 'react';
import { loadEpisodeIndex } from '../episodeIndex';

export function useEpisodeIndex(albums, since = null) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!albums.length) return;
    let active = true;
    loadEpisodeIndex(albums, since).then(items => {
      if (active) setResult({ albums, since, items });
    }).catch(() => {
      if (active) setResult({ albums, since, error: true });
    });
    return () => { active = false; };
  }, [albums, since, attempt]);
  const current = result?.albums === albums && result.since === since ? result : null;
  const retry = () => { setResult(null); setAttempt(count => count + 1); };
  return { items: current?.items, error: current?.error, retry };
}
