import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import { Maximize2, X, Volume2, VolumeX } from 'lucide-react';
import type { AppSettings, PlayerSession } from '../types/iptv';

interface FloatingPipPlayerProps {
  session: PlayerSession;
  settings: AppSettings;
  onExpand: () => void;
  onClose: () => void;
}

export const FloatingPipPlayer: React.FC<FloatingPipPlayerProps> = ({
  session,
  settings,
  onExpand,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const url = session.streamUrl;
    const lower = url.toLowerCase();
    const isStability = settings.bufferMode === 'stability';

    if ((lower.endsWith('.ts') || lower.includes('.ts?')) && mpegts.isSupported()) {
      const player = mpegts.createPlayer(
        { type: 'mpegts', isLive: session.mediaType === 'live', url },
        { enableWorker: true, liveBufferLatencyChasing: !isStability }
      );
      mpegtsRef.current = player;
      player.attachMediaElement(video);
      player.load();
      video.play().catch(() => undefined);
    } else if (lower.includes('.m3u8') && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: !isStability,
        maxBufferLength: isStability ? 35 : 8,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (session.resumeSeconds && session.resumeSeconds > 5) {
          video.currentTime = session.resumeSeconds;
        }
        video.play().catch(() => undefined);
      });
    } else {
      video.src = url;
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (session.resumeSeconds && session.resumeSeconds > 5) {
            video.currentTime = session.resumeSeconds;
          }
          video.play().catch(() => undefined);
        },
        { once: true }
      );
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (mpegtsRef.current) {
        try {
          mpegtsRef.current.pause();
          mpegtsRef.current.unload();
          mpegtsRef.current.detachMediaElement();
          mpegtsRef.current.destroy();
        } catch {
          // ignore
        }
        mpegtsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };
  }, [session.streamUrl, session.mediaType, session.resumeSeconds, settings.bufferMode]);

  return (
    <div className="fixed bottom-4 left-4 z-50 w-64 sm:w-80 aspect-video rounded-2xl overflow-hidden bg-black border-2 border-sky-400/60 shadow-2xl">
      <video
        ref={videoRef}
        playsInline
        muted={muted}
        crossOrigin="anonymous"
        className="w-full h-full object-contain bg-black"
      />

      <div className="absolute inset-x-0 top-0 p-2 bg-gradient-to-b from-black/85 to-transparent flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-white truncate">{session.title}</span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="w-8 h-8 rounded-lg bg-slate-900/85 hover:bg-slate-800 text-white flex items-center justify-center cursor-pointer"
            aria-label={muted ? 'إلغاء الكتم' : 'كتم'}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5 text-sky-400" />}
          </button>
          <button
            type="button"
            onClick={onExpand}
            className="w-8 h-8 rounded-lg bg-slate-900/85 hover:bg-slate-800 text-white flex items-center justify-center cursor-pointer"
            aria-label="تكبير المشغل"
            title="العودة للوضع الكامل"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-900/85 hover:bg-rose-800 text-white flex items-center justify-center cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
