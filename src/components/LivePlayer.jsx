import { useEffect, useRef, useState } from 'react';
import { Square } from 'lucide-react';
import { useListeningTime } from '../hooks/useListeningTime';
import { Artwork } from './Artwork';

const LIVE_CONNECT_TIMEOUT_MS = 15 * 1000;

export function LivePlayer({ episode, onStop, inert = false }) {
  const audioRef = useRef(null);
  useListeningTime(audioRef, episode);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('connecting');
  const url = episode.audioUrl;

  useEffect(() => {
    const audio = audioRef.current;
    let disposed = false;
    let hls;
    let playing = false;
    let failed = false;
    let connectTimer = null;
    const clearConnectTimer = () => {
      if (connectTimer) {
        window.clearTimeout(connectTimer);
        connectTimer = null;
      }
    };
    const fail = () => {
      if (disposed || failed) return;
      failed = true;
      playing = false;
      clearConnectTimer();
      audio.pause();
      setStatus('failed');
      hls?.destroy();
      hls = null;
    };
    const armConnectTimer = () => {
      clearConnectTimer();
      connectTimer = window.setTimeout(() => {
        connectTimer = null;
        if (!playing && !disposed) fail();
      }, LIVE_CONNECT_TIMEOUT_MS);
    };
    const markPlaying = () => {
      if (disposed || failed) return;
      playing = true;
      clearConnectTimer();
      setStatus('playing');
    };
    const handleWaiting = () => {
      if (disposed || failed || !playing) return;
      playing = false;
      setStatus('connecting');
      armConnectTimer();
    };
    const play = async () => {
      setStatus('connecting');
      armConnectTimer();
      if (/\.m3u8(?:[?#]|$)/i.test(url) && !audio.canPlayType('application/vnd.apple.mpegurl')) {
        const { default: Hls } = await import('hls.js/light');
        if (disposed) return;
        if (!Hls.isSupported()) return fail();
        hls = new Hls();
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) fail();
        });
        hls.loadSource(url);
        hls.attachMedia(audio);
      } else {
        audio.src = url;
      }
      await audio.play();
      markPlaying();
    };
    audio.addEventListener('error', fail);
    audio.addEventListener('playing', markPlaying);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('stalled', handleWaiting);
    play().catch(fail);
    return () => {
      disposed = true;
      clearConnectTimer();
      audio.removeEventListener('error', fail);
      audio.removeEventListener('playing', markPlaying);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('stalled', handleWaiting);
      hls?.destroy();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
  }, [url, attempt]);

  return (
    <section className="mini-player" aria-label="当前播放" aria-busy={status === 'connecting' || undefined} inert={inert ? true : undefined}>
      <audio ref={audioRef} playsInline onEnded={onStop} />
      <div className="mini-main">
        <Artwork src={episode.albumPic} className="mini-art" />
        <div className="mini-copy"><strong>{episode.title}</strong><span>{status === 'connecting' ? '连接中…' : status === 'failed' ? '连接失败' : '正在直播'}</span></div>
        <button type="button" className="player-control" aria-label="停止直播" onClick={onStop}>
          <Square size={16} fill="currentColor" />
        </button>
      </div>
      {status === 'failed' ? (
        <div className="player-error" role="alert">
          <span>直播连接失败</span>
          <button type="button" onClick={() => setAttempt(value => value + 1)}>重试</button>
        </div>
      ) : null}
    </section>
  );
}
