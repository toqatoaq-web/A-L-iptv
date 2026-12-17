import React, { useEffect, useState } from 'react';
import {
  X,
  CalendarClock,
  History,
  Bell,
  BellOff,
  Play,
  Tv,
  RefreshCw,
} from 'lucide-react';
import type {
  AccountRecord,
  AppSettings,
  EpgProgram,
  EpgReminder,
  LiveChannel,
  ReminderAction,
} from '../types/iptv';
import { buildXtreamCatchupUrl, syncXtreamChannelEpg } from '../services/epgService';
import { iptvDb } from '../db/indexedDb';

interface EpgCatchupModalProps {
  channel: LiveChannel | null;
  account: AccountRecord | null;
  settings: AppSettings;
  reminders: EpgReminder[];
  onClose: () => void;
  onPlayCatchup: (program: EpgProgram, catchupUrl: string) => void;
  onToggleReminder: (program: EpgProgram, action: ReminderAction) => Promise<void>;
  onRemoveReminder: (reminderId: string) => Promise<void>;
}

function formatTimeShort(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatDayShort(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString('ar-EG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export const EpgCatchupModal: React.FC<EpgCatchupModalProps> = ({
  channel,
  account,
  settings,
  reminders,
  onClose,
  onPlayCatchup,
  onToggleReminder,
  onRemoveReminder,
}) => {
  const [programs, setPrograms] = useState<EpgProgram[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'upcoming' | 'catchup'>('upcoming');
  const [reminderMenuId, setReminderMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!channel) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      const key = (channel.tvgId || channel.streamId).toLowerCase();
      let cached = await iptvDb.getEpgForChannel(key);
      if (cached.length === 0 && account?.type === 'xtream') {
        cached = await syncXtreamChannelEpg(account, channel, settings);
      }
      if (active) {
        setPrograms(cached);
        setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [channel, account, settings]);

  if (!channel) return null;

  const now = Date.now();
  const pastPrograms = programs
    .filter((p) => p.endMs <= now)
    .sort((a, b) => b.startMs - a.startMs);
  const currentAndFuture = programs.filter((p) => p.endMs > now);

  const reminderMap = new Map(reminders.map((r) => [r.programId, r]));

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-2xl max-h-[88dvh] rounded-3xl glass-panel border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-white truncate flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-sky-400 shrink-0" />
              <span>دليل البرامج والرجوع بالزمن — {channel.cleanName || channel.name}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {channel.hasCatchup
                ? `يدعم الرجوع بالزمن (Catch-Up) لمدة ${channel.catchupDays || 3} أيام`
                : 'جدول البرامج والمباريات القادمة والتنبيهات الذكية'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('upcoming')}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === 'upcoming'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span>الحالي والقادم ({currentAndFuture.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('catchup')}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === 'catchup'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>البرامج السابقة / Catch-Up ({pastPrograms.length})</span>
            </button>
          </div>

          {account?.type === 'xtream' && (
            <button
              type="button"
              onClick={async () => {
                setLoading(true);
                const refreshed = await syncXtreamChannelEpg(account, channel, settings);
                setPrograms(refreshed);
                setLoading(false);
              }}
              className="min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">تحديث الدليل</span>
            </button>
          )}
        </div>

        {/* Program List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading ? (
            <div className="text-center py-12 text-sm text-slate-300">
              جاري جلب جدول البرامج من الخادم...
            </div>
          ) : tab === 'upcoming' ? (
            currentAndFuture.length === 0 ? (
              <div className="text-center py-12 text-sm text-slate-400">
                لا تتوفر بيانات EPG حالية أو قادمة لهذه القناة. يمكنك مزامنة ملف XMLTV من الإعدادات.
              </div>
            ) : (
              currentAndFuture.map((prog) => {
                const isLive = prog.startMs <= now && prog.endMs > now;
                const existingRem = reminderMap.get(prog.id);
                const pct = isLive
                  ? Math.min(100, Math.round(((now - prog.startMs) / (prog.endMs - prog.startMs)) * 100))
                  : 0;

                return (
                  <div
                    key={prog.id}
                    className={`rounded-2xl p-3.5 border ${
                      isLive
                        ? 'bg-sky-500/15 border-sky-400/50'
                        : 'bg-slate-900/65 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] text-slate-300 mb-1">
                          <span className="font-mono-tabular text-sky-300 font-semibold">
                            {formatTimeShort(prog.startMs)} - {formatTimeShort(prog.endMs)}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span>{formatDayShort(prog.startMs)}</span>
                          {isLive && (
                            <span className="text-emerald-300 font-bold">· يُعرض الآن</span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-white">{prog.title}</h3>
                        {prog.description && (
                          <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                            {prog.description}
                          </p>
                        )}
                      </div>

                      {!isLive && (
                        <div className="relative shrink-0">
                          {existingRem ? (
                            <button
                              type="button"
                              onClick={() => onRemoveReminder(existingRem.id)}
                              className="min-h-[40px] px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                            >
                              <BellOff className="w-3.5 h-3.5" />
                              <span>
                                {existingRem.action === 'auto_switch'
                                  ? 'تحويل تلقائي مفعل'
                                  : 'تنبيه مفعل'}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setReminderMenuId((prev) => (prev === prog.id ? null : prog.id))
                              }
                              className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>تذكير</span>
                            </button>
                          )}

                          {reminderMenuId === prog.id && (
                            <div className="absolute left-0 mt-1 w-56 rounded-xl glass-panel border border-slate-700 p-1.5 shadow-2xl z-30 space-y-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onToggleReminder(prog, 'notify_2min');
                                  setReminderMenuId(null);
                                }}
                                className="w-full min-h-[38px] px-3 rounded-lg hover:bg-slate-800 text-xs text-white text-right cursor-pointer"
                              >
                                تنبيه قبل البداية بدقيقتين
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await onToggleReminder(prog, 'auto_switch');
                                  setReminderMenuId(null);
                                }}
                                className="w-full min-h-[38px] px-3 rounded-lg hover:bg-slate-800 text-xs text-emerald-300 text-right cursor-pointer"
                              >
                                تحويل القناة تلقائياً عند البدء
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {isLive && (
                      <div className="mt-2.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-sky-400 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )
          ) : pastPrograms.length === 0 ? (
            <div className="text-center py-12 text-sm text-slate-400">
              لا توجد برامج سابقة مسجلة في جدول هذه القناة.
            </div>
          ) : (
            pastPrograms.map((prog) => {
              const canReplay = channel.hasCatchup && account?.type === 'xtream';
              return (
                <div
                  key={prog.id}
                  className="rounded-2xl p-3.5 bg-slate-900/65 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-1">
                      <span className="font-mono-tabular text-emerald-300">
                        {formatTimeShort(prog.startMs)} - {formatTimeShort(prog.endMs)}
                      </span>
                      <span>·</span>
                      <span>{formatDayShort(prog.startMs)}</span>
                    </div>
                    <h3 className="text-sm font-bold text-white truncate">{prog.title}</h3>
                    {prog.description && (
                      <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">
                        {prog.description}
                      </p>
                    )}
                  </div>

                  {canReplay ? (
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildXtreamCatchupUrl(account, channel, prog);
                        onPlayCatchup(prog, url);
                        onClose();
                      }}
                      className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-slate-950" />
                      <span>تشغيل الإعادة</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500 shrink-0">
                      الأرشيف غير مدعوم
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
