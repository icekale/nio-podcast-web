import { memo, useContext, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Bookmark, Clock3, ListPlus, MoreHorizontal, Music2, Volume2 } from 'lucide-react';
import { EpisodeLibrary, resumePoint } from '../episodeLibrary';
import { downloadFile } from '../download';
import { broadcastTime, liveCalendar } from '../liveCalendar';
import { Artwork } from './Artwork';
import { formatDate, formatDuration } from '../format';

export const EpisodeRow = memo(function EpisodeRow({ episode, onPlay, active = false, isPlaying = false, progress = 0, action, mainLabel, dateLabel }) {
  const live = episode.playbackMode === 'live';
  const library = useContext(EpisodeLibrary);
  if (episode.playbackMode === 'upcoming') return <UpcomingRow episode={episode} />;
  const entry = !live && library?.progress[episode.id];
  const previous = resumePoint(entry);
  const percent = active || !previous ? progress : previous / entry.duration * 100;
  const progressPercent = Math.min(Math.max(Number(percent) || 0, 0), 100);
  const done = entry?.done && !(active && progressPercent > 0);
  const controls = action ?? (!live && library && <LaterEpisodeAction episode={episode} />);
  return (
    <li className={`episode-row${active ? ' is-active' : ''}`} data-episode-id={episode.id} aria-current={active ? 'true' : undefined}>
      <button type="button" className="episode-main" aria-label={mainLabel} aria-current={active ? 'true' : undefined} disabled={live && !episode.audioUrl} onClick={() => onPlay(episode)}>
        <Artwork src={episode.albumPic} darkSrc={episode.albumPicDark} alt="" className="episode-art" />
        <span className="episode-copy">
          <span className="episode-title">
            {live ? <span className="live-badge">LIVE</span> : null}
            {episode.playbackMode === 'replay' && <span className="live-badge replay-badge">回放</span>}
            {active ? <span className="episode-playing-icon" aria-hidden="true">{isPlaying ? <Volume2 size={15} /> : <Music2 size={15} />}</span> : null}
            {episode.title}
          </span>
          <span className="episode-meta">
            <span>{episode.albumName || 'NIO Radio'}</span>
            {live && !episode.audioUrl ? <span>暂无音源</span> : null}
            {!live ? (
              <>
                <span className="meta-divider" aria-hidden="true">|</span>
                <Clock3 size={14} aria-hidden="true" />
                <span>{formatDuration(episode.duration)}</span>
                {episode.onlineTime ? <><span className="meta-divider" aria-hidden="true">|</span><span>{dateLabel || formatDate(episode.onlineTime)}</span></> : null}
                {done ? <span className="episode-progress-label">已听完</span> : progressPercent > 0 ? <span className="episode-progress-label">已听{Math.min(99, Math.round(progressPercent))}%</span> : null}
              </>
            ) : null}
          </span>
        </span>
      </button>
      {active ? <span className="episode-progress-track" aria-hidden="true"><span className="episode-progress-fill" style={{ width: `${progressPercent}%` }} /></span> : null}
      {controls ? <div className="episode-action">{controls}</div> : null}
    </li>
  );
});

function UpcomingRow({ episode }) {
  const [message, setMessage] = useState('');
  const remind = () => {
    if (episode.start <= Date.now()) {
      setMessage('已到开播时间，正在等待直播信号');
      return;
    }
    try {
      const file = new Blob([liveCalendar(episode)], { type: 'text/calendar;charset=utf-8' });
      downloadFile(file, 'NIO-Radio-' + episode.start + '.ics');
      setMessage('打开日历文件，添加提醒');
    } catch { setMessage('日历文件下载失败，请重试'); }
  };
  return <li className="episode-row" data-episode-id={episode.id}>
    <div className="episode-main">
      <Artwork src={episode.albumPic} alt="" className="episode-art" />
      <span className="episode-copy">
        <span className="episode-title">{episode.title}</span>
        <time className="episode-meta broadcast-time" dateTime={new Date(episode.start).toISOString()}>{broadcastTime(episode.start)}</time>
        {message && <span role="status" className="episode-meta">{message}</span>}
      </span>
    </div>
    <button type="button" className="text-action calendar-action" aria-label={'提醒我收听 ' + episode.title} onClick={remind}>提醒我</button>
  </li>;
}

export function SaveEpisode({ episode, onClose }) {
  const library = useContext(EpisodeLibrary);
  if (!library) return null;
  const saved = library.savedIds.has(String(episode.id));
  return <button type="button" role="menuitem" onClick={() => { library.toggle(episode); onClose(); }}>
    <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />{saved ? '取消单集收藏' : '收藏单集'}
  </button>;
}

export function LaterEpisodeAction({ episode, onAdd }) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const triggerRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => flushSync(() => setNotice('')), 2400);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!open) return undefined;
    const closeMenu = event => {
      const action = triggerRef.current?.closest('.episode-action');
      if (!action?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = event => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', closeMenu);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', closeMenu);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleAdd = () => {
    const result = onAdd(episode);
    setNotice(result.reason === 'limit'
      ? '稍后播放最多保存 50 条'
      : !result.added
        ? '已在稍后播放'
        : result.persisted
          ? '已添加到稍后播放'
          : '已添加到稍后播放，但无法保存，刷新后可能丢失');
    setOpen(false);
  };

  return (
    <>
      <button ref={triggerRef} type="button" className="icon-button" aria-label={`${onAdd ? '管理' : '更多操作'} ${episode.title}`} aria-expanded={open} aria-haspopup="menu" aria-controls={menuId} onClick={() => setOpen(previous => !previous)}><MoreHorizontal size={15} aria-hidden="true" /></button>
      {open ? <div id={menuId} className="row-action-menu" role="menu">
        {onAdd && <button type="button" role="menuitem" aria-label="稍后播放" onClick={handleAdd}><ListPlus size={16} />稍后播放</button>}
        <SaveEpisode episode={episode} onClose={() => setOpen(false)} />
      </div> : null}
      {notice ? <span className="episode-action-notice" role="status" aria-live="polite">{notice}</span> : null}
    </>
  );
}
