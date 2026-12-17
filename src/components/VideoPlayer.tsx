import React, { useEffect, useRef, useState, useCallback } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  PictureInPicture2,
  Subtitles,
  ExternalLink,
  Copy,
  Check,
  RefreshCw,
  Ratio,
  AlertTriangle,
  SkipForward,
  X,
  Sliders,
  Zap,
  Shield,
  PanelBottomOpen,
} from 'lucide-react';
import type { AppSettings, LiveChannel, PlayerSession } from '../types/iptv';
import { formatDurationSeconds } from '../utils/dateUtils';
import { buildCloudflareWorkerUrl } from '../services/iptvService';
import { findFailoverCandidates } from '../services/playbackFailover';
import { useRadioPlayer } from '../context/RadioPlayerContext';

interface VideoPlayerProps {
  session: PlayerSession;
  settings: AppSettings;
  embedded?: boolean;
  allLiveChannels?: LiveChannel[];
  onClose?: () => void;
  onOpenSettings?: () => void;
  onUpdateSettings?: (next: AppSettings) => void;
  onMinimizeToPip?: (session: PlayerSession) => void;
  onSaveProgress?: (positionSeconds: number, durationSeconds: number) => void;
}

type AspectMode = 'contain' | 'cover' | 'fill';

interface TrackOption {
  id: number;
  label: string;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  session,
  settings,
  embedded = false,
  allLiveChannels,
  onClose,
  onOpenSettings,
  onUpdateSettings,
  onMinimizeToPip,
  onSaveProgress,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const failoverNoticeTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const usedFallbackTsRef = useRef(false);
  const triedUrlsRef = useRef<Set<string>>(new Set());
  const activeFallbackTsRef = useRef<string | undefined>(session.fallbackTsUrl);
  const { pauseForVideoFocus } = useRadioPlayer();

  const [activeUrl, setActiveUrl] = useState(session.streamUrl);
  const [usingWorkerProxy, setUsingWorkerProxy] = useState(false);
  const [engineLabel, setEngineLabel] = useState<'HLS' | 'MPEG-TS' | 'HTML5'>('HTML5');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [aspectMode, setAspectMode] = useState<AspectMode>(settings.preferredAspectRatio || 'contain');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);

  const [audioTracks, setAudioTracks] = useState<TrackOption[]>([]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<number>(-1);
  const [subtitleTracks, setSubtitleTracks] = useState<TrackOption[]>([]);
  const [selectedSubtitleTrack, setSelectedSubtitleTrack] = useState<number>(-1);
  const [showTracksMenu, setShowTracksMenu] = useState(false);
  const [showExternalMenu, setShowExternalMenu] = useState(false);

  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [failoverNotice, setFailoverNotice] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [reconnectCount, setReconnectCount] = useState(0);

  const isVod = session.mediaType === 'movie' || session.mediaType === 'series';
  const isMixedContent =
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    /^http:\/\//i.test(activeUrl);

  // Sync URL when session changes and enforce smart audio focus (pause live radio)
  useEffect(() => {
    pauseForVideoFocus();
    setActiveUrl(session.streamUrl);
    activeFallbackTsRef.current = session.fallbackTsUrl;
    triedUrlsRef.current = new Set([session.streamUrl]);
    setUsingWorkerProxy(false);
    setPlaybackError(null);
    setFailoverNotice(null);
    reconnectAttemptsRef.current = 0;
    usedFallbackTsRef.current = false;
    setReconnectCount(0);
    setAudioTracks([]);
    setSubtitleTracks([]);
    setSelectedAudioTrack(-1);
    setSelectedSubtitleTrack(-1);
  }, [session.streamUrl, session.fallbackTsUrl, session.itemId, session.episodeId, pauseForVideoFocus]);

  const showFailoverToast = useCallback((message: string) => {
    if (failoverNoticeTimerRef.current) {
      window.clearTimeout(failoverNoticeTimerRef.current);
    }
    setFailoverNotice(message);
    failoverNoticeTimerRef.current = window.setTimeout(() => {
      setFailoverNotice(null);
    }, 5000);
  }, []);

  const attemptAutoFailover = useCallback((): boolean => {
    if (
      !settings.autoFailover ||
      session.mediaType !== 'live' ||
      !allLiveChannels ||
      allLiveChannels.length === 0
    ) {
      return false;
    }

    const candidates = findFailoverCandidates(
      session.itemId,
      session.title,
      activeUrl,
      allLiveChannels,
      triedUrlsRef.current
    );

    if (candidates.length === 0) return false;
    const backup = candidates[0];
    triedUrlsRef.current.add(backup.streamUrl);
    usedFallbackTsRef.current = false;
    reconnectAttemptsRef.current = 0;
    activeFallbackTsRef.current = backup.fallbackTsUrl;
    setPlaybackError(null);
    setReconnectCount(0);
    const displayName = settings.autoCleanNames
      ? backup.cleanName || backup.name
      : backup.name;
    const sourceTag = backup.accountName ? ` (${backup.accountName})` : '';
    showFailoverToast(`تم التحويل تلقائياً للسيرفر البديل: ${displayName}${sourceTag}`);
    setActiveUrl(backup.streamUrl);
    return true;
  }, [
    settings.autoFailover,
    settings.autoCleanNames,
    session.mediaType,
    session.itemId,
    session.title,
    allLiveChannels,
    activeUrl,
    showFailoverToast,
  ]);

  const scheduleHideControls = useCallback(() => {
    if (controlsTimerRef.current) {
      window.clearTimeout(controlsTimerRef.current);
    }
    setShowControls(true);
    controlsTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
        setShowTracksMenu(false);
      }
    }, 3500);
  }, []);

  const destroyEngines = useCallback(() => {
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
        // ignore cleanup errors
      }
      mpegtsRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.removeAttribute('src');
      videoRef.current.load();
    }
  }, []);

  const loadStream = useCallback(
    (targetUrl: string) => {
      const video = videoRef.current;
      if (!video) return;

      destroyEngines();
      setIsBuffering(true);
      setPlaybackError(null);

      const lower = targetUrl.toLowerCase();
      const looksLikeM3u8 = lower.includes('.m3u8');
      const looksLikeTs =
        lower.endsWith('.ts') || lower.includes('.ts?') || lower.includes('output=mpegts');

      const isStabilityMode = settings.bufferMode === 'stability';

      // Engine 1: MPEG-TS via mpegts.js
      if (looksLikeTs && mpegts.isSupported()) {
        setEngineLabel('MPEG-TS');
        const player = mpegts.createPlayer(
          {
            type: 'mpegts',
            isLive: session.mediaType === 'live',
            url: targetUrl,
          },
          {
            enableWorker: true,
            liveBufferLatencyChasing: session.mediaType === 'live' && !isStabilityMode,
            liveBufferLatencyMaxLatency: isStabilityMode ? 8.0 : 1.5,
            liveBufferLatencyMinRemain: isStabilityMode ? 2.0 : 0.3,
          }
        );
        mpegtsRef.current = player;
        player.attachMediaElement(video);
        player.load();

        player.on(mpegts.Events.ERROR, (_type, detail) => {
          if (attemptAutoFailover()) return;
          setIsBuffering(false);
          const msg = isMixedContent
            ? 'تعذر البث المباشر بسبب سياسة المحتوى المختلط (HTTP داخل HTTPS) أو حظر CORS من الخادم.'
            : `تعذر تشغيل بث MPEG-TS (${String(detail)})`;
          setPlaybackError(msg);
        });

        video
          .play()
          .then(() => {
            if (isVod && session.resumeSeconds && session.resumeSeconds > 5) {
              video.currentTime = session.resumeSeconds;
            }
          })
          .catch(() => {
            setIsBuffering(false);
          });
        return;
      }

      // Engine 2: HLS via hls.js (or native Safari HLS)
      if (looksLikeM3u8) {
        if (Hls.isSupported()) {
          setEngineLabel('HLS');
          const hls = new Hls({
            enableWorker: true,
            lowLatencyMode: session.mediaType === 'live' && !isStabilityMode,
            maxBufferLength: isStabilityMode ? 45 : 6,
            maxMaxBufferLength: isStabilityMode ? 90 : 12,
            liveSyncDurationCount: isStabilityMode ? 4 : 1,
            backBufferLength: isStabilityMode ? 60 : 25,
          });
          hlsRef.current = hls;
          hls.loadSource(targetUrl);
          hls.attachMedia(video);

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (isVod && session.resumeSeconds && session.resumeSeconds > 5) {
              video.currentTime = session.resumeSeconds;
            }
            video.play().catch(() => undefined);
          });

          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_e, data) => {
            const tracks = data.audioTracks.map((t, idx) => ({
              id: idx,
              label: t.name || t.lang || `صوت ${idx + 1}`,
            }));
            setAudioTracks(tracks);
            setSelectedAudioTrack(hls.audioTrack);
          });

          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_e, data) => {
            const tracks = data.subtitleTracks.map((t, idx) => ({
              id: idx,
              label: t.name || t.lang || `ترجمة ${idx + 1}`,
            }));
            setSubtitleTracks(tracks);
            setSelectedSubtitleTrack(hls.subtitleTrack);
          });

          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (!data.fatal) return;

            // Automatic fallback from .m3u8 -> .ts for Xtream live servers that only serve .ts
            if (
              !usedFallbackTsRef.current &&
              activeFallbackTsRef.current &&
              data.type === Hls.ErrorTypes.NETWORK_ERROR
            ) {
              usedFallbackTsRef.current = true;
              setActiveUrl(activeFallbackTsRef.current);
              return;
            }

            if (attemptAutoFailover()) {
              return;
            }

            if (
              data.type === Hls.ErrorTypes.NETWORK_ERROR &&
              reconnectAttemptsRef.current < 2 &&
              !isMixedContent
            ) {
              reconnectAttemptsRef.current += 1;
              setReconnectCount(reconnectAttemptsRef.current);
              hls.startLoad();
              return;
            }

            if (data.type === Hls.ErrorTypes.MEDIA_ERROR && reconnectAttemptsRef.current < 2) {
              reconnectAttemptsRef.current += 1;
              hls.recoverMediaError();
              return;
            }

            setIsBuffering(false);
            setPlaybackError(
              isMixedContent
                ? 'تم حظر البث المباشر لأنه يستخدم رابط HTTP داخل موقع HTTPS. يمكنك فتحه في مشغل خارجي أو عبر Cloudflare Worker.'
                : 'تعذر الاتصال بمصدر البث أو تم رفض CORS من السيرفر.'
            );
          });
          return;
        }

        // Safari / iOS native HLS
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
          setEngineLabel('HLS');
          video.src = targetUrl;
          video.addEventListener(
            'loadedmetadata',
            () => {
              if (isVod && session.resumeSeconds && session.resumeSeconds > 5) {
                video.currentTime = session.resumeSeconds;
              }
              video.play().catch(() => undefined);
            },
            { once: true }
          );
          return;
        }
      }

      // Engine 3: Native HTML5 Video (.mp4 / .mkv / .webm)
      setEngineLabel('HTML5');
      video.src = targetUrl;
      video.addEventListener(
        'loadedmetadata',
        () => {
          if (isVod && session.resumeSeconds && session.resumeSeconds > 5) {
            video.currentTime = session.resumeSeconds;
          }
          // Populate native textTracks if present
          if (video.textTracks && video.textTracks.length > 0) {
            const nativeSubs: TrackOption[] = [];
            for (let i = 0; i < video.textTracks.length; i++) {
              const tt = video.textTracks[i];
              nativeSubs.push({
                id: i,
                label: tt.label || tt.language || `ترجمة ${i + 1}`,
              });
            }
            setSubtitleTracks(nativeSubs);
          }
          video.play().catch(() => undefined);
        },
        { once: true }
      );
    },
    [
      destroyEngines,
      isMixedContent,
      isVod,
      session.mediaType,
      session.resumeSeconds,
      settings.bufferMode,
      attemptAutoFailover,
    ]
  );

  useEffect(() => {
    loadStream(activeUrl);
    return () => {
      destroyEngines();
    };
  }, [activeUrl, loadStream, destroyEngines]);

  // Periodically save watch history for Movies & Series
  useEffect(() => {
    if (!isVod || !onSaveProgress) return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (video && !video.paused && video.currentTime > 2) {
        onSaveProgress(video.currentTime, video.duration || 0);
      }
    }, 8000);

    return () => {
      window.clearInterval(interval);
      const video = videoRef.current;
      if (video && video.currentTime > 2) {
        onSaveProgress(video.currentTime, video.duration || 0);
      }
    };
  }, [isVod, onSaveProgress]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Auto-Failover after >3s stall on Live TV, or fallback auto-reconnect
  useEffect(() => {
    if (!isBuffering || playbackError) return;

    const stallTimer = window.setTimeout(() => {
      if (attemptAutoFailover()) return;
      if (reconnectAttemptsRef.current < 2 && !isMixedContent) {
        reconnectAttemptsRef.current += 1;
        setReconnectCount(reconnectAttemptsRef.current);
        loadStream(activeUrl);
      }
    }, settings.autoFailover && session.mediaType === 'live' ? 3200 : 9000);

    return () => window.clearTimeout(stallTimer);
  }, [
    isBuffering,
    playbackError,
    activeUrl,
    isMixedContent,
    loadStream,
    attemptAutoFailover,
    settings.autoFailover,
    session.mediaType,
  ]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
      if (isVod && onSaveProgress && video.currentTime > 2) {
        onSaveProgress(video.currentTime, video.duration || 0);
      }
    }
    scheduleHideControls();
  };

  const seekBy = (delta: number) => {
    const video = videoRef.current;
    if (!video || !isVod) return;
    video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + delta));
    scheduleHideControls();
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    scheduleHideControls();
  };

  const handleVolumeChange = (val: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = val;
    video.muted = val === 0;
    setVolume(val);
    setIsMuted(val === 0);
  };

  const cycleAspect = () => {
    const order: AspectMode[] = ['contain', 'cover', 'fill'];
    const next = order[(order.indexOf(aspectMode) + 1) % order.length];
    setAspectMode(next);
    scheduleHideControls();
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await video.requestPictureInPicture();
      }
    } catch {
      // PiP not supported on this device/browser
    }
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          await orientation.lock('landscape').catch(() => undefined);
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen lock rejection
    }
    scheduleHideControls();
  };

  const handleSelectAudio = (trackId: number) => {
    if (hlsRef.current) {
      hlsRef.current.audioTrack = trackId;
    }
    setSelectedAudioTrack(trackId);
    setShowTracksMenu(false);
  };

  const handleSelectSubtitle = (trackId: number) => {
    if (hlsRef.current) {
      hlsRef.current.subtitleTrack = trackId;
    } else if (videoRef.current?.textTracks) {
      for (let i = 0; i < videoRef.current.textTracks.length; i++) {
        videoRef.current.textTracks[i].mode = i === trackId ? 'showing' : 'disabled';
      }
    }
    setSelectedSubtitleTrack(trackId);
    setShowTracksMenu(false);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(session.streamUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRouteViaWorker = () => {
    if (!settings.cloudflareWorkerUrl.trim()) {
      onOpenSettings?.();
      return;
    }
    setUsingWorkerProxy(true);
    setActiveUrl(buildCloudflareWorkerUrl(settings.cloudflareWorkerUrl, session.streamUrl));
  };

  const aspectClass =
    aspectMode === 'cover'
      ? 'object-cover'
      : aspectMode === 'fill'
      ? 'object-fill'
      : 'object-contain';

  const aspectLabel =
    aspectMode === 'cover' ? 'ملء' : aspectMode === 'fill' ? 'تمدد' : 'ملائمة';

  // External player deep links
  const vlcUri = `vlc://${session.streamUrl}`;
  const outplayerUri = `outplayer://${session.streamUrl}`;
  const mxIntentUri = `intent:${session.streamUrl}#Intent;package=com.mxtech.videoplayer.ad;S.title=${encodeURIComponent(
    session.title
  )};end`;

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onTouchStart={scheduleHideControls}
      className={`relative bg-black overflow-hidden select-none flex items-center justify-center ${
        embedded ? 'w-full h-full rounded-2xl border border-slate-800/80' : 'fixed inset-0 z-50'
      }`}
    >
      <video
        ref={videoRef}
        playsInline
        crossOrigin="anonymous"
        onClick={togglePlay}
        onPlay={() => {
          setIsPlaying(true);
          setIsBuffering(false);
          scheduleHideControls();
        }}
        onPause={() => {
          setIsPlaying(false);
          setShowControls(true);
        }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false);
          setPlaybackError(null);
          reconnectAttemptsRef.current = 0;
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
          if (e.currentTarget.duration && Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          if (
            session.mediaType === 'series' &&
            settings.autoPlayNextEpisode &&
            session.onPlayNextEpisode
          ) {
            session.onPlayNextEpisode();
          }
        }}
        onError={() => {
          if (attemptAutoFailover()) return;
          setIsBuffering(false);
          if (!playbackError) {
            setPlaybackError(
              isMixedContent
                ? 'المتصفح يحظر بث HTTP المباشر داخل صفحة HTTPS (Mixed Content). افتح البث في مشغل خارجي أو عبر Cloudflare Worker.'
                : 'تعذر تشغيل هذا الرابط مباشرة في المتصفح (قد يكون بسبب صيغة الترميز أو حظر CORS).'
            );
          }
        }}
        className={`w-full h-full ${aspectClass} bg-black`}
      />

      {/* Auto-Failover Subtle Visual Notice */}
      {failoverNotice && (
        <div className="absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-30 max-w-md px-3.5 py-2 rounded-xl bg-emerald-950/90 border border-emerald-400/50 text-emerald-200 text-xs font-semibold shadow-xl flex items-center gap-2 pointer-events-none">
          <RefreshCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">{failoverNotice}</span>
        </div>
      )}

      {/* Buffering Spinner */}
      {isBuffering && !playbackError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none bg-black/30">
          <div className="w-11 h-11 rounded-full border-3 border-sky-400/30 border-t-sky-400 animate-spin" />
          {reconnectCount > 0 && (
            <span className="mt-2 text-xs text-sky-300 bg-slate-950/80 px-3 py-1 rounded-lg">
              جاري إعادة الاتصال ({reconnectCount}/2)...
            </span>
          )}
        </div>
      )}

      {/* Sleek Non-Intrusive Mixed-Content / Playback Fallback Banner */}
      {playbackError && (
        <div className="absolute inset-x-3 top-14 sm:top-16 z-30 max-w-2xl mx-auto rounded-2xl glass-panel border border-amber-400/40 p-3.5 sm:p-4 shadow-2xl">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white mb-1">
                تنبيه تشغيل البث المباشر
              </p>
              <p className="text-[11px] sm:text-xs text-slate-300 leading-relaxed mb-3">
                {playbackError}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={vlcUri}
                  className="min-h-[40px] px-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح في VLC</span>
                </a>
                <a
                  href={mxIntentUri}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold text-xs flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>MX Player</span>
                </a>
                <a
                  href={outplayerUri}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold text-xs flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Outplayer</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedUrl ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedUrl ? 'تم النسخ' : 'نسخ الرابط'}</span>
                </button>
                {!usingWorkerProxy && (
                  <button
                    type="button"
                    onClick={handleRouteViaWorker}
                    className="min-h-[40px] px-3 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>
                      {settings.cloudflareWorkerUrl.trim()
                        ? 'تشغيل عبر Cloudflare Worker'
                        : 'إعداد Cloudflare Worker'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => loadStream(activeUrl)}
                  className="min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة المحاولة</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top Overlay Bar */}
      <div
        className={`absolute inset-x-0 top-0 p-3 sm:p-4 bg-gradient-to-b from-black/85 via-black/45 to-transparent flex items-center justify-between gap-2 transition-opacity duration-200 ${
          showControls || playbackError ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer shrink-0"
              aria-label="إغلاق المشغل"
            >
              <X className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white truncate">{session.title}</h3>
            <p className="text-[11px] text-slate-300 truncate">
              {session.subtitle || (session.mediaType === 'live' ? 'بث مباشر' : 'مشاهدة')} ·{' '}
              <span className="font-mono-tabular text-sky-300">{engineLabel}</span>
            </p>
          </div>
        </div>

        {/* External Player Quick Menu */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setShowExternalMenu((v) => !v)}
            className="min-h-[44px] px-3 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-xs font-semibold text-slate-100 flex items-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-4 h-4 text-sky-400" />
            <span className="hidden sm:inline">مشغل خارجي</span>
          </button>

          {showExternalMenu && (
            <div className="absolute left-0 mt-2 w-52 rounded-xl glass-panel border border-slate-700 p-1.5 shadow-2xl z-40 space-y-1">
              <a
                href={vlcUri}
                className="min-h-[40px] px-3 rounded-lg hover:bg-slate-800 text-xs text-white flex items-center justify-between"
              >
                <span>VLC Player</span>
                <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
              </a>
              <a
                href={mxIntentUri}
                className="min-h-[40px] px-3 rounded-lg hover:bg-slate-800 text-xs text-white flex items-center justify-between"
              >
                <span>MX Player (Android)</span>
                <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
              </a>
              <a
                href={outplayerUri}
                className="min-h-[40px] px-3 rounded-lg hover:bg-slate-800 text-xs text-white flex items-center justify-between"
              >
                <span>Outplayer (iOS)</span>
                <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
              </a>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="w-full min-h-[40px] px-3 rounded-lg hover:bg-slate-800 text-xs text-slate-200 flex items-center justify-between cursor-pointer"
              >
                <span>{copiedUrl ? 'تم نسخ الرابط' : 'نسخ رابط البث'}</span>
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Glassmorphic Controls */}
      <div
        className={`absolute inset-x-0 bottom-0 p-2.5 sm:p-4 bg-gradient-to-t from-black/90 via-black/60 to-transparent transition-opacity duration-200 ${
          showControls || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* VOD Seek Bar */}
        {isVod && (
          <div className="flex items-center gap-2 sm:gap-3 mb-2" dir="ltr">
            <span className="font-mono-tabular text-[11px] sm:text-xs text-slate-200 w-12 text-right">
              {formatDurationSeconds(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (videoRef.current) videoRef.current.currentTime = v;
                setCurrentTime(v);
              }}
              className="flex-1 accent-sky-400 h-2 cursor-pointer"
              aria-label="شريط التقدم"
            />
            <span className="font-mono-tabular text-[11px] sm:text-xs text-slate-400 w-12">
              {formatDurationSeconds(duration)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 flex-wrap">
          {/* Play / Rewind / Forward / Volume */}
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center cursor-pointer"
              aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>

            {isVod && (
              <>
                <button
                  type="button"
                  onClick={() => seekBy(-10)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer"
                  aria-label="ترجيع 10 ثواني"
                  title="ترجيع 10 ثواني"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer"
                  aria-label="تقديم 10 ثواني"
                  title="تقديم 10 ثواني"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={toggleMute}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer"
              aria-label={isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="w-16 sm:w-24 accent-sky-400 hidden sm:block cursor-pointer"
              aria-label="مستوى الصوت"
            />
          </div>

          {/* Tracks, Aspect Ratio, Next Episode, Reconnect, PiP, Fullscreen */}
          <div className="flex items-center gap-1 sm:gap-2 relative">
            {session.nextEpisode && session.onPlayNextEpisode && (
              <button
                type="button"
                onClick={session.onPlayNextEpisode}
                className="min-h-[44px] px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span className="hidden sm:inline">الحلقة التالية</span>
              </button>
            )}

            {(audioTracks.length > 0 || subtitleTracks.length > 0) && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowTracksMenu((v) => !v)}
                  className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center gap-1.5 text-xs cursor-pointer"
                  title="الصوت والترجمة"
                >
                  <Subtitles className="w-4 h-4 text-sky-400" />
                  <span className="hidden md:inline">المسارات</span>
                </button>

                {showTracksMenu && (
                  <div className="absolute bottom-12 left-0 w-56 rounded-xl glass-panel border border-slate-700 p-2 shadow-2xl z-40 max-h-60 overflow-y-auto space-y-3">
                    {audioTracks.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-sky-300 px-2 mb-1">
                          مسار الصوت
                        </p>
                        {audioTracks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleSelectAudio(t.id)}
                            className={`w-full min-h-[36px] px-2 rounded-lg text-xs text-right flex items-center justify-between cursor-pointer ${
                              selectedAudioTrack === t.id
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate">{t.label}</span>
                            {selectedAudioTrack === t.id && <Check className="w-3.5 h-3.5" />}
                          </button>
                        ))}
                      </div>
                    )}

                    {subtitleTracks.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-emerald-300 px-2 mb-1">
                          الترجمة
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSelectSubtitle(-1)}
                          className={`w-full min-h-[36px] px-2 rounded-lg text-xs text-right flex items-center justify-between cursor-pointer ${
                            selectedSubtitleTrack === -1
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          <span>إيقاف الترجمة</span>
                          {selectedSubtitleTrack === -1 && <Check className="w-3.5 h-3.5" />}
                        </button>
                        {subtitleTracks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => handleSelectSubtitle(t.id)}
                            className={`w-full min-h-[36px] px-2 rounded-lg text-xs text-right flex items-center justify-between cursor-pointer ${
                              selectedSubtitleTrack === t.id
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate">{t.label}</span>
                            {selectedSubtitleTrack === t.id && <Check className="w-3.5 h-3.5" />}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {onUpdateSettings && (
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    bufferMode:
                      settings.bufferMode === 'fast_zapping' ? 'stability' : 'fast_zapping',
                  })
                }
                className={`min-h-[44px] px-2.5 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer ${
                  settings.bufferMode === 'fast_zapping'
                    ? 'bg-sky-500/20 border-sky-400/40 text-sky-300'
                    : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                }`}
                title="التبديل بين وضع السرعة ووضع الثبات"
              >
                {settings.bufferMode === 'fast_zapping' ? (
                  <>
                    <Zap className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">سرعة</span>
                  </>
                ) : (
                  <>
                    <Shield className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">ثبات</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={cycleAspect}
              className="min-h-[44px] px-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center gap-1.5 text-xs cursor-pointer"
              title="نسبة العرض"
            >
              <Ratio className="w-4 h-4 text-sky-400" />
              <span className="hidden md:inline">{aspectLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => loadStream(activeUrl)}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer"
              aria-label="إعادة تحميل البث"
              title="إعادة الاتصال بالبث"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            {onMinimizeToPip && (
              <button
                type="button"
                onClick={() =>
                  onMinimizeToPip({
                    ...session,
                    streamUrl: activeUrl,
                    resumeSeconds: currentTime,
                  })
                }
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-sky-300 flex items-center justify-center cursor-pointer"
                aria-label="تصغير إلى نافذة عائمة"
                title="نافذة عائمة داخل التطبيق"
              >
                <PanelBottomOpen className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={togglePiP}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white hidden sm:flex items-center justify-center cursor-pointer"
              aria-label="صورة داخل صورة"
              title="صورة داخل صورة (PiP)"
            >
              <PictureInPicture2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer"
              aria-label="ملء الشاشة"
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4" />
              ) : (
                <Maximize className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
