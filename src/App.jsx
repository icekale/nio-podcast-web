import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { loadCatalog, normalizeCatalog, playableCatalog, readCachedCatalog, selectUpdatedAlbums } from './catalog';
import { closeQueueHash, currentPath, parseHash, withQueueHash } from './router';
import { sleepDeadline } from './playbackPrefs';
import { isLoopingEpisode } from './customAlbums';
import { DAYTIME_REFRESH_MS, getDaytimeEpisodes } from './api';
import {
  PLAYER_STORAGE_KEY,
  canResume,
  createPlayerState,
  enqueueEpisodes,
  insertNext,
  recordHistory,
  removeFromQueue,
  restorePlayerState,
  selectEpisode,
  serializePlayerState,
} from './playerState';
import {
  addLaterEpisode,
  moveLaterEpisode,
  readLaterEpisodes,
  removeLaterEpisode,
  writeLaterEpisodes,
} from './laterPlayback';
import { readAlbumsSeenAt, writeAlbumsSeenAt } from './albumSeen';
import { readFavoriteAlbums, toggleFavoriteAlbum, writeFavoriteAlbums } from './favoriteAlbums';
import { routeMotionFor, sameRoute, screenRouteKey } from './routeUtils';
import { DesktopNav } from './components/DesktopNav';
import { LivePlayer } from './components/LivePlayer';
import { MiniPlayer } from './components/MiniPlayer';
import { QueueSheet } from './components/QueueSheet';
import { applyEpisodeToAudio, canPlayAudioUrl, unsupportedAudioMessage } from './iosSupport';
import { useDesktopLayout } from './hooks/useDesktopLayout';
import { AlbumScreen } from './screens/AlbumScreen';
import { AlbumsScreen } from './screens/AlbumsScreen';
import { FavoritesScreen } from './screens/FavoritesScreen';
import { HomeScreen } from './screens/HomeScreen';
import { SearchScreen } from './screens/SearchScreen';
import './App.css';

const CATALOG_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;

function readStoredPlayer() {
  try { return restorePlayerState(window.localStorage.getItem(PLAYER_STORAGE_KEY)); } catch { return createPlayerState(); }
}

export default function App({ initialCatalog = null }) {
  const desktopLayout = useDesktopLayout();
  const [installPrompt, setInstallPrompt] = useState(null);
  const [route, setRoute] = useState(() => parseHash());
  const [routeMotion, setRouteMotion] = useState('none');
  const [queuePresent, setQueuePresent] = useState(() => route.queueOpen);
  const [queueClosing, setQueueClosing] = useState(false);
  const [catalogState, setCatalogState] = useState(() => {
    if (initialCatalog) return { catalog: normalizeCatalog(initialCatalog), loading: false, error: null, stale: false };
    const cached = readCachedCatalog();
    if (cached) return { catalog: cached, loading: false, error: null, stale: true };
    return { catalog: null, loading: true, error: null, stale: false };
  });
  const [daytimeEpisodes, setDaytimeEpisodes] = useState([]);
  const [liveEpisodes, setLiveEpisodes] = useState([]);
  const [liveId, setLiveId] = useState(null);
  const liveEpisode = liveEpisodes.find(episode => episode.id === liveId);
  const [player, setPlayer] = useState(readStoredPlayer);
  const [laterEpisodes, setLaterEpisodes] = useState(readLaterEpisodes);
  const [favoriteAlbums, setFavoriteAlbums] = useState(readFavoriteAlbums);
  const [albumsSeenAt, setAlbumsSeenAt] = useState(readAlbumsSeenAt);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState(null);
  const [queueTab, setQueueTab] = useState('queue');
  const audioRef = useRef(null);
  const appRef = useRef(null);
  const playerRef = useRef(player);
  const laterEpisodesRef = useRef(laterEpisodes);
  const queueButtonRef = useRef(null);
  const lastSavedAt = useRef(0);
  const resumeSeekAppliedRef = useRef(false);
  const scrollPositions = useRef(new Map());
  const routeRef = useRef(route);
  const queueFocusRef = useRef(null);
  const lastCatalogRefreshAt = useRef(0);
  const catalogRefreshPromise = useRef(null);
  const [playerVisible, setPlayerVisible] = useState(() => Boolean(player.currentEpisode));
  const [playerClosing, setPlayerClosing] = useState(false);
  const [sleepTimer, setSleepTimer] = useState(null);
  const lastEpisodeRef = useRef(player.currentEpisode);
  const sleepTimerRef = useRef(sleepTimer);
  const sleepTimeoutRef = useRef(null);

  useLayoutEffect(() => {
    playerRef.current = player;
    laterEpisodesRef.current = laterEpisodes;
    sleepTimerRef.current = sleepTimer;
  }, [laterEpisodes, player, sleepTimer]);

  useEffect(() => { if (player.currentEpisode) lastEpisodeRef.current = player.currentEpisode; }, [player.currentEpisode]);
  useEffect(() => {
    if (player.currentEpisode) { setPlayerVisible(true); setPlayerClosing(false); return; }
    if (!playerVisible) return;
    if (!desktopLayout) { setPlayerVisible(false); return; }
    setPlayerClosing(true);
  }, [desktopLayout, player.currentEpisode, playerVisible]);
  const handlePlayerExited = useCallback(() => { setPlayerVisible(false); setPlayerClosing(false); }, []);
  useEffect(() => {
    if (!playerClosing) return undefined;
    const timer = window.setTimeout(handlePlayerExited, 220);
    return () => window.clearTimeout(timer);
  }, [playerClosing, handlePlayerExited]);

  useLayoutEffect(() => {
    const app = appRef.current;
    const playerElement = app?.querySelector('.mini-player');
    if (!app || !playerElement) {
      app?.style.removeProperty('--mini-player-height');
      return undefined;
    }
    const updateHeight = () => app.style.setProperty('--mini-player-height', `${playerElement.getBoundingClientRect().height}px`);
    updateHeight();
    if (typeof globalThis.ResizeObserver !== 'function') return undefined;
    const observer = new globalThis.ResizeObserver(updateHeight);
    observer.observe(playerElement);
    return () => {
      observer.disconnect();
      app.style.removeProperty('--mini-player-height');
    };
  }, [audioError, liveId, player.currentEpisode?.id, playerClosing, playerVisible]);

  const applyRoute = useCallback(nextRoute => {
    const previousRoute = routeRef.current;
    if (sameRoute(previousRoute, nextRoute)) return;
    setRouteMotion(screenRouteKey(previousRoute) === screenRouteKey(nextRoute)
      ? 'none'
      : routeMotionFor(previousRoute, nextRoute));
    routeRef.current = nextRoute;
    setRoute(nextRoute);
  }, []);

  const handleQueueExited = useCallback(() => {
    setQueuePresent(false);
    setQueueClosing(false);
  }, []);

  useEffect(() => {
    const handlePrompt = event => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const handleInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    const pending = installPrompt;
    if (!pending) return;
    await pending.prompt();
    const choice = await pending.userChoice;
    if (choice?.outcome === 'accepted') setInstallPrompt(null);
  }, [installPrompt]);

  const refreshCatalog = useCallback(({ showLoading = false, force = false } = {}) => {
    if (catalogRefreshPromise.current) return catalogRefreshPromise.current;
    if (!force && Date.now() - lastCatalogRefreshAt.current < CATALOG_REFRESH_COOLDOWN_MS) return Promise.resolve(null);
    if (showLoading) setCatalogState(previous => ({ ...previous, loading: true, error: null }));
    lastCatalogRefreshAt.current = Date.now();
    const request = loadCatalog()
      .then(result => {
        setCatalogState({ catalog: result.catalog, loading: false, error: null, stale: result.stale });
        return result;
      })
      .catch(error => {
        setCatalogState(previous => ({ ...previous, loading: false, error, stale: Boolean(previous.catalog) }));
        return null;
      })
      .finally(() => {
        if (catalogRefreshPromise.current === request) catalogRefreshPromise.current = null;
      });
    catalogRefreshPromise.current = request;
    return request;
  }, []);

  const watchRadio = !initialCatalog && Boolean(catalogState.catalog) && (route.screen === 'home' || liveId != null);
  useEffect(() => {
    if (!watchRadio) return undefined;
    let disposed = false;
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const { episodes, liveEpisodes: streams = [] } = await getDaytimeEpisodes();
        if (disposed) return;
        if (episodes.length) setDaytimeEpisodes(episodes);
        setLiveEpisodes(streams);
        setLiveId(id => streams.some(stream => stream.id === id && stream.audioUrl) ? id : null);
      } catch {
        // Keep the current recording list and any stream already playing through a network outage.
      }
    };
    refresh();
    const timer = window.setInterval(refresh, DAYTIME_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [watchRadio]);

  useEffect(() => {
    if (initialCatalog) return undefined;
    refreshCatalog({ force: true });
    return undefined;
  }, [initialCatalog, refreshCatalog]);

  useEffect(() => {
    if (initialCatalog) return undefined;
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refreshCatalog();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    const timer = window.setInterval(refreshWhenVisible, CATALOG_REFRESH_COOLDOWN_MS);
    return () => {
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.clearInterval(timer);
    };
  }, [initialCatalog, refreshCatalog]);

  useEffect(() => {
    if (initialCatalog || !['home', 'albums'].includes(route.screen)) return undefined;
    refreshCatalog();
    return undefined;
  }, [initialCatalog, refreshCatalog, route.screen]);

  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    if (!window.history.state?.nioApp) {
      window.history.replaceState({ ...(window.history.state || {}), nioApp: true, nioDepth: 0 }, '', window.location.href);
    }
    const handleRouteChange = () => {
      if (String(window.location.hash || '').startsWith('#/')) {
        const state = { ...(window.history.state || {}), nioApp: true, nioDepth: Number(window.history.state?.nioDepth) || 0 };
        window.history.replaceState(state, '', currentPath());
      }
      applyRoute(parseHash());
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    if (String(window.location.hash || '').startsWith('#/')) handleRouteChange();
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
      window.history.scrollRestoration = previousRestoration;
    };
  }, [applyRoute]);

  useLayoutEffect(() => {
    const key = closeQueueHash(currentPath());
    const position = scrollPositions.current.get(key) || 0;
    if (document.scrollingElement) document.scrollingElement.scrollTop = position;
    document.documentElement.scrollTop = position;
    document.body.scrollTop = position;
  }, [route.screen]);

  useEffect(() => {
    if (route.queueOpen) {
      setQueuePresent(true);
      setQueueClosing(false);
    } else if (queuePresent) {
      setQueueClosing(true);
    }
  }, [queuePresent, route.queueOpen]);

  useLayoutEffect(() => {
    if (queuePresent || !queueFocusRef.current) return;
    const trigger = queueFocusRef.current;
    queueFocusRef.current = null;
    if (trigger.isConnected) trigger.focus?.({ preventScroll: true });
  }, [queuePresent]);

  const savePlayer = useCallback((next, force = false) => {
    const now = Date.now();
    if (!force && now - lastSavedAt.current < 5000) return;
    try { window.localStorage.setItem(PLAYER_STORAGE_KEY, serializePlayerState(next)); lastSavedAt.current = now; } catch { /* optional persistence */ }
  }, []);

  const addToLater = useCallback(episode => {
    const result = addLaterEpisode(laterEpisodesRef.current, episode);
    if (!result.added) return { ...result, persisted: true };
    laterEpisodesRef.current = result.items;
    setLaterEpisodes(result.items);
    return { added: true, persisted: writeLaterEpisodes(result.items) };
  }, []);

  const removeFromLater = useCallback(id => {
    setLaterEpisodes(previous => {
      const next = removeLaterEpisode(previous, id);
      if (next.length !== previous.length) writeLaterEpisodes(next);
      laterEpisodesRef.current = next;
      return next;
    });
  }, []);

  const moveFromLater = useCallback((fromIndex, toIndex) => {
    setLaterEpisodes(previous => {
      const next = moveLaterEpisode(previous, fromIndex, toIndex);
      if (next !== previous) writeLaterEpisodes(next);
      laterEpisodesRef.current = next;
      return next;
    });
  }, []);

  const toggleAlbumFavorite = useCallback(albumId => {
    setFavoriteAlbums(previous => {
      const next = toggleFavoriteAlbum(previous, albumId);
      writeFavoriteAlbums(next.ids);
      return next.ids;
    });
  }, []);

  // 订阅更新水位：进收藏页立刻落盘（关掉 App 也不会重复提醒），离开时才清掉内存里的角标，
  // 于是页面上的「有更新」分区在本次浏览期间保持不变。
  useEffect(() => {
    if (route.screen !== 'favorites') return undefined;
    writeAlbumsSeenAt(Date.now());
    return () => setAlbumsSeenAt(Date.now());
  }, [route.screen]);

  useEffect(() => { savePlayer(player); }, [player, savePlayer]);
  useEffect(() => { savePlayer(playerRef.current, true); }, [player.currentEpisode?.id, savePlayer]);
  useEffect(() => {
    const save = () => savePlayer(playerRef.current, true);
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [savePlayer]);

  const setPlaybackFailure = useCallback(message => {
    setAudioError(message);
    setIsPlaying(false);
    setPlayer(previous => ({ ...previous, isPlaying: false }));
  }, []);

  const retryPlayback = useCallback(() => {
    setAudioError(null);
    const audio = audioRef.current;
    const { currentEpisode: episode, positionSeconds, durationSeconds } = playerRef.current;
    if (!audio || !episode) return;
    const playingId = episode.id;
    resumeSeekAppliedRef.current = false;
    const result = applyEpisodeToAudio(audio, episode, { play: true, forceReload: true });
    if (canResume(positionSeconds, durationSeconds)) {
      try {
        audio.currentTime = positionSeconds;
        resumeSeekAppliedRef.current = true;
      } catch { /* metadata may not be ready; re-applied on loadedmetadata */ }
    } else {
      resumeSeekAppliedRef.current = true;
    }
    result?.catch(() => {
      if (playerRef.current.currentEpisode?.id !== playingId) return;
      setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
    });
  }, [setPlaybackFailure]);

  useEffect(() => {
    const audio = audioRef.current;
    const { currentEpisode: episode, positionSeconds, durationSeconds, isPlaying: shouldPlay } = playerRef.current;
    if (!audio) return;
    if (!episode?.audioUrl) {
      if (shouldPlay) setPlaybackFailure('该节目没有可播放音频，请稍后重试');
      if (audio.getAttribute('src')) applyEpisodeToAudio(audio, null);
      return;
    }
    if (!canPlayAudioUrl(episode.audioUrl)) {
      if (shouldPlay) setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
      applyEpisodeToAudio(audio, null);
      return;
    }
    if (audio.getAttribute('src') === episode.audioUrl || audio.src === episode.audioUrl) return;
    resumeSeekAppliedRef.current = false;
    const result = applyEpisodeToAudio(audio, episode, { play: shouldPlay });
    if (canResume(positionSeconds, durationSeconds)) {
      try {
        audio.currentTime = positionSeconds;
        resumeSeekAppliedRef.current = true;
      } catch { /* metadata may not be ready; re-applied on loadedmetadata */ }
    } else {
      resumeSeekAppliedRef.current = true;
    }
    const playingId = episode.id;
    result?.catch(() => {
      if (playerRef.current.currentEpisode?.id !== playingId) return;
      setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
    });
  }, [player.currentEpisode?.id, setPlaybackFailure]);

  const saveScrollPosition = useCallback((url = currentPath()) => {
    const position = Math.max(
      window.scrollY || 0,
      document.scrollingElement?.scrollTop || 0,
      document.documentElement.scrollTop || 0,
      document.body.scrollTop || 0,
    );
    scrollPositions.current.set(closeQueueHash(url), position);
  }, []);
  const go = useCallback((hash, { replace = false } = {}) => {
    if (!replace) saveScrollPosition();
    const currentDepth = Number(window.history.state?.nioDepth) || 0;
    const state = { ...(window.history.state || {}), nioApp: true, nioDepth: replace ? currentDepth : currentDepth + 1 };
    if (replace) window.history.replaceState(state, '', hash);
    else window.history.pushState(state, '', hash);
    applyRoute(parseHash(hash));
  }, [applyRoute, saveScrollPosition]);
  const openQueueFrom = useCallback(trigger => {
    queueFocusRef.current = trigger;
    go(withQueueHash(currentPath(), true));
  }, [go]);
  const openQueue = useCallback(() => openQueueFrom(queueButtonRef.current), [openQueueFrom]);
  const openLater = useCallback(event => {
    setQueueTab('later');
    if (queuePresent) return;
    openQueueFrom(event.currentTarget);
  }, [openQueueFrom, queuePresent]);
  const closeQueue = useCallback(() => {
    const depth = Number(window.history.state?.nioDepth) || 0;
    if (parseHash(currentPath()).queueOpen && depth > 0) {
      setQueueClosing(true);
      window.history.back();
      return;
    }
    setQueueClosing(true);
    go(closeQueueHash(currentPath()), { replace: true });
  }, [go]);
  const goBack = useCallback(() => {
    const depth = Number(window.history.state?.nioDepth) || 0;
    if (route.queueOpen) {
      if (depth > 0) window.history.back();
      else closeQueue();
      return;
    }
    if (depth > 0) {
      window.history.back();
      return;
    }
    if (route.screen === 'search') go('/', { replace: true });
    else if (route.screen === 'album') go('/albums', { replace: true });
    else if (route.screen !== 'home') go('/', { replace: true });
  }, [closeQueue, go, route]);
  const openAlbums = useCallback(() => go('/albums'), [go]);
  const updateSearchQuery = useCallback(query => {
    const raw = currentPath();
    const [path, queryString = ''] = raw.split('?');
    const params = new URLSearchParams(queryString);
    if (query) params.set('q', query);
    else params.delete('q');
    const serialized = params.toString();
    const next = `${path === '/search' ? path : '/search'}${serialized ? `?${serialized}` : ''}`;
    const state = { ...(window.history.state || {}), nioApp: true, nioDepth: Number(window.history.state?.nioDepth) || 0 };
    window.history.replaceState(state, '', next);
    applyRoute(parseHash(next));
  }, [applyRoute]);
  const retryCatalog = useCallback(() => {
    refreshCatalog({ showLoading: true, force: true });
  }, [refreshCatalog]);

  const stopLive = useCallback(() => setLiveId(null), []);
  const playLive = useCallback(episode => {
    if (!episode.audioUrl) return;
    if (liveId === episode.id) return stopLive();
    const audio = audioRef.current;
    audio?.pause();
    setIsPlaying(false);
    setPlayer(previous => ({
      ...previous,
      isPlaying: false,
      positionSeconds: audio?.currentTime || previous.positionSeconds,
    }));
    setLiveId(episode.id);
  }, [liveId, stopLive]);

  const startPlayback = useCallback((episode, visibleQueue = null) => {
    if (!episode) return;
    setLiveId(null);
    if (isLoopingEpisode(episode) && sleepTimerRef.current?.mode === 'episode-end') setSleepTimer(null);
    setAudioError(null);
    if (!episode.audioUrl) {
      setPlaybackFailure('该节目没有可播放音频，请稍后重试');
      setPlayer(previous => {
        let next = previous;
        if (visibleQueue?.length) next = enqueueEpisodes(next, visibleQueue);
        next = selectEpisode(next, episode, next.queue);
        return { ...next, isPlaying: false };
      });
      return;
    }
    if (!canPlayAudioUrl(episode.audioUrl)) {
      setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
      setPlayer(previous => {
        let next = previous;
        if (visibleQueue?.length) next = enqueueEpisodes(next, visibleQueue);
        next = selectEpisode(next, episode, next.queue);
        return { ...next, isPlaying: false };
      });
      return;
    }
    const sameEpisode = playerRef.current.currentEpisode?.id === episode.id;
    if (audioRef.current) {
      if (sameEpisode) {
        try { audioRef.current.currentTime = 0; } catch { /* media may not be ready */ }
      }
      const playingId = episode.id;
      applyEpisodeToAudio(audioRef.current, episode, { play: true })
        ?.catch(() => {
          if (playerRef.current.currentEpisode?.id !== playingId) return;
          setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
        });
    }
    setPlayer(previous => {
      let next = previous;
      if (visibleQueue?.length) next = enqueueEpisodes(next, visibleQueue);
      next = selectEpisode(next, episode, next.queue);
      return { ...next, history: recordHistory(previous.history, episode), isPlaying: true };
    });
    setIsPlaying(true);
  }, [setPlaybackFailure]);

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !player.currentEpisode) return;
    setLiveId(null);
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      setPlayer(previous => ({ ...previous, isPlaying: false }));
      savePlayer({ ...playerRef.current, isPlaying: false }, true);
    } else {
      const result = audio.play();
      result?.catch(() => setPlaybackFailure(unsupportedAudioMessage(player.currentEpisode?.audioUrl)));
      setIsPlaying(true);
      setPlayer(previous => ({ ...previous, isPlaying: true }));
    }
  }, [isPlaying, player, savePlayer, setPlaybackFailure]);

  const handleEnded = useCallback(() => {
    const previous = playerRef.current;
    const completedEpisode = previous.currentEpisode;
    if (completedEpisode) removeFromLater(completedEpisode.id);
    if (sleepTimerRef.current?.mode === 'episode-end') {
      setSleepTimer(null);
      setPlayer(state => ({ ...state, isPlaying: false }));
      setIsPlaying(false);
      return;
    }
    let next = previous;
    let cursor = previous.queueIndex + 1;
    while (cursor < previous.queue.length) {
      const candidate = previous.queue[cursor];
      if (candidate?.audioUrl) {
        next = {
          ...previous,
          queueIndex: cursor,
          currentEpisode: candidate,
          positionSeconds: 0,
          durationSeconds: 0,
          error: null,
        };
        break;
      }
      cursor += 1;
    }
    if (next === previous) next = { ...previous, isPlaying: false };
    const hasNext = Boolean(next.currentEpisode && next.currentEpisode.id !== previous.currentEpisode?.id);
    if (hasNext && audioRef.current) {
      const playingId = next.currentEpisode.id;
      applyEpisodeToAudio(audioRef.current, next.currentEpisode, { play: true, seekSeconds: 0 })
        ?.catch(() => {
          if (playerRef.current.currentEpisode?.id !== playingId) return;
          setPlaybackFailure(unsupportedAudioMessage(next.currentEpisode.audioUrl));
        });
    }
    setPlayer({
      ...next,
      history: hasNext ? recordHistory(previous.history, next.currentEpisode) : previous.history,
      isPlaying: hasNext,
    });
    setIsPlaying(hasNext);
  }, [removeFromLater, setPlaybackFailure]);

  const resumePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !playerRef.current.currentEpisode) return;
    setLiveId(null);
    const result = audio.play();
    result?.catch(() => setPlaybackFailure(unsupportedAudioMessage(playerRef.current.currentEpisode?.audioUrl)));
    setIsPlaying(true);
    setPlayer(previous => ({ ...previous, isPlaying: true }));
  }, [setPlaybackFailure]);

  const seekBySeconds = useCallback(delta => {
    const audio = audioRef.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) ? audio.duration : Number.MAX_SAFE_INTEGER;
    const next = Math.min(Math.max((audio.currentTime || 0) + delta, 0), max);
    try { audio.currentTime = next; } catch { /* media may not be ready */ }
    setPlayer(previous => ({ ...previous, positionSeconds: next }));
  }, []);

  const playAdjacent = useCallback(direction => {
    const { queue, queueIndex } = playerRef.current;
    if (!queue.length) return;
    let cursor = queueIndex + direction;
    while (cursor >= 0 && cursor < queue.length) {
      const candidate = queue[cursor];
      if (candidate?.audioUrl) {
        startPlayback(candidate, queue);
        return;
      }
      cursor += direction;
    }
  }, [startPlayback]);

  // 睡眠定时:分钟模式倒计时,到点暂停；回到前台时重算（后台 setTimeout 会被节流/冻结）
  useEffect(() => {
    if (!sleepTimer || sleepTimer.mode !== 'minutes') return undefined;
    const arm = () => {
      if (sleepTimeoutRef.current) window.clearTimeout(sleepTimeoutRef.current);
      const remaining = Math.max(0, sleepTimer.deadline - Date.now());
      sleepTimeoutRef.current = window.setTimeout(() => {
        sleepTimeoutRef.current = null;
        setSleepTimer(null);
        setLiveId(null);
        audioRef.current?.pause();
      }, remaining);
    };
    arm();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') arm();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (sleepTimeoutRef.current) {
        window.clearTimeout(sleepTimeoutRef.current);
        sleepTimeoutRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sleepTimer]);

  // Media Session:锁屏/控制中心/蓝牙车机的元数据与播放控制
  useEffect(() => {
    const episode = liveEpisode || player.currentEpisode;
    if (!episode || !('mediaSession' in navigator)) return undefined;
    const session = navigator.mediaSession;
    try {
      session.metadata = new MediaMetadata({
        title: episode.title,
        artist: episode.albumName || 'NIO Radio',
        album: episode.albumName || 'NIO Radio',
        artwork: episode.albumPic ? [{ src: episode.albumPic, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
    } catch { /* 某些环境不支持 MediaMetadata */ }
    const handlers = liveEpisode ? { pause: stopLive, stop: stopLive } : {
      play: () => resumePlayback(),
      pause: () => audioRef.current?.pause(),
      seekbackward: () => seekBySeconds(-10),
      seekforward: () => seekBySeconds(10),
      previoustrack: () => playAdjacent(-1),
      nexttrack: () => playAdjacent(1),
    };
    for (const [action, handler] of Object.entries(handlers)) {
      try { session.setActionHandler(action, handler); } catch { /* 平台不支持的动作 */ }
    }
    return () => {
      for (const action of Object.keys(handlers)) {
        try { session.setActionHandler(action, null); } catch { /* noop */ }
      }
    };
  }, [liveEpisode, player.currentEpisode, resumePlayback, seekBySeconds, playAdjacent, stopLive]);

  // Media Session:进度同步(锁屏进度条)
  useEffect(() => {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    try {
      if (liveEpisode) {
        navigator.mediaSession.setPositionState();
        return;
      }
      navigator.mediaSession.setPositionState({
        duration: player.durationSeconds || 0,
        position: player.positionSeconds || 0,
      });
    } catch { /* duration 未就绪时浏览器会抛错 */ }
  }, [liveEpisode, player.positionSeconds, player.durationSeconds]);

  const setSleepMode = useCallback(mode => {
    if (!mode) {
      setSleepTimer(null);
      return;
    }
    if (mode === 'episode-end') {
      setSleepTimer({ mode: 'episode-end' });
      return;
    }
    const minutes = Number(mode);
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    setSleepTimer({ mode: 'minutes', minutes, deadline: sleepDeadline(minutes) });
  }, []);

  const shareEpisode = useCallback(async episode => {
    if (!episode || !Number(episode.albumId)) return 'none';
    const url = `${window.location.origin}/album/${episode.albumId}?ep=${episode.id}`;
    const text = `${episode.title} · ${episode.albumName || 'NIO Radio'}`;
    if (navigator.share) {
      try { await navigator.share({ title: text, text, url }); return 'shared'; } catch { return 'cancelled'; }
    }
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(`${text} ${url}`); return 'copied'; } catch { return 'none'; }
    }
    return 'none';
  }, []);

  const openSearch = useCallback(() => go('/search'), [go]);
  const openFavorites = useCallback(() => go('/favorites'), [go]);
  const openAlbum = useCallback(id => go(`/album/${id}`), [go]);
  const playAll = useCallback(episodes => startPlayback(episodes[0], episodes), [startPlayback]);
  const playQueueEpisode = useCallback(episode => startPlayback(episode, playerRef.current.queue), [startPlayback]);
  const playLaterEpisode = useCallback(episode => startPlayback(episode, laterEpisodesRef.current), [startPlayback]);
  const playNextEpisode = useCallback(episode => setPlayer(previous => insertNext(previous, episode)), []);
  const removeQueueEpisode = useCallback(id => setPlayer(previous => removeFromQueue(previous, id)), []);
  const updatePosition = event => {
    const position = Number(event.currentTarget.value);
    if (!Number.isFinite(position)) return;
    const audio = audioRef.current;
    if (audio) {
      try { audio.currentTime = position; } catch { /* media may not be ready */ }
    }
    setPlayer(previous => ({ ...previous, positionSeconds: position }));
  };
  const catalog = useMemo(() => playableCatalog(catalogState.catalog), [catalogState.catalog]);
  const updatedAlbums = useMemo(() => selectUpdatedAlbums(catalog?.albums || [], favoriteAlbums, albumsSeenAt), [catalog, favoriteAlbums, albumsSeenAt]);
  const currentAlbum = catalog?.albums.find(album => album.id === route.albumId);
  const routeViewKey = screenRouteKey(route);
  const hasCatalog = Boolean(catalogState.catalog);
  const loopingCurrentEpisode = isLoopingEpisode(player.currentEpisode);

  // Keep the previous episode available while the desktop player exits.
  const backgroundInert = queuePresent ? true : undefined;
  // oxlint-disable-next-line react/refs
  const miniPlayer = playerVisible ? <MiniPlayer player={player.currentEpisode ? player : { ...player, currentEpisode: lastEpisodeRef.current }} audioRef={audioRef} isPlaying={isPlaying} audioError={audioError} favoriteIds={favoriteAlbums} onToggleFavorite={toggleAlbumFavorite} onToggle={togglePlayback} onAdjacent={playAdjacent} onRetry={retryPlayback} onOpenQueue={openQueue} queueButtonRef={queueButtonRef} onSeek={updatePosition} isClosing={playerClosing} onExited={handlePlayerExited} inert={backgroundInert} /> : null;

  return (
    <main ref={appRef} className="app">
      {desktopLayout ? (
        <DesktopNav
          route={route}
          laterActive={queuePresent && queueTab === 'later'}
          onHome={() => go('/')}
          onSearch={openSearch}
          onLater={openLater}
          onFavorites={openFavorites}
          updatesCount={updatedAlbums.length}
          showInstall={Boolean(installPrompt)}
          onInstall={promptInstall}
          inert={backgroundInert}
        />
      ) : null}
      <div className="app-content" inert={backgroundInert}>
        {!hasCatalog ? <div className="full-state">
          {catalogState.loading ? <><div className="loading-dot" /><p>正在准备 NIO Radio…</p></> : <><CircleAlert size={28} /><h1>目录暂时无法加载</h1><p>请检查网络后重试，已缓存的节目仍可继续播放。</p><button type="button" className="primary-button" onClick={retryCatalog}><RotateCcw size={17} />重新加载</button></>}
        </div> : <div key={routeViewKey} className="route-view" data-route-motion={routeMotion}>
          {route.screen === 'home' ? <HomeScreen catalog={catalog} daytimeEpisodes={daytimeEpisodes} liveEpisodes={liveEpisodes} liveId={liveId} onPlayLive={playLive} player={player} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} onPlay={startPlayback} onPlayAll={playAll} onResume={resumePlayback} onTogglePlayback={togglePlayback} onOpenAlbums={openAlbums} onOpenFavorites={openFavorites} updatesCount={updatedAlbums.length} /> : null}
          {route.screen === 'albums' ? <AlbumsScreen catalog={catalog} onBack={goBack} onSearch={openSearch} onOpenAlbum={openAlbum} favoriteIds={favoriteAlbums} onToggleFavorite={toggleAlbumFavorite} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} /> : null}
          {route.screen === 'search' ? <SearchScreen catalog={catalog} searchQuery={route.searchQuery} onBack={goBack} onQueryChange={updateSearchQuery} onOpenAlbum={openAlbum} pinnedFirst={desktopLayout} favoriteIds={favoriteAlbums} onToggleFavorite={toggleAlbumFavorite} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} /> : null}
          {route.screen === 'favorites' ? <FavoritesScreen catalog={catalog} favoriteIds={favoriteAlbums} updatedAlbums={updatedAlbums} onToggleFavorite={toggleAlbumFavorite} onOpenAlbum={openAlbum} onBack={goBack} onBrowse={openSearch} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} /> : null}
          {route.screen === 'album' && currentAlbum ? <AlbumScreen album={currentAlbum} episodeId={route.episodeId} onBack={goBack} onPlay={startPlayback} onAddLater={addToLater} /> : null}
          {route.screen === 'album' && !currentAlbum ? <div className="full-state"><h1>专辑不存在</h1><button type="button" className="secondary-button" onClick={() => go('/')}>返回首页</button></div> : null}
        </div>}
      </div>
      <audio ref={audioRef} loop={loopingCurrentEpisode} playsInline preload="metadata" onLoadedMetadata={event => { const duration = event.currentTarget?.duration || 0; const { positionSeconds } = playerRef.current; if (!resumeSeekAppliedRef.current && canResume(positionSeconds, duration)) { try { event.currentTarget.currentTime = positionSeconds; } catch { /* media may not be ready */ } resumeSeekAppliedRef.current = true; } setPlayer(previous => ({ ...previous, durationSeconds: duration || previous.durationSeconds })); }} onTimeUpdate={event => { const position = event.currentTarget?.currentTime || 0; if (position > 0) playerRef.current = { ...playerRef.current, positionSeconds: position }; savePlayer(playerRef.current); if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return; try { navigator.mediaSession.setPositionState({ duration: event.currentTarget.duration || playerRef.current.durationSeconds || 0, position }); } catch { /* duration 未就绪时浏览器会抛错 */ } }} onPlay={() => { setIsPlaying(true); setAudioError(null); setPlayer(previous => ({ ...previous, isPlaying: true })); }} onPause={event => { if (event.currentTarget?.ended) return; const position = event.currentTarget?.currentTime || 0; setIsPlaying(false); setPlayer(previous => ({ ...previous, isPlaying: false, positionSeconds: position || previous.positionSeconds })); }} onError={() => setPlaybackFailure('音频加载失败，请检查网络后重试')} onEnded={handleEnded} />
      {liveEpisode ? <LivePlayer key={liveEpisode.id} episode={liveEpisode} onStop={stopLive} inert={backgroundInert} /> : miniPlayer}
      {queuePresent ? <QueueSheet queue={player.queue} history={player.history} currentEpisodeId={player.currentEpisode?.id} laterEpisodes={laterEpisodes} activeTab={queueTab} setActiveTab={setQueueTab} isClosing={queueClosing} onExited={handleQueueExited} onClose={closeQueue} onPlay={playQueueEpisode} onPlayLater={playLaterEpisode} onPlayNext={playNextEpisode} onRemove={removeQueueEpisode} catalog={catalog} onAddLater={addToLater} onRemoveLater={removeFromLater} onMoveLater={moveFromLater} sleepTimer={sleepTimer} onSetSleepTimer={setSleepMode} allowEpisodeEnd={!loopingCurrentEpisode} onShareEpisode={shareEpisode} /> : null}
    </main>
  );
}
