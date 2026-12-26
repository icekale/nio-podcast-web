import { useLayoutEffect } from 'react';
import { recordListening } from '../listeningStats';

export function useListeningTime(audioRef, episode) {
  const { id, title, albumName, host } = episode || {};
  useLayoutEffect(() => {
    const audio = audioRef.current;
    if (!audio || id == null) return;
    const item = { id, title, albumName, host };
    let started = null;
    let position = 0;
    let rate = 1;
    let pending = 0;
    let lastPlayed = 0;
    const flush = () => {
      if (pending >= 1) recordListening(item, lastPlayed, Math.round(pending));
      pending = 0;
    };
    const start = () => {
      started = Date.now();
      position = audio.currentTime;
      rate = audio.playbackRate || 1;
    };
    const sample = () => {
      if (started === null || audio.seeking) return;
      const now = Date.now();
      const elapsed = now - started;
      const advanced = (audio.currentTime - position) * 1000 / rate;
      // The media clock excludes buffering, the wall clock caps seeks and rate changes.
      if (advanced > 0 && elapsed > 0) {
        pending += Math.min(elapsed, advanced);
        lastPlayed = now;
      }
      if (pending >= 15000) flush();
      start();
    };
    const save = () => { sample(); flush(); };
    const stop = () => { save(); started = null; };
    const seek = () => { flush(); started = null; };
    const resume = () => { if (!audio.paused) start(); };
    const events = {
      playing: start, timeupdate: sample, ratechange: sample, seeking: seek, seeked: resume,
      pause: stop, ended: stop, waiting: stop, error: stop, emptied: stop,
    };
    for (const [type, handler] of Object.entries(events)) audio.addEventListener(type, handler);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', save);
    return () => {
      flush();
      for (const [type, handler] of Object.entries(events)) audio.removeEventListener(type, handler);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', save);
    };
  }, [audioRef, id, title, albumName, host]);
}
