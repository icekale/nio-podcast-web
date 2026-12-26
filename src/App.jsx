import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { loadCatalog, normalizeCatalog, playableCatalog, readCachedCatalog, selectUpdatedAlbums } from './catalog';
import { closeQueueHash, currentPath, parseHash, withQueueHash } from './router';
import { sleepDeadline } from './playbackPrefs';
import { isLoopingEpisode } from './customAlbums';
import { DAYTIME_REFRESH_MS, getDaytimeEpisodes } from './api';
import {
  PLAYER_STORAGE_KEY,
  createPlayerState,
  enqueueEpisodes,
  insertNext,
  recordHistory,
  removeFromQueue,
  restorePlayerState,
  sameEpisodeList,
  selectEpisode,
  serializePlayerState,
} from './playerState';
import {
  LATER_PLAYBACK_STORAGE_KEY,
  addLaterEpisode,
  moveLaterEpisode,
  parseLaterEpisodes,
  readLaterEpisodes,
  removeLaterEpisode,
  writeLaterEpisodes,
} from './laterPlayback';
import { ALBUM_SEEN_STORAGE_KEY, parseAlbumsSeenAt, readAlbumsSeenAt } from './albumSeen';
import { FAVORITE_ALBUMS_STORAGE_KEY, parseFavoriteAlbums, readFavoriteAlbums, writeFavoriteAlbums } from './favoriteAlbums';
import { routeMotionFor, sameRoute, screenRouteKey } from './routeUtils';
import { applyScrollPosition, readCurrentScroll, readScrollPositions, scrollKeyForPath, writeScrollPositions } from './scrollPositions';
import { DesktopNav } from './components/DesktopNav';
import { LivePlayer } from './components/LivePlayer';
import { MiniPlayer } from './components/MiniPlayer';
import { QueueSheet } from './components/QueueSheet';
import { applyEpisodeToAudio, canPlayAudioUrl, unsupportedAudioMessage } from './iosSupport';
import { useDesktopLayout } from './hooks/useDesktopLayout';
import { useListeningTime } from './hooks/useListeningTime';
import { useScrollHidden } from './hooks/useScrollHidden';
import { AlbumScreen } from './screens/AlbumScreen';
import { AlbumsScreen } from './screens/AlbumsScreen';
import { FavoritesScreen } from './screens/FavoritesScreen';
import { HomeScreen } from './screens/HomeScreen';
import { SearchScreen } from './screens/SearchScreen';
import { EpisodeLibrary, resumePoint, useEpisodeLibrary } from './episodeLibrary';
import { storedMap, useStored } from './hooks/useStored';
import './App.css';

const CATALOG_REFRESH_COOLDOWN_MS = 5 * 60 * 1000;
const PLAYBACK_TIMEOUT_MS = 15 * 1000;
const ANNOUNCEMENT_DEBOUNCE_MS = 400;
const PLAYBACK_TIMEOUT_MESSAGE = '音频加载失败，请检查网络后重试';

function readStoredPlayer() {
  try {
    const stored = restorePlayerState(window.localStorage.getItem(PLAYER_STORAGE_KEY));
    return stored.updatedAt ? stored : { ...stored, updatedAt: Date.now() };
  } catch {
    return { ...createPlayerState(), updatedAt: Date.now() };
  }
}

function sameIdList(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function storageEventValue(event) {
  if (typeof event.newValue === 'string') return event.newValue;
  try { return window.localStorage.getItem(event.key); } catch { return null; }
}

export default function App({ initialCatalog = null }) {
  const desktopLayout = useDesktopLayout();
  const [installPrompt, setInstallPrompt] = useState(null);
  const [route, setRoute] = useState(() => parseHash());
  const routeViewKey = screenRouteKey(route);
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
  const [upcomingEpisodes, setUpcomingEpisodes] = useState([]);
  const [liveId, setLiveId] = useState(null);
  const liveEpisode = liveEpisodes.find(episode => episode.id === liveId);
  const [player, setPlayer] = useState(readStoredPlayer);
  const [laterEpisodes, setLaterEpisodes] = useState(readLaterEpisodes);
  const [favoriteAlbums, setFavoriteAlbums] = useState(readFavoriteAlbums);
  const [albumsSeenAt, setAlbumsSeenAt] = useState(readAlbumsSeenAt);
  const [readTimes, setReadTimes] = useStored('nio_subscription_reads_v1', storedMap);
  const markRead = useCallback(albums => {
    setReadTimes(previous => {
      const next = { ...previous };
      for (const album of albums) {
        next[album.id] = Math.max(Number(next[album.id]) || 0, Number(album.latestEpisode?.onlineTime) || Date.now());
      }
      return next;
    });
  }, [setReadTimes]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioError, setAudioError] = useState(null);
  const [playbackStatus, setPlaybackStatus] = useState('idle');
  const [progressPosition, setProgressPosition] = useState(() => player.positionSeconds || 0);
  const [announcement, setAnnouncement] = useState('');
  const [queueTab, setQueueTab] = useState('queue');
  const audioRef = useRef(null);
  useListeningTime(audioRef, player.currentEpisode);
  const appRef = useRef(null);
  const playerRef = useRef(player);
  const laterEpisodesRef = useRef(laterEpisodes);
  const favoriteAlbumsRef = useRef(favoriteAlbums);
  const playbackStatusRef = useRef('idle');
  const playbackAttemptRef = useRef(0);
  const playbackTimerRef = useRef(null);
  const lastProgressTickRef = useRef(null);
  const announcementTimerRef = useRef(null);
  const queueButtonRef = useRef(null);
  const lastSavedAt = useRef(0);
  const resumeSeekAppliedRef = useRef(false);
  const [scrollPositions] = useState(readScrollPositions);
  const activeScrollKeyRef = useRef(scrollKeyForPath(currentPath()));
  const pendingScrollRestoreRef = useRef(null);
  const lastAppliedScrollRef = useRef(0);
  const lastAppliedWindowScrollRef = useRef(0);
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
  const playerLoading = playbackStatus === 'loading' || playbackStatus === 'buffering';
  const playerHidden = useScrollHidden({
    enabled: !desktopLayout && Boolean(player.currentEpisode) && playerVisible,
    resetKey: `${routeViewKey}|${player.currentEpisode?.id ?? ''}`,
    blocked: playerLoading || Boolean(audioError),
  });

  useLayoutEffect(() => {
    playerRef.current = player;
  }, [player]);

  useLayoutEffect(() => {
    laterEpisodesRef.current = laterEpisodes;
    favoriteAlbumsRef.current = favoriteAlbums;
    sleepTimerRef.current = sleepTimer;
  }, [favoriteAlbums, laterEpisodes, sleepTimer]);

  const updatePlayer = useCallback(updater => {
    setPlayer(previous => {
      const next = typeof updater === 'function' ? updater(previous) : updater;
      if (!next || next === previous) return previous;
      return { ...next, updatedAt: Math.max(Date.now(), (Number(previous.updatedAt) || 0) + 1) };
    });
  }, []);

  const announce = useCallback(message => {
    if (!message) return;
    if (announcementTimerRef.current) window.clearTimeout(announcementTimerRef.current);
    announcementTimerRef.current = window.setTimeout(() => {
      announcementTimerRef.current = null;
      setAnnouncement(message);
    }, ANNOUNCEMENT_DEBOUNCE_MS);
  }, []);

  const library = useEpisodeLibrary(announce);
  const { remember, progress, speed } = library;
  const playbackRate = isLoopingEpisode(player.currentEpisode) ? 1 : speed;
  useEffect(() => {
    const audio = audioRef.current;
    audio.defaultPlaybackRate = playbackRate;
    audio.playbackRate = playbackRate;
  }, [playbackRate, player.currentEpisode?.id]);

  useEffect(() => () => {
    if (announcementTimerRef.current) window.clearTimeout(announcementTimerRef.current);
  }, []);

  useEffect(() => {
    lastProgressTickRef.current = null;
    setProgressPosition(player.positionSeconds || 0);
  }, [player.currentEpisode?.id, player.positionSeconds]);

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
    activeScrollKeyRef.current = scrollKeyForPath(currentPath());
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
        const { episodes, liveEpisodes: streams = [], upcomingEpisodes: upcoming = [] } = await getDaytimeEpisodes();
        if (disposed) return;
        if (episodes.length) setDaytimeEpisodes(previous => sameEpisodeList(previous, episodes) ? previous : episodes);
        setLiveEpisodes(previous => sameEpisodeList(previous, streams) ? previous : streams);
        setUpcomingEpisodes(previous => sameEpisodeList(previous, upcoming) ? previous : upcoming);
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

  const saveScrollPosition = useCallback((key = activeScrollKeyRef.current) => {
    if (pendingScrollRestoreRef.current || !scrollPositions || !key) return;
    const position = readCurrentScroll();
    if (scrollPositions.get(key) === position) return;
    scrollPositions.set(key, position);
    writeScrollPositions(scrollPositions);
  }, [scrollPositions]);

  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    if (!window.history.state?.nioApp) {
      window.history.replaceState({ ...(window.history.state || {}), nioApp: true, nioDepth: 0 }, '', window.location.href);
    }
    const handleRouteChange = () => {
      const nextRoute = parseHash();
      if (!sameRoute(routeRef.current, nextRoute)) saveScrollPosition();
      if (String(window.location.hash || '').startsWith('#/')) {
        const state = { ...(window.history.state || {}), nioApp: true, nioDepth: Number(window.history.state?.nioDepth) || 0 };
        window.history.replaceState(state, '', currentPath());
      }
      applyRoute(nextRoute);
    };
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    if (String(window.location.hash || '').startsWith('#/')) handleRouteChange();
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
      window.history.scrollRestoration = previousRestoration;
    };
  }, [applyRoute, saveScrollPosition]);

  useLayoutEffect(() => {
    const key = scrollKeyForPath(currentPath());
    const saved = scrollPositions.get(key) || 0;
    pendingScrollRestoreRef.current = null;
    applyScrollPosition(saved);
    lastAppliedScrollRef.current = readCurrentScroll();
    lastAppliedWindowScrollRef.current = Number(window.scrollY) || 0;
    if (saved > 0 && route.screen === 'album') {
      pendingScrollRestoreRef.current = { key, position: saved };
    }
  }, [route.screen, routeViewKey, scrollPositions]);

  useEffect(() => {
    let frame = 0;
    const record = () => {
      frame = 0;
      if (pendingScrollRestoreRef.current) return;
      saveScrollPosition();
    };
    const handleScroll = () => {
      if (pendingScrollRestoreRef.current) {
        const movedDocument = Math.abs(readCurrentScroll() - lastAppliedScrollRef.current) > 1;
        const movedWindow = Math.abs((Number(window.scrollY) || 0) - lastAppliedWindowScrollRef.current) > 1;
        if (movedDocument || movedWindow) pendingScrollRestoreRef.current = null;
      }
      if (frame) return;
      frame = window.requestAnimationFrame(record);
    };
    const flush = () => {
      if (pendingScrollRestoreRef.current) return;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      saveScrollPosition();
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      if (!pendingScrollRestoreRef.current) saveScrollPosition();
    };
  }, [saveScrollPosition]);

  const handleAlbumEpisodesRendered = useCallback(() => {
    const pending = pendingScrollRestoreRef.current;
    if (!pending) return;
    pendingScrollRestoreRef.current = null;
    applyScrollPosition(pending.position);
    lastAppliedScrollRef.current = readCurrentScroll();
    lastAppliedWindowScrollRef.current = Number(window.scrollY) || 0;
  }, []);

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
    const nextUpdatedAt = Number(next?.updatedAt) || 0;
    let storedRaw = null;
    let storedUpdatedAt = 0;
    try {
      storedRaw = window.localStorage.getItem(PLAYER_STORAGE_KEY);
      if (storedRaw) storedUpdatedAt = Number(JSON.parse(storedRaw)?.updatedAt) || 0;
    } catch { /* optional persistence */ }
    if (storedUpdatedAt > nextUpdatedAt) return;
    const serialized = serializePlayerState(next, nextUpdatedAt || now);
    if (serialized === storedRaw) {
      lastSavedAt.current = now;
      return;
    }
    try {
      window.localStorage.setItem(PLAYER_STORAGE_KEY, serialized);
      lastSavedAt.current = now;
    } catch { /* optional persistence */ }
  }, []);

  const readLatestLater = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(LATER_PLAYBACK_STORAGE_KEY);
      if (raw != null) return parseLaterEpisodes(raw);
    } catch { /* fall back to the in-memory queue */ }
    return laterEpisodesRef.current;
  }, []);

  const addToLater = useCallback(episode => {
    const latest = readLatestLater();
    const result = addLaterEpisode(latest, episode);
    if (!result.added) {
      laterEpisodesRef.current = result.items;
      setLaterEpisodes(previous => sameEpisodeList(previous, result.items) ? previous : result.items);
      announce(result.reason === 'limit' ? '稍后播放已满，无法添加' : `已在稍后播放：${episode.title}`);
      return { ...result, persisted: true };
    }
    laterEpisodesRef.current = result.items;
    setLaterEpisodes(result.items);
    announce(`已添加到稍后播放：${episode.title}`);
    return { added: true, persisted: writeLaterEpisodes(result.items) };
  }, [announce, readLatestLater]);

  const removeFromLater = useCallback(id => {
    const latest = readLatestLater();
    const removed = latest.find(episode => String(episode.id) === String(id))
      || laterEpisodesRef.current.find(episode => String(episode.id) === String(id));
    if (removed) announce(`已从稍后播放移除：${removed.title}`);
    const next = removeLaterEpisode(latest, id);
    if (next.length !== latest.length) writeLaterEpisodes(next);
    laterEpisodesRef.current = next;
    setLaterEpisodes(next);
  }, [announce, readLatestLater]);

  const moveFromLater = useCallback((fromIndex, toIndex) => {
    const latest = readLatestLater();
    const next = moveLaterEpisode(latest, fromIndex, toIndex);
    if (next === latest) return;
    writeLaterEpisodes(next);
    laterEpisodesRef.current = next;
    setLaterEpisodes(next);
  }, [readLatestLater]);

  const toggleAlbumFavorite = useCallback(albumId => {
    const id = Number(albumId);
    if (!Number.isFinite(id)) return;
    const current = favoriteAlbumsRef.current;
    let latest = current;
    try {
      const raw = window.localStorage.getItem(FAVORITE_ALBUMS_STORAGE_KEY);
      if (raw != null) latest = parseFavoriteAlbums(raw);
    } catch { /* fall back to the in-memory list */ }
    const next = current.includes(id)
      ? latest.filter(item => item !== id)
      : [id, ...latest.filter(item => item !== id)];
    if (!current.includes(id)) setReadTimes(previous => ({ ...previous, [id]: Date.now() }));
    writeFavoriteAlbums(next);
    favoriteAlbumsRef.current = next;
    setFavoriteAlbums(next);
  }, [setReadTimes]);

  const applyStoredPlayer = useCallback(next => {
    const previous = playerRef.current;
    if ((Number(next?.updatedAt) || 0) < (Number(previous?.updatedAt) || 0)) return;
    const episodeChanged = String(previous?.currentEpisode?.id ?? '') !== String(next?.currentEpisode?.id ?? '');
    playerRef.current = next;
    lastSavedAt.current = Date.now();
    setPlayer(next);
    if (episodeChanged) {
      setIsPlaying(false);
      setAudioError(null);
      playbackStatusRef.current = 'idle';
      setPlaybackStatus('idle');
    }
  }, []);

  const handleStorage = useCallback(event => {
    if (!event?.key) return;
    if (event.key === FAVORITE_ALBUMS_STORAGE_KEY) {
      const next = parseFavoriteAlbums(storageEventValue(event));
      favoriteAlbumsRef.current = next;
      setFavoriteAlbums(previous => sameIdList(previous, next) ? previous : next);
      return;
    }
    if (event.key === LATER_PLAYBACK_STORAGE_KEY) {
      const next = parseLaterEpisodes(storageEventValue(event));
      laterEpisodesRef.current = next;
      setLaterEpisodes(previous => sameEpisodeList(previous, next) ? previous : next);
      return;
    }
    if (event.key === PLAYER_STORAGE_KEY) {
      const raw = storageEventValue(event);
      if (raw == null) return;
      applyStoredPlayer(restorePlayerState(raw));
      return;
    }
    if (event.key === ALBUM_SEEN_STORAGE_KEY) {
      const legacy = parseAlbumsSeenAt(storageEventValue(event));
      setAlbumsSeenAt(legacy);
      if (legacy) setReadTimes(previous => {
        const next = { ...previous };
        for (const id of favoriteAlbumsRef.current) next[id] = Math.max(next[id] || 0, legacy);
        return next;
      });
    }
  }, [applyStoredPlayer, setReadTimes]);

  useEffect(() => {
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [handleStorage]);

  useEffect(() => {
    const missing = favoriteAlbums.filter(id => !readTimes[id]);
    if (!missing.length) return;
    const since = albumsSeenAt || Date.now();
    setReadTimes(previous => {
      const next = { ...previous };
      for (const id of missing) next[id] = since;
      return next;
    });
  }, [albumsSeenAt, favoriteAlbums, readTimes, setReadTimes]);

  useEffect(() => { savePlayer(player); }, [player, savePlayer]);
  useEffect(() => { savePlayer(playerRef.current, true); }, [player.currentEpisode?.id, savePlayer]);
  useEffect(() => {
    const save = () => {
      remember(playerRef.current);
      savePlayer(playerRef.current, true);
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [remember, savePlayer]);

  const setPlaybackFailure = useCallback(message => {
    setAudioError(message);
    setIsPlaying(false);
    updatePlayer(previous => ({ ...previous, isPlaying: false }));
    playbackStatusRef.current = 'error';
    setPlaybackStatus('error');
    if (playbackTimerRef.current) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    announce(`播放失败：${message}`);
  }, [announce, updatePlayer]);

  const clearPlaybackTimer = useCallback(() => {
    if (playbackTimerRef.current) {
      window.clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
  }, []);

  const armPlaybackTimer = useCallback(() => {
    const status = playbackStatusRef.current;
    if (status !== 'loading' && status !== 'buffering') return;
    clearPlaybackTimer();
    playbackTimerRef.current = window.setTimeout(() => {
      playbackTimerRef.current = null;
      if (playbackStatusRef.current !== 'loading' && playbackStatusRef.current !== 'buffering') return;
      setPlaybackFailure(PLAYBACK_TIMEOUT_MESSAGE);
    }, PLAYBACK_TIMEOUT_MS);
  }, [clearPlaybackTimer, setPlaybackFailure]);

  const changePlaybackStatus = useCallback(next => {
    // Starting to load begins a new attempt; older play() promises are stale.
    if (next === 'loading') playbackAttemptRef.current += 1;
    playbackStatusRef.current = next;
    setPlaybackStatus(next);
    if (next === 'loading' || next === 'buffering') armPlaybackTimer();
    else clearPlaybackTimer();
  }, [armPlaybackTimer, clearPlaybackTimer]);

  const trackPlaybackPromise = useCallback((result, episode) => {
    if (!result) return;
    const attempt = playbackAttemptRef.current;
    const playingId = episode?.id;
    result.then(() => {
      if (attempt !== playbackAttemptRef.current) return;
      if (playerRef.current.currentEpisode?.id !== playingId) return;
      if (playerRef.current.isPlaying) changePlaybackStatus('playing');
    }).catch(error => {
      // Calling load() aborts the previous pending play(); that is not a failure.
      if (attempt !== playbackAttemptRef.current || error?.name === 'AbortError') return;
      if (playerRef.current.currentEpisode?.id !== playingId) return;
      if (!playerRef.current.isPlaying) return;
      setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
    });
  }, [changePlaybackStatus, setPlaybackFailure]);

  useEffect(() => clearPlaybackTimer, [clearPlaybackTimer]);

  useEffect(() => {
    if (!player.currentEpisode && playbackStatusRef.current !== 'idle') changePlaybackStatus('idle');
  }, [changePlaybackStatus, player.currentEpisode]);

  const retryPlayback = useCallback(() => {
    setAudioError(null);
    const audio = audioRef.current;
    const { currentEpisode: episode, positionSeconds, durationSeconds } = playerRef.current;
    if (!audio || !episode) return;
    changePlaybackStatus('loading');
    setIsPlaying(true);
    updatePlayer(previous => ({ ...previous, isPlaying: true }));
    announce(`正在重试：${episode.title}`);
    resumeSeekAppliedRef.current = false;
    const result = applyEpisodeToAudio(audio, episode, { play: true, forceReload: true });
    if (positionSeconds > 0 && positionSeconds < durationSeconds) {
      try {
        audio.currentTime = positionSeconds;
        resumeSeekAppliedRef.current = true;
      } catch { /* metadata may not be ready; re-applied on loadedmetadata */ }
    } else {
      resumeSeekAppliedRef.current = true;
    }
    trackPlaybackPromise(result, episode);
  }, [announce, changePlaybackStatus, trackPlaybackPromise, updatePlayer]);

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
    if (shouldPlay) changePlaybackStatus('loading');
    resumeSeekAppliedRef.current = false;
    const result = applyEpisodeToAudio(audio, episode, { play: shouldPlay });
    if (positionSeconds > 0 && positionSeconds < durationSeconds) {
      try {
        audio.currentTime = positionSeconds;
        resumeSeekAppliedRef.current = true;
      } catch { /* metadata may not be ready; re-applied on loadedmetadata */ }
    } else {
      resumeSeekAppliedRef.current = true;
    }
    trackPlaybackPromise(result, episode);
  }, [changePlaybackStatus, player.currentEpisode?.id, setPlaybackFailure, trackPlaybackPromise]);

  const go = useCallback((hash, { replace = false } = {}) => {
    saveScrollPosition();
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
  const updateSearchQuery = useCallback((query, episodes) => {
    const raw = currentPath();
    const [path, queryString = ''] = raw.split('?');
    const params = new URLSearchParams(queryString);
    if (episodes === true) params.set('type', 'episodes');
    if (episodes === false) params.delete('type');
    if (query) params.set('q', query);
    else params.delete('q');
    const serialized = params.toString();
    const next = `${path === '/search' ? path : '/search'}${serialized ? `?${serialized}` : ''}`;
    const state = { ...(window.history.state || {}), nioApp: true, nioDepth: Number(window.history.state?.nioDepth) || 0 };
    saveScrollPosition();
    window.history.replaceState(state, '', next);
    applyRoute(parseHash(next));
  }, [applyRoute, saveScrollPosition]);
  const retryCatalog = useCallback(() => {
    refreshCatalog({ showLoading: true, force: true });
  }, [refreshCatalog]);

  const stopLive = useCallback(() => {
    setLiveId(null);
    announce('已停止直播');
  }, [announce]);
  const playLive = useCallback(episode => {
    if (!episode.audioUrl) return;
    if (liveId === episode.id) return stopLive();
    const audio = audioRef.current;
    audio?.pause();
    setIsPlaying(false);
    changePlaybackStatus('idle');
    updatePlayer(previous => ({
      ...previous,
      isPlaying: false,
      positionSeconds: audio?.currentTime || previous.positionSeconds,
    }));
    setLiveId(episode.id);
    announce(`正在播放直播：${episode.title}`);
  }, [announce, changePlaybackStatus, liveId, stopLive, updatePlayer]);

  const startPlayback = useCallback((episode, visibleQueue = null, offset = null) => {
    if (!episode) return;
    const current = playerRef.current;
    const same = current.currentEpisode?.id === episode.id;
    remember(current);
    const saved = progress[episode.id];
    const position = offset ?? (same && !audioRef.current?.ended ? current.positionSeconds : resumePoint(saved));
    const duration = (same && current.durationSeconds) || saved?.duration || Number(episode.duration) / 1000 || 0;
    setLiveId(null);
    if (isLoopingEpisode(episode) && sleepTimerRef.current?.mode === 'episode-end') setSleepTimer(null);
    setAudioError(null);
    if (!episode.audioUrl) {
      setPlaybackFailure('该节目没有可播放音频，请稍后重试');
      updatePlayer(previous => {
        let next = previous;
        if (visibleQueue?.length) next = enqueueEpisodes(next, visibleQueue);
        next = selectEpisode(next, episode, next.queue);
        return { ...next, isPlaying: false };
      });
      return;
    }
    if (!canPlayAudioUrl(episode.audioUrl)) {
      setPlaybackFailure(unsupportedAudioMessage(episode.audioUrl));
      updatePlayer(previous => {
        let next = previous;
        if (visibleQueue?.length) next = enqueueEpisodes(next, visibleQueue);
        next = selectEpisode(next, episode, next.queue);
        return { ...next, isPlaying: false };
      });
      return;
    }
    changePlaybackStatus('loading');
    if (audioRef.current) {
      resumeSeekAppliedRef.current = position === 0;
      trackPlaybackPromise(applyEpisodeToAudio(audioRef.current, episode, { play: true, seekSeconds: position }), episode);
    }
    updatePlayer(previous => {
      const base = visibleQueue?.length ? enqueueEpisodes(previous, visibleQueue) : previous;
      const next = selectEpisode(base, episode, base.queue);
      return {
        ...next, history: recordHistory(previous.history, episode), isPlaying: true,
        positionSeconds: position, durationSeconds: duration,
      };
    });
    setIsPlaying(true);
    announce(`正在播放：${episode.title}`);
  }, [announce, changePlaybackStatus, progress, remember, setPlaybackFailure, trackPlaybackPromise, updatePlayer]);

  const pausePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const episode = playerRef.current.currentEpisode;
    audio.pause();
    setIsPlaying(false);
    updatePlayer(previous => ({ ...previous, isPlaying: false }));
    changePlaybackStatus('idle');
    savePlayer({ ...playerRef.current, isPlaying: false }, true);
    if (episode) announce(`已暂停：${episode.title}`);
  }, [announce, changePlaybackStatus, savePlayer, updatePlayer]);

  const togglePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !player.currentEpisode || liveId != null) return;
    if (isPlaying) {
      pausePlayback();
    } else {
      const episode = player.currentEpisode;
      changePlaybackStatus('loading');
      trackPlaybackPromise(audio.play(), episode);
      setIsPlaying(true);
      updatePlayer(previous => ({ ...previous, isPlaying: true }));
      announce(`继续播放：${episode.title}`);
    }
  }, [announce, changePlaybackStatus, isPlaying, liveId, pausePlayback, player.currentEpisode, trackPlaybackPromise, updatePlayer]);

  const handleEnded = useCallback(() => {
    const previous = playerRef.current;
    const completedEpisode = previous.currentEpisode;
    remember(previous, true);
    if (completedEpisode) removeFromLater(completedEpisode.id);
    if (sleepTimerRef.current?.mode === 'episode-end') {
      setSleepTimer(null);
      updatePlayer(state => ({ ...state, positionSeconds: 0, isPlaying: false }));
      setIsPlaying(false);
      changePlaybackStatus('idle');
      announce('睡眠定时结束，已暂停播放');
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
          positionSeconds: resumePoint(progress[candidate.id]),
          durationSeconds: progress[candidate.id]?.duration || Number(candidate.duration) / 1000 || 0,
          error: null,
        };
        break;
      }
      cursor += 1;
    }
    if (next === previous) next = { ...previous, positionSeconds: 0, isPlaying: false };
    const hasNext = Boolean(next.currentEpisode && next.currentEpisode.id !== previous.currentEpisode?.id);
    if (hasNext) {
      resumeSeekAppliedRef.current = !next.positionSeconds;
      changePlaybackStatus('loading');
      if (audioRef.current) {
        trackPlaybackPromise(
          applyEpisodeToAudio(audioRef.current, next.currentEpisode, { play: true, seekSeconds: next.positionSeconds }),
          next.currentEpisode,
        );
      }
      announce(`自动播放下一集：${next.currentEpisode.title}`);
    } else {
      changePlaybackStatus('idle');
    }
    updatePlayer({
      ...next,
      history: hasNext ? recordHistory(previous.history, next.currentEpisode) : previous.history,
      isPlaying: hasNext,
    });
    setIsPlaying(hasNext);
  }, [announce, changePlaybackStatus, progress, remember, removeFromLater, trackPlaybackPromise, updatePlayer]);

  const resumePlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !playerRef.current.currentEpisode) return;
    if (liveId != null) return;
    const episode = playerRef.current.currentEpisode;
    const wasPlaying = isPlaying || playerRef.current.isPlaying;
    changePlaybackStatus('loading');
    trackPlaybackPromise(audio.play(), episode);
    setIsPlaying(true);
    updatePlayer(previous => ({ ...previous, isPlaying: true }));
    if (!wasPlaying) announce(`继续播放：${episode.title}`);
  }, [announce, changePlaybackStatus, isPlaying, liveId, trackPlaybackPromise, updatePlayer]);

  const seekBySeconds = useCallback(delta => {
    const audio = audioRef.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) ? audio.duration : Number.MAX_SAFE_INTEGER;
    const next = Math.min(Math.max((audio.currentTime || 0) + delta, 0), max);
    try { audio.currentTime = next; } catch { /* media may not be ready */ }
    updatePlayer(previous => ({ ...previous, positionSeconds: next }));
  }, [updatePlayer]);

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
        changePlaybackStatus('idle');
        announce('睡眠定时结束，已暂停播放');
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
  }, [announce, changePlaybackStatus, sleepTimer]);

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
      pause: () => pausePlayback(),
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
  }, [liveEpisode, pausePlayback, player.currentEpisode, resumePlayback, seekBySeconds, playAdjacent, stopLive]);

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
        playbackRate,
      });
    } catch { /* duration 未就绪时浏览器会抛错 */ }
  }, [liveEpisode, player.positionSeconds, player.durationSeconds, playbackRate]);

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

  const shareEpisode = useCallback(async (episode, seconds = 0) => {
    if (!episode || !Number(episode.albumId)) return 'none';
    const time = seconds >= 1 ? '&t=' + Math.floor(seconds) : '';
    const url = `${window.location.origin}/album/${episode.albumId}?ep=${episode.id}${time}`;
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
  const playNextEpisode = useCallback(episode => {
    updatePlayer(previous => insertNext(previous, episode));
    announce(`已设为下一首播放：${episode.title}`);
  }, [announce, updatePlayer]);
  const removeQueueEpisode = useCallback(id => {
    const removed = playerRef.current.queue.find(episode => String(episode.id) === String(id));
    if (removed?.id === playerRef.current.currentEpisode?.id) remember(playerRef.current);
    updatePlayer(previous => {
      const next = removeFromQueue(previous, id);
      if (!next.currentEpisode || previous.currentEpisode === next.currentEpisode) return next;
      const entry = progress[next.currentEpisode.id];
      return { ...next, positionSeconds: resumePoint(entry), durationSeconds: entry?.duration || 0 };
    });
    if (removed) announce(`已从播放列表移除：${removed.title}`);
  }, [announce, progress, remember, updatePlayer]);
  const updatePosition = event => {
    const position = Number(event.currentTarget.value);
    if (!Number.isFinite(position)) return;
    const audio = audioRef.current;
    if (audio) {
      try { audio.currentTime = position; } catch { /* media may not be ready */ }
    }
    lastProgressTickRef.current = null;
    setProgressPosition(position);
    updatePlayer(previous => ({ ...previous, positionSeconds: position }));
  };
  const handleLoadedMetadata = event => {
    armPlaybackTimer();
    event.currentTarget.playbackRate = playbackRate;
    const duration = event.currentTarget?.duration || 0;
    const { positionSeconds } = playerRef.current;
    if (!resumeSeekAppliedRef.current && positionSeconds > 0 && positionSeconds < duration) {
      try { event.currentTarget.currentTime = positionSeconds; } catch { /* media may not be ready */ }
    }
    resumeSeekAppliedRef.current = true;
    updatePlayer(previous => ({ ...previous, durationSeconds: duration || previous.durationSeconds }));
  };
  const handleTimeUpdate = event => {
    const position = event.currentTarget?.currentTime || 0;
    if (event.currentTarget.ended || !resumeSeekAppliedRef.current) return;
    if (position > 0) playerRef.current = { ...playerRef.current, positionSeconds: position };
    savePlayer(playerRef.current);
    armPlaybackTimer();
    const now = Date.now();
    if (lastProgressTickRef.current == null || now - lastProgressTickRef.current >= 1000) {
      lastProgressTickRef.current = now;
      setProgressPosition(position);
    }
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
    try { navigator.mediaSession.setPositionState({ duration: event.currentTarget.duration || playerRef.current.durationSeconds || 0, position, playbackRate }); } catch { /* duration 未就绪时浏览器会抛错 */ }
  };
  const handlePlay = () => {
    setIsPlaying(true);
    setAudioError(null);
    updatePlayer(previous => ({ ...previous, isPlaying: true }));
    // A play event during a retry may arrive after an error was shown; re-arm loading.
    if (playbackStatusRef.current === 'idle' || playbackStatusRef.current === 'error') changePlaybackStatus('loading');
  };
  const handlePause = event => {
    if (event.currentTarget?.ended) return;
    if (event.currentTarget && event.currentTarget.paused === false) return;
    const position = event.currentTarget?.currentTime || 0;
    remember({ ...playerRef.current, positionSeconds: position || playerRef.current.positionSeconds });
    setIsPlaying(false);
    updatePlayer(previous => ({ ...previous, isPlaying: false, positionSeconds: position || previous.positionSeconds }));
    changePlaybackStatus('idle');
  };
  const handlePlaying = () => {
    setAudioError(null);
    setIsPlaying(true);
    updatePlayer(previous => ({ ...previous, isPlaying: true }));
    changePlaybackStatus('playing');
  };
  const handleBuffering = () => {
    if (!playerRef.current.isPlaying) return;
    if (playbackStatusRef.current === 'playing') changePlaybackStatus('buffering');
  };
  const handleCanPlay = () => {
    const status = playbackStatusRef.current;
    if (status !== 'loading' && status !== 'buffering') return;
    armPlaybackTimer();
    if (playerRef.current.isPlaying) changePlaybackStatus('playing');
  };
  const handleError = () => setPlaybackFailure(PLAYBACK_TIMEOUT_MESSAGE);
  const catalog = useMemo(() => playableCatalog(catalogState.catalog), [catalogState.catalog]);
  const updatedAlbums = useMemo(() => selectUpdatedAlbums(catalog?.albums || [], favoriteAlbums, albumsSeenAt, readTimes), [catalog, favoriteAlbums, albumsSeenAt, readTimes]);
  const currentAlbum = catalog?.albums.find(album => album.id === route.albumId);
  useEffect(() => {
    if (currentAlbum && updatedAlbums.includes(currentAlbum)) markRead([currentAlbum]);
  }, [currentAlbum, updatedAlbums, markRead]);
  const hasCatalog = Boolean(catalogState.catalog);
  const loopingCurrentEpisode = isLoopingEpisode(player.currentEpisode);

  // Keep the previous episode available while the desktop player exits.
  const backgroundInert = queuePresent ? true : undefined;
  // oxlint-disable-next-line react/refs
  const miniPlayer = playerVisible ? <MiniPlayer player={player.currentEpisode ? player : { ...player, currentEpisode: lastEpisodeRef.current }} audioRef={audioRef} isPlaying={isPlaying} playbackStatus={playbackStatus} audioError={audioError} favoriteIds={favoriteAlbums} onToggleFavorite={toggleAlbumFavorite} onToggle={togglePlayback} onAdjacent={playAdjacent} onRetry={retryPlayback} onOpenQueue={openQueue} queueButtonRef={queueButtonRef} onSeek={updatePosition} isClosing={playerClosing} hidden={playerHidden} onExited={handlePlayerExited} inert={backgroundInert} /> : null;

  return (
    <EpisodeLibrary.Provider value={library}>
    <main ref={appRef} className="app">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>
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
          {route.screen === 'home' ? <HomeScreen favorites={favoriteAlbums} catalog={catalog} daytimeEpisodes={daytimeEpisodes} liveEpisodes={liveEpisodes} upcomingEpisodes={upcomingEpisodes} liveId={liveId} onPlayLive={playLive} onStopLive={stopLive} playbackStatus={playbackStatus} positionSeconds={progressPosition} player={player} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} onPlay={startPlayback} onPlayAll={playAll} onResume={resumePlayback} onTogglePlayback={togglePlayback} onOpenAlbums={openAlbums} onOpenFavorites={openFavorites} updatesCount={updatedAlbums.length} /> : null}
          {route.screen === 'albums' ? <AlbumsScreen catalog={catalog} onBack={goBack} onSearch={openSearch} onOpenAlbum={openAlbum} favoriteIds={favoriteAlbums} onToggleFavorite={toggleAlbumFavorite} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} /> : null}
          {route.screen === 'search' ? <SearchScreen episodes={route.episodes} onPlay={startPlayback} catalog={catalog} searchQuery={route.searchQuery} onBack={goBack} onQueryChange={updateSearchQuery} onOpenAlbum={openAlbum} pinnedFirst={desktopLayout} favoriteIds={favoriteAlbums} onToggleFavorite={toggleAlbumFavorite} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} /> : null}
          {route.screen === 'favorites' ? <FavoritesScreen readTimes={readTimes} onMarkRead={markRead} onPlay={startPlayback} catalog={catalog} favoriteIds={favoriteAlbums} updatedAlbums={updatedAlbums} onToggleFavorite={toggleAlbumFavorite} onOpenAlbum={openAlbum} onBack={goBack} onBrowse={openSearch} stale={catalogState.stale} refreshing={catalogState.loading} catalogError={catalogState.error} onRetry={retryCatalog} /> : null}
          {route.screen === 'album' && currentAlbum ? <AlbumScreen startSeconds={route.startSeconds} album={currentAlbum} episodeId={route.episodeId} onBack={goBack} onPlay={startPlayback} onAddLater={addToLater} onEpisodesRendered={handleAlbumEpisodesRendered} currentEpisodeId={liveId != null ? null : player.currentEpisode?.id} isPlaying={isPlaying && liveId == null} positionSeconds={progressPosition} durationSeconds={player.durationSeconds} /> : null}
          {route.screen === 'album' && !currentAlbum ? <div className="full-state"><h1>专辑不存在</h1><button type="button" className="secondary-button" onClick={() => go('/')}>返回首页</button></div> : null}
        </div>}
      </div>
      <audio ref={audioRef} loop={loopingCurrentEpisode} playsInline preload="metadata" onLoadedMetadata={handleLoadedMetadata} onTimeUpdate={handleTimeUpdate} onPlay={handlePlay} onPause={handlePause} onPlaying={handlePlaying} onWaiting={handleBuffering} onStalled={handleBuffering} onCanPlay={handleCanPlay} onError={handleError} onEnded={handleEnded} />
      {liveEpisode ? <LivePlayer key={liveEpisode.id} episode={liveEpisode} onStop={stopLive} inert={backgroundInert} /> : miniPlayer}
      {queuePresent ? <QueueSheet queue={player.queue} history={player.history} currentEpisodeId={player.currentEpisode?.id} laterEpisodes={laterEpisodes} activeTab={queueTab} setActiveTab={setQueueTab} isClosing={queueClosing} onExited={handleQueueExited} onClose={closeQueue} onPlay={playQueueEpisode} onPlayLater={playLaterEpisode} onPlayNext={playNextEpisode} onRemove={removeQueueEpisode} catalog={catalog} onAddLater={addToLater} onRemoveLater={removeFromLater} onMoveLater={moveFromLater} sleepTimer={sleepTimer} onSetSleepTimer={setSleepMode} allowEpisodeEnd={!loopingCurrentEpisode} positionSeconds={progressPosition} onShareEpisode={shareEpisode} /> : null}
    </main>
    </EpisodeLibrary.Provider>
  );
}
