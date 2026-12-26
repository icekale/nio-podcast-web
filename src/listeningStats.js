const PREFIX = 'nio_listening_v1_';
const HOUR = 3600000;
const DAY = 24 * HOUR;
export const LISTENING_CHANGE = 'nio-listening-change';

export function beijingDate(now) {
  return new Date(Number(now) + 8 * HOUR).toISOString().slice(0, 10);
}

function period(hour) {
  if (hour < 6 || hour >= 22) return '深夜';
  if (hour < 9) return '早晨';
  if (hour < 12) return '上午';
  if (hour < 14) return '中午';
  if (hour < 17) return '下午';
  if (hour < 20) return '傍晚';
  return '晚上';
}

function readDay(date) {
  try {
    const day = JSON.parse(localStorage.getItem(PREFIX + date));
    if (day?.episodes && typeof day.episodes === 'object' && !Array.isArray(day.episodes)
      && day.periods && typeof day.periods === 'object' && !Array.isArray(day.periods)) return day;
  } catch { /* Missing or damaged local data. */ }
  return { episodes: {}, periods: {} };
}

const validMs = value => Number.isFinite(value) && value > 0 ? value : 0;

// Write only the affected Beijing day, even after several years of listening.
export function recordListening(episode, end, elapsed) {
  if (!validMs(elapsed)) return;
  let cursor = end - elapsed;
  try {
    while (cursor < end) {
      const date = beijingDate(cursor);
      const day = readDay(date);
      const slot = period(new Date(cursor + 8 * HOUR).getUTCHours());
      const until = Math.min(end, (Math.floor(cursor / HOUR) + 1) * HOUR);
      const ms = until - cursor;
      const id = String(episode.id);
      day.episodes[id] = {
        title: episode.title, album: episode.albumName, host: episode.host,
        ms: validMs(day.episodes[id]?.ms) + ms,
      };
      day.periods[slot] = validMs(day.periods[slot]) + ms;
      localStorage.setItem(PREFIX + date, JSON.stringify(day));
      cursor = until;
    }
    window.dispatchEvent(new Event(LISTENING_CHANGE));
  } catch { /* Storage can be unavailable in private browsing. */ }
}

function add(totals, key, ms) {
  if (typeof key === 'string' && key && validMs(ms)) totals.set(key, (totals.get(key) || 0) + ms);
}

function top(totals, limit = 1) {
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

export function listeningReport(year, now = Date.now()) {
  const today = beijingDate(now);
  const midnight = Date.parse(today);
  const monday = new Date(midnight - (new Date(midnight).getUTCDay() + 6) % 7 * DAY).toISOString().slice(0, 10);
  const years = new Set([today.slice(0, 4)]);
  const albums = new Map();
  const weekly = new Map();
  const hosts = new Map();
  const episodes = new Map();
  const periods = new Map();
  let total = 0;
  let week = 0;
  let keys;
  try { keys = Object.keys(localStorage); }
  catch { return { unavailable: true }; }
  for (const key of keys) {
    if (!key.startsWith(PREFIX)) continue;
    const date = key.slice(PREFIX.length);
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date > today) continue;
    years.add(date.slice(0, 4));
    const annual = date.slice(0, 4) === year;
    if (!annual && date < monday) continue;
    const day = readDay(date);
    for (const [id, play] of Object.entries(day.episodes)) {
      if (!validMs(play?.ms) || typeof play.title !== 'string') continue;
      if (date >= monday) {
        week += play.ms;
        add(weekly, play.album, play.ms);
      }
      if (!annual) continue;
      total += play.ms;
      add(albums, play.album, play.ms);
      const host = typeof play.host === 'string' ? play.host.trim() : '';
      if (host && !/^NIO Radio$/i.test(host) && host !== play.album) add(hosts, host, play.ms);
      const ms = (episodes.get(id)?.ms || 0) + play.ms;
      episodes.set(id, { title: play.title, ms });
    }
    if (annual) for (const [slot, ms] of Object.entries(day.periods)) add(periods, slot, ms);
  }
  const longest = [...episodes.values()].sort((a, b) => b.ms - a.ms)[0];
  return {
    year, years: [...years].sort().reverse(), total, week, weeklyAlbum: top(weekly)[0]?.[0],
    albums: top(albums, 5), host: top(hosts)[0]?.[0], period: top(periods)[0]?.[0], longest,
  };
}
