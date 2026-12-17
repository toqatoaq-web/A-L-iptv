import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import Hls from 'hls.js';
import type { RadioPlaybackStatus, RadioStation } from '../types/iptv';
import { iptvDb } from '../db/indexedDb';

interface RadioContextValue {
  stations: RadioStation[];
  currentStation: RadioStation | null;
  status: RadioPlaybackStatus;
  usingFallback: boolean;
  volume: number;
  isMuted: boolean;
  errorMessage: string | null;
  playStation: (station: RadioStation) => void;
  toggleStation: (station: RadioStation) => void;
  stopRadio: () => void;
  pauseForVideoFocus: () => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  refreshStations: () => Promise<void>;
  saveStation: (station: RadioStation) => Promise<void>;
  deleteStation: (stationId: string) => Promise<void>;
}

const RadioPlayerContext = createContext<RadioContextValue | null>(null);

function appendCacheBuster(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}_t=${Date.now()}`;
}

export const RadioPlayerProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [currentStation, setCurrentStation] = useState<RadioStation | null>(null);
  const [status, setStatus] = useState<RadioPlaybackStatus>('idle');
  const [usingFallback, setUsingFallback] = useState(false);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const lastAudioTimeRef = useRef<number>(0);
  const reconnectCountRef = useRef<number>(0);
  const activeStationRef = useRef<RadioStation | null>(null);
  const useFallbackRef = useRef<boolean>(false);
  const intentionallyStoppedRef = useRef<boolean>(true);

  const refreshStations = useCallback(async () => {
    const list = await iptvDb.getRadioStations();
    setStations(list);
    // Keep active station metadata synced if edited
    if (activeStationRef.current) {
      const updated = list.find((s) => s.id === activeStationRef.current?.id);
      if (updated) {
        activeStationRef.current = updated;
        setCurrentStation(updated);
      }
    }
  }, []);

  useEffect(() => {
    refreshStations();
  }, [refreshStations]);

  const clearTimers = useCallback(() => {
    if (stallTimerRef.current) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimerRef.current) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const teardownMedia = useCallback(() => {
    clearTimers();
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }, [clearTimers]);

  const updateMediaSession = useCallback(
    (station: RadioStation | null, playbackState: 'playing' | 'paused' | 'none') => {
      if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
      try {
        navigator.mediaSession.playbackState = playbackState;
        if (station) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: station.name,
            artist: station.subtitle || 'بث مباشر',
            album: 'نوفا ستريم راديو',
            artwork: [
              { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
              { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            ],
          });
        } else {
          navigator.mediaSession.metadata = null;
        }
      } catch {
        // Ignore MediaSession errors on unsupported browsers
      }
    },
    []
  );

  const connectStream = useCallback(
    (station: RadioStation, useFallbackUrl: boolean, bustCache: boolean) => {
      const audio = audioRef.current;
      if (!audio) return;

      teardownMedia();
      intentionallyStoppedRef.current = false;

      const candidateUrl =
        useFallbackUrl && station.fallbackUrl.trim()
          ? station.fallbackUrl.trim()
          : station.primaryUrl.trim();

      if (!candidateUrl) {
        setStatus('error');
        setErrorMessage('لا يوجد رابط بث صالح لهذه المحطة');
        return;
      }

      const finalUrl = bustCache ? appendCacheBuster(candidateUrl) : candidateUrl;
      useFallbackRef.current = useFallbackUrl && Boolean(station.fallbackUrl.trim());
      setUsingFallback(useFallbackRef.current);
      setErrorMessage(null);

      const isHls = finalUrl.toLowerCase().includes('.m3u8');

      if (isHls && Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
          backBufferLength: 30,
        });
        hlsRef.current = hls;
        hls.loadSource(finalUrl);
        hls.attachMedia(audio);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          audio.play().catch(() => {
            setStatus('error');
            setErrorMessage('يتطلب التشغيل التفاعل المباشر من المتصفح');
          });
        });

        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data.fatal && !intentionallyStoppedRef.current) {
            scheduleReconnect();
          }
        });
      } else {
        audio.src = finalUrl;
        audio.play().catch(() => {
          // Wait for event listeners or user interaction
        });
      }

      // 3-second playback progress heartbeat check
      lastAudioTimeRef.current = audio.currentTime;
      heartbeatTimerRef.current = window.setInterval(() => {
        if (intentionallyStoppedRef.current || !audioRef.current) return;
        const current = audioRef.current.currentTime;
        if (!audioRef.current.paused && Math.abs(current - lastAudioTimeRef.current) < 0.05) {
          // No progress over 3s heartbeat -> start stall countdown if not already running
          if (!stallTimerRef.current) {
            stallTimerRef.current = window.setTimeout(() => {
              if (!intentionallyStoppedRef.current) {
                scheduleReconnect();
              }
            }, 1500);
          }
        } else {
          lastAudioTimeRef.current = current;
          if (stallTimerRef.current) {
            window.clearTimeout(stallTimerRef.current);
            stallTimerRef.current = null;
          }
        }
      }, 3000);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [teardownMedia]
  );

  const scheduleReconnect = useCallback(() => {
    if (intentionallyStoppedRef.current || !activeStationRef.current) return;
    if (reconnectTimerRef.current) return;

    const station = activeStationRef.current;
    reconnectCountRef.current += 1;

    // After 8 consecutive failures, pause cleanly and allow manual retry
    if (reconnectCountRef.current > 8) {
      teardownMedia();
      setStatus('error');
      setErrorMessage('تعذر الاتصال بمحطة الراديو حالياً. اضغط لإعادة المحاولة.');
      updateMediaSession(station, 'paused');
      return;
    }

    setStatus('reconnecting');
    teardownMedia();

    const nextFallback = station.fallbackUrl.trim() ? !useFallbackRef.current : false;
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (!intentionallyStoppedRef.current && activeStationRef.current) {
        connectStream(activeStationRef.current, nextFallback, true);
      }
    }, 1500);
  }, [connectStream, teardownMedia, updateMediaSession]);

  // Create persistent off-DOM HTMLAudioElement once
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'none';
    audio.crossOrigin = 'anonymous';
    audio.volume = volume;
    audio.muted = isMuted;
    audioRef.current = audio;

    const armStallWatchdog = () => {
      if (intentionallyStoppedRef.current) return;
      if (stallTimerRef.current) return;
      stallTimerRef.current = window.setTimeout(() => {
        stallTimerRef.current = null;
        if (!intentionallyStoppedRef.current) {
          scheduleReconnect();
        }
      }, 3500);
    };

    const clearStallWatchdog = () => {
      if (stallTimerRef.current) {
        window.clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };

    const onPlaying = () => {
      clearStallWatchdog();
      reconnectCountRef.current = 0;
      setStatus('playing');
      setErrorMessage(null);
      updateMediaSession(activeStationRef.current, 'playing');
    };

    const onWaiting = () => {
      if (!intentionallyStoppedRef.current) {
        setStatus((prev) => (prev === 'reconnecting' ? 'reconnecting' : 'connecting'));
        armStallWatchdog();
      }
    };

    const onStalled = () => {
      if (!intentionallyStoppedRef.current) {
        armStallWatchdog();
      }
    };

    const onErrorOrEnded = () => {
      if (!intentionallyStoppedRef.current) {
        scheduleReconnect();
      }
    };

    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('stalled', onStalled);
    audio.addEventListener('error', onErrorOrEnded);
    audio.addEventListener('ended', onErrorOrEnded);

    return () => {
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('stalled', onStalled);
      audio.removeEventListener('error', onErrorOrEnded);
      audio.removeEventListener('ended', onErrorOrEnded);
      teardownMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playStation = useCallback(
    (station: RadioStation) => {
      activeStationRef.current = station;
      setCurrentStation(station);
      reconnectCountRef.current = 0;
      setStatus('connecting');
      updateMediaSession(station, 'playing');
      connectStream(station, false, false);
    },
    [connectStream, updateMediaSession]
  );

  const stopRadio = useCallback(() => {
    intentionallyStoppedRef.current = true;
    teardownMedia();
    setStatus('idle');
    setErrorMessage(null);
    updateMediaSession(activeStationRef.current, 'paused');
  }, [teardownMedia, updateMediaSession]);

  const toggleStation = useCallback(
    (station: RadioStation) => {
      if (
        currentStation?.id === station.id &&
        (status === 'playing' || status === 'connecting' || status === 'reconnecting')
      ) {
        stopRadio();
      } else {
        playStation(station);
      }
    },
    [currentStation?.id, status, stopRadio, playStation]
  );

  const pauseForVideoFocus = useCallback(() => {
    if (!intentionallyStoppedRef.current) {
      stopRadio();
    }
  }, [stopRadio]);

  // Bind lock-screen mediaSession controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        if (activeStationRef.current) {
          playStation(activeStationRef.current);
        }
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        stopRadio();
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        stopRadio();
      });
    } catch {
      // Ignore if mediaSession handlers are not supported
    }
  }, [playStation, stopRadio]);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    setIsMuted(clamped === 0);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
      audioRef.current.muted = clamped === 0;
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (audioRef.current) {
        audioRef.current.muted = next;
      }
      return next;
    });
  }, []);

  const saveStation = useCallback(
    async (station: RadioStation) => {
      await iptvDb.saveRadioStation(station);
      await refreshStations();
    },
    [refreshStations]
  );

  const deleteStation = useCallback(
    async (stationId: string) => {
      if (currentStation?.id === stationId) {
        stopRadio();
        activeStationRef.current = null;
        setCurrentStation(null);
      }
      await iptvDb.deleteRadioStation(stationId);
      await refreshStations();
    },
    [currentStation?.id, refreshStations, stopRadio]
  );

  return (
    <RadioPlayerContext.Provider
      value={{
        stations,
        currentStation,
        status,
        usingFallback,
        volume,
        isMuted,
        errorMessage,
        playStation,
        toggleStation,
        stopRadio,
        pauseForVideoFocus,
        setVolume,
        toggleMute,
        refreshStations,
        saveStation,
        deleteStation,
      }}
    >
      {children}
    </RadioPlayerContext.Provider>
  );
};

export function useRadioPlayer(): RadioContextValue {
  const ctx = useContext(RadioPlayerContext);
  if (!ctx) {
    throw new Error('useRadioPlayer must be used within RadioPlayerProvider');
  }
  return ctx;
}
