import React from 'react';
import { Radio, Play, Pause, Volume2, VolumeX, Plus, RefreshCw } from 'lucide-react';
import { useRadioPlayer } from '../context/RadioPlayerContext';

interface LiveRadioStripProps {
  onManageStations: () => void;
}

export const LiveRadioStrip: React.FC<LiveRadioStripProps> = ({ onManageStations }) => {
  const {
    stations,
    currentStation,
    status,
    volume,
    isMuted,
    toggleStation,
    setVolume,
    toggleMute,
  } = useRadioPlayer();

  const isAnyActive =
    status === 'playing' || status === 'connecting' || status === 'reconnecting';

  const statusLabel =
    status === 'playing'
      ? 'متصل مباشر'
      : status === 'reconnecting'
      ? 'جاري إعادة الاتصال...'
      : status === 'connecting'
      ? 'جاري الاتصال...'
      : status === 'error'
      ? 'انقطع الاتصال'
      : 'راديو مباشر';

  const statusTextColor =
    status === 'playing'
      ? 'text-emerald-300'
      : status === 'reconnecting' || status === 'connecting'
      ? 'text-amber-300'
      : status === 'error'
      ? 'text-rose-300'
      : 'text-slate-400';

  return (
    <section
      aria-label="شريط الإذاعات المباشرة"
      className="shrink-0 rounded-2xl glass-panel border border-slate-800/90 px-2.5 sm:px-4 py-2 flex flex-col lg:flex-row lg:items-center justify-between gap-2"
    >
      {/* Right Zone: Radio Header & Live Connection Status */}
      <div className="flex items-center justify-between lg:justify-start gap-2.5 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4 text-sky-400" />
          </div>
          <div className="leading-tight">
            <div className="text-xs font-bold text-white whitespace-nowrap">الإذاعة المباشرة</div>
            <div className={`text-[11px] font-semibold whitespace-nowrap flex items-center gap-1 ${statusTextColor}`}>
              {(status === 'reconnecting' || status === 'connecting') && (
                <RefreshCw className="w-3 h-3 animate-spin" />
              )}
              <span>{statusLabel}</span>
            </div>
          </div>
        </div>

        {/* Compact Mobile Volume Controls */}
        <div className="flex lg:hidden items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMute}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-center text-slate-200 cursor-pointer"
            aria-label={isMuted ? 'إلغاء كتم الراديو' : 'كتم الراديو'}
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4 text-sky-300" />
            )}
          </button>
        </div>
      </div>

      {/* Center Zone: 1-Tap Station Cards + Add/Manage Button */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5 lg:pb-0 flex-1 min-w-0">
        {stations.map((station) => {
          const isCurrent = currentStation?.id === station.id;
          const isPlayingThis = isCurrent && status === 'playing';
          const isBusyThis =
            isCurrent && (status === 'connecting' || status === 'reconnecting');

          return (
            <button
              key={station.id}
              type="button"
              onClick={() => toggleStation(station)}
              className={`min-h-[44px] px-3 py-1.5 rounded-xl border flex items-center gap-2.5 text-right transition-colors shrink-0 cursor-pointer ${
                isCurrent && isAnyActive
                  ? 'bg-sky-500/20 border-sky-400/50 text-white'
                  : 'bg-slate-900/75 hover:bg-slate-800/85 border-slate-800 text-slate-200'
              }`}
            >
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  isCurrent && isAnyActive
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 text-sky-300'
                }`}
              >
                {isPlayingThis ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : isBusyThis ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
              </span>

              <div className="min-w-0">
                <div className="text-xs font-bold text-white whitespace-nowrap truncate max-w-[155px]">
                  {station.name}
                </div>
                <div className="text-[10px] text-slate-400 whitespace-nowrap truncate max-w-[155px]">
                  {station.subtitle}
                </div>
              </div>

              {/* Animated Equalizer Bars when playing */}
              {isPlayingThis && (
                <span className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                  <span className="w-0.5 h-full bg-sky-400 rounded-full animate-eq-1" />
                  <span className="w-0.5 h-full bg-sky-300 rounded-full animate-eq-2" />
                  <span className="w-0.5 h-full bg-sky-400 rounded-full animate-eq-3" />
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={onManageStations}
          className="min-h-[44px] px-3 py-1.5 rounded-xl bg-slate-900/60 hover:bg-slate-800 border border-dashed border-slate-700 hover:border-sky-400/50 text-xs font-semibold text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة / إدارة المحطات</span>
        </button>
      </div>

      {/* Left Zone: Desktop/Tablet Volume Slider */}
      <div className="hidden lg:flex items-center gap-2 shrink-0 border-r border-slate-800/80 pr-3">
        <button
          type="button"
          onClick={toggleMute}
          className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-800/80 flex items-center justify-center text-slate-200 cursor-pointer"
          aria-label={isMuted ? 'إلغاء كتم الراديو' : 'كتم الراديو'}
        >
          {isMuted || volume === 0 ? (
            <VolumeX className="w-4 h-4 text-rose-400" />
          ) : (
            <Volume2 className="w-4 h-4 text-sky-300" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={isMuted ? 0 : volume}
          onChange={(e) => setVolume(Number(e.target.value))}
          className="w-20 accent-sky-400 cursor-pointer"
          aria-label="مستوى صوت الراديو"
        />
      </div>
    </section>
  );
};
