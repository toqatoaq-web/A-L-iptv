import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';
import {
  Volume2,
  VolumeX,
  Maximize2,
  Plus,
  X,
  Search,
  Grid2x2,
  Columns2,
  LayoutGrid,
  Tv,
} from 'lucide-react';
import type { AppSettings, LiveChannel } from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';

interface MultiViewTileProps {
  channel: LiveChannel | null;
  index: number;
  isAudioActive: boolean;
  settings: AppSettings;
  onActivateAudio: () => void;
  onOpenPicker: () => void;
  onExpandChannel: (channel: LiveChannel) => void;
  onClearTile: () => void;
}

const MultiViewTile: React.FC<MultiViewTileProps> = ({
  channel,
  index,
  isAudioActive,
  settings,
  onActivateAudio,
  onOpenPicker,
  onExpandChannel,
  onClearTile,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const mpegtsRef = useRef<mpegts.Player | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const cleanup = () => {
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

    cleanup();
    setErrorText(null);

    if (!channel) return;

    const url = channel.streamUrl;
    const lower = url.toLowerCase();
    const isStability = settings.bufferMode === 'stability';

    if ((lower.endsWith('.ts') || lower.includes('.ts?')) && mpegts.isSupported()) {
      const player = mpegts.createPlayer(
        { type: 'mpegts', isLive: true, url },
        {
          enableWorker: true,
          liveBufferLatencyChasing: !isStability,
          liveBufferLatencyMaxLatency: isStability ? 6 : 1.8,
        }
      );
      mpegtsRef.current = player;
      player.attachMediaElement(video);
      player.load();
      player.on(mpegts.Events.ERROR, () => setErrorText('تعذر تشغيل البث في هذه النافذة'));
      video.play().catch(() => undefined);
    } else if (lower.includes('.m3u8') && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: !isStability,
        maxBufferLength: isStability ? 40 : 8,
        maxMaxBufferLength: isStability ? 80 : 16,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) {
          setErrorText('تعذر تحميل البث المباشر');
        }
      });
    } else {
      video.src = url;
      video.play().catch(() => undefined);
    }

    return cleanup;
  }, [channel, settings.bufferMode]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = !isAudioActive;
    }
  }, [isAudioActive]);

  if (!channel) {
    return (
      <div className="rounded-2xl glass-panel border border-dashed border-slate-700/80 flex flex-col items-center justify-center p-4 gap-3 min-h-[160px]">
        <Tv className="w-8 h-8 text-slate-500" />
        <span className="text-xs text-slate-400">شاشة {index + 1} فارغة</span>
        <button
          type="button"
          onClick={onOpenPicker}
          className="min-h-[44px] px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>اختيار قناة</span>
        </button>
      </div>
    );
  }

  return (
    <div
      onClick={onActivateAudio}
      className={`relative rounded-2xl overflow-hidden bg-black border-2 transition-colors cursor-pointer flex items-center justify-center min-h-[160px] ${
        isAudioActive ? 'border-sky-400 shadow-lg shadow-sky-500/20' : 'border-slate-800'
      }`}
    >
      <video
        ref={videoRef}
        playsInline
        muted={!isAudioActive}
        crossOrigin="anonymous"
        className="w-full h-full object-contain bg-black"
      />

      {errorText && (
        <div className="absolute inset-0 bg-black/75 flex items-center justify-center p-3 text-center">
          <span className="text-xs text-amber-300">{errorText}</span>
        </div>
      )}

      {/* Top Overlay Bar */}
      <div
        className="absolute inset-x-0 top-0 p-2 bg-gradient-to-b from-black/85 to-transparent flex items-center justify-between gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onActivateAudio}
          className="min-h-[36px] px-2.5 rounded-lg bg-slate-900/85 border border-slate-700/70 flex items-center gap-1.5 text-xs text-white cursor-pointer max-w-[65%]"
        >
          {isAudioActive ? (
            <Volume2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          )}
          <span className="truncate font-semibold">
            {settings.autoCleanNames ? channel.cleanName || channel.name : channel.name}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenPicker}
            className="min-h-[36px] px-2 rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700/70 text-[11px] text-slate-200 cursor-pointer"
            title="تبديل القناة"
          >
            تبديل
          </button>
          <button
            type="button"
            onClick={() => onExpandChannel(channel)}
            className="min-h-[36px] min-w-[36px] rounded-lg bg-slate-900/85 hover:bg-slate-800 border border-slate-700/70 text-white flex items-center justify-center cursor-pointer"
            title="تكبير لملء الشاشة"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClearTile}
            className="min-h-[36px] min-w-[36px] rounded-lg bg-slate-900/85 hover:bg-rose-900/80 border border-slate-700/70 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
            title="إغلاق الشاشة"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface MultiViewScreenProps {
  channels: LiveChannel[];
  settings: AppSettings;
  onExpandToSingle: (channel: LiveChannel) => void;
}

export const MultiViewScreen: React.FC<MultiViewScreenProps> = ({
  channels,
  settings,
  onExpandToSingle,
}) => {
  const [slotCount, setSlotCount] = useState<2 | 3 | 4>(4);
  const [slots, setSlots] = useState<(LiveChannel | null)[]>(() => [
    channels[0] ?? null,
    channels[1] ?? null,
    channels[2] ?? null,
    channels[3] ?? null,
  ]);
  const [activeAudioIndex, setActiveAudioIndex] = useState<number>(0);
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');

  const visibleSlots = slots.slice(0, slotCount);

  const filteredPickerChannels = React.useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    const list = q
      ? channels.filter((c) => (c.cleanName || c.name).toLowerCase().includes(q))
      : channels;
    return list.slice(0, 60);
  }, [channels, pickerQuery]);

  const gridClass =
    slotCount === 2
      ? 'grid-cols-1 md:grid-cols-2'
      : slotCount === 3
      ? 'grid-cols-1 md:grid-cols-3'
      : 'grid-cols-1 sm:grid-cols-2';

  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-[1600px] w-full mx-auto p-2 sm:p-3 gap-2.5 overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 glass-panel rounded-2xl border border-slate-800/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs sm:text-sm font-semibold text-white">
          البث متعدد الشاشات — اضغط على أي شاشة لتفعيل صوتها تلقائياً وكتم الباقي
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSlotCount(2)}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              slotCount === 2
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Columns2 className="w-4 h-4" />
            <span>2</span>
          </button>
          <button
            type="button"
            onClick={() => setSlotCount(3)}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              slotCount === 3
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
            <span>3</span>
          </button>
          <button
            type="button"
            onClick={() => setSlotCount(4)}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              slotCount === 4
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Grid2x2 className="w-4 h-4" />
            <span>4</span>
          </button>
        </div>
      </div>

      {/* Multi-View Grid */}
      <div className={`flex-1 min-h-0 grid ${gridClass} gap-2.5 overflow-y-auto`}>
        {visibleSlots.map((ch, idx) => (
          <MultiViewTile
            key={idx}
            index={idx}
            channel={ch}
            isAudioActive={activeAudioIndex === idx}
            settings={settings}
            onActivateAudio={() => setActiveAudioIndex(idx)}
            onOpenPicker={() => {
              setPickerQuery('');
              setPickerSlot(idx);
            }}
            onExpandChannel={onExpandToSingle}
            onClearTile={() =>
              setSlots((prev) => prev.map((item, i) => (i === idx ? null : item)))
            }
          />
        ))}
      </div>

      {/* Channel Picker Modal */}
      {pickerSlot !== null && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="w-full max-w-lg max-h-[80dvh] rounded-2xl glass-panel border border-slate-700 flex flex-col overflow-hidden">
            <div className="p-3 border-b border-slate-800 flex items-center gap-2">
              <Search className="w-4 h-4 text-sky-400 shrink-0" />
              <input
                type="search"
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder={`اختر قناة للشاشة ${pickerSlot + 1}...`}
                className="flex-1 bg-transparent text-white placeholder-slate-400 focus:outline-none min-h-[40px]"
              />
              <button
                type="button"
                onClick={() => setPickerSlot(null)}
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredPickerChannels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSlots((prev) =>
                      prev.map((item, i) => (i === pickerSlot ? c : item))
                    );
                    setActiveAudioIndex(pickerSlot);
                    setPickerSlot(null);
                  }}
                  className="w-full min-h-[48px] px-3 py-2 rounded-xl hover:bg-slate-800/80 flex items-center gap-3 text-right cursor-pointer"
                >
                  <MediaThumbnail
                    src={c.logo}
                    alt={c.name}
                    kind="live"
                    className="w-9 h-9 rounded-lg object-contain bg-slate-950 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-white truncate">
                      {settings.autoCleanNames ? c.cleanName || c.name : c.name}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">{c.categoryName}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
