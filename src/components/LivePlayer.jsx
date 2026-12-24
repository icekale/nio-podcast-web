import { useEffect, useRef, useState } from 'react';
import { Square } from 'lucide-react';
import { Artwork } from './Artwork';

export function LivePlayer({ episode, onStop, inert = false }) {
  const audioRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const url = episode.audioUrl;

  useEffect(() => {
    const audio = audioRef.current;
    let disposed = false;
    let hls;
    const fail = () => {
      if (disposed) return;
      setFailed(true);
      hls?.destroy();
      hls = null;
    };
    const play = async () => {
      setFailed(false);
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
    };
    audio.addEventListener('error', fail);
    play().catch(fail);
    return () => {
      disposed = true;
      audio.removeEventListener('error', fail);
      hls?.destroy();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
  }, [url, attempt]);

  return (
    <section className="mini-player" aria-label="当前播放" inert={inert ? true : undefined}>
      <audio ref={audioRef} playsInline onEnded={onStop} />
      <div className="mini-main">
        <Artwork src={episode.albumPic} className="mini-art" />
        <div className="mini-copy"><strong>{episode.title}</strong><span>正在直播</span></div>
        <button type="button" className="player-control" aria-label="停止直播" onClick={onStop}>
          <Square size={16} fill="currentColor" />
        </button>
      </div>
      {failed ? (
        <div className="player-error" role="alert">
          <span>直播连接失败</span>
          <button type="button" onClick={() => setAttempt(value => value + 1)}>重试</button>
        </div>
      ) : null}
    </section>
  );
}
