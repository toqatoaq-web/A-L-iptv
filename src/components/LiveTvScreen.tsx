import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Search,
  Star,
  Tv,
  PanelRightOpen,
  PanelRightClose,
  Settings,
  CalendarClock,
  Grid2x2,
  Lock,
  ArrowDownAZ,
  History,
} from 'lucide-react';
import type {
  AccountRecord,
  AppSettings,
  EpgProgram,
  EpgReminder,
  LiveChannel,
  PlayerSession,
  ReminderAction,
} from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';
import { VideoPlayer } from './VideoPlayer';
import { EpgCatchupModal } from './EpgCatchupModal';
import { getChannelNowNext } from '../services/epgService';

interface LiveTvScreenProps {
  channels: LiveChannel[];
  accounts: AccountRecord[];
  favoriteIds: Set<string>;
  onToggleFavorite: (itemId: string) => void;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  hasActiveAccount: boolean;
  onGoToSettings: () => void;
  onOpenMultiView: () => void;
  onMinimizeToPip: (session: PlayerSession) => void;
  epgMap: Map<string, EpgProgram[]>;
  reminders: EpgReminder[];
  onSaveReminder: (
    program: EpgProgram,
    channel: LiveChannel,
    action: ReminderAction
  ) => Promise<void>;
  onRemoveReminder: (reminderId: string) => Promise<void>;
  onRequestUnlock: (onSuccess: () => void) => void;
  unlockedCategories: Set<string>;
  onMarkCategoryUnlocked: (catName: string) => void;
  initialChannel?: LiveChannel | null;
}

export const LiveTvScreen: React.FC<LiveTvScreenProps> = ({
  channels,
  accounts,
  favoriteIds,
  onToggleFavorite,
  settings,
  onUpdateSettings,
  hasActiveAccount,
  onGoToSettings,
  onOpenMultiView,
  onMinimizeToPip,
  epgMap,
  reminders,
  onSaveReminder,
  onRemoveReminder,
  onRequestUnlock,
  unlockedCategories,
  onMarkCategoryUnlocked,
  initialChannel,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string>('ALL');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortAlpha, setSortAlpha] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [catSearch, setCatSearch] = useState('');
  const [activeChannel, setActiveChannel] = useState<LiveChannel | null>(
    initialChannel ?? null
  );
  const [catchupSession, setCatchupSession] = useState<PlayerSession | null>(null);
  const [epgModalChannel, setEpgModalChannel] = useState<LiveChannel | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const listParentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchTerm.trim().toLowerCase()), 150);
    return () => window.clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    if (initialChannel) {
      setCatchupSession(null);
      setActiveChannel(initialChannel);
    } else if (!activeChannel && channels.length > 0) {
      setActiveChannel(channels[0]);
    }
  }, [initialChannel, channels, activeChannel]);

  const sourceAccounts = useMemo(() => {
    const map = new Map<string, string>();
    for (const ch of channels) {
      if (!map.has(ch.accountId)) {
        map.set(ch.accountId, ch.accountName || ch.accountId);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [channels]);

  const catPrefs = settings.categoryPreferences || {};

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of channels) {
      if (selectedAccountFilter !== 'ALL' && ch.accountId !== selectedAccountFilter) continue;
      if (catPrefs[ch.categoryName]?.hidden) continue;
      counts.set(ch.categoryName, (counts.get(ch.categoryName) ?? 0) + 1);
    }

    let list = Array.from(counts.entries()).map(([name, count]) => ({
      name,
      count,
      order: catPrefs[name]?.order ?? Number.MAX_SAFE_INTEGER,
      locked: Boolean(catPrefs[name]?.locked && settings.pinHash),
    }));

    list.sort((a, b) => a.order - b.order);

    if (catSearch.trim()) {
      const q = catSearch.trim().toLowerCase();
      list = list.filter((c) => c.name.toLowerCase().includes(q));
    }
    return list;
  }, [channels, selectedAccountFilter, catPrefs, settings.pinHash, catSearch]);

  const filteredChannels = useMemo(() => {
    const result = channels.filter((ch) => {
      if (selectedAccountFilter !== 'ALL' && ch.accountId !== selectedAccountFilter) return false;
      const pref = catPrefs[ch.categoryName];
      if (pref?.hidden) return false;
      if (pref?.locked && settings.pinHash && !unlockedCategories.has(ch.categoryName)) {
        return false;
      }
      if (onlyFavorites && !favoriteIds.has(ch.id)) return false;
      if (selectedCategory !== 'ALL' && ch.categoryName !== selectedCategory) return false;
      if (debouncedSearch) {
        const display = (settings.autoCleanNames ? ch.cleanName || ch.name : ch.name).toLowerCase();
        if (!display.includes(debouncedSearch) && !ch.name.toLowerCase().includes(debouncedSearch)) {
          return false;
        }
      }
      return true;
    });

    if (sortAlpha) {
      return [...result].sort((a, b) => {
        const nameA = settings.autoCleanNames ? a.cleanName || a.name : a.name;
        const nameB = settings.autoCleanNames ? b.cleanName || b.name : b.name;
        return nameA.localeCompare(nameB, 'ar');
      });
    }
    return result;
  }, [
    channels,
    selectedAccountFilter,
    catPrefs,
    settings.pinHash,
    settings.autoCleanNames,
    unlockedCategories,
    onlyFavorites,
    favoriteIds,
    selectedCategory,
    debouncedSearch,
    sortAlpha,
  ]);

  const rowVirtualizer = useVirtualizer({
    count: filteredChannels.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 82,
    overscan: 10,
  });

  if (!hasActiveAccount || channels.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl glass-panel border border-slate-800 p-6 text-center">
          <Tv className="w-12 h-12 text-sky-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-bold text-white mb-2">
            {hasActiveAccount ? 'لا توجد قنوات بث مباشر مخزنة' : 'لا يوجد حساب نشط'}
          </h2>
          <p className="text-sm text-slate-400 mb-5">
            {hasActiveAccount
              ? 'قم بمزامنة الحساب أو تحميل قائمة M3U من صفحة الإعدادات لعرض القنوات.'
              : 'أضف حساب Xtream Codes أو قائمة M3U من الإعدادات لبدء مشاهدة القنوات.'}
          </p>
          <button
            type="button"
            onClick={onGoToSettings}
            className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span>الانتقال إلى الإعدادات</span>
          </button>
        </div>
      </div>
    );
  }

  const activeDisplayName = activeChannel
    ? settings.autoCleanNames
      ? activeChannel.cleanName || activeChannel.name
      : activeChannel.name
    : '';

  const playerSession: PlayerSession | null =
    catchupSession ??
    (activeChannel
      ? {
          title: activeDisplayName,
          subtitle: activeChannel.accountName
            ? `${activeChannel.categoryName} · ${activeChannel.accountName}`
            : activeChannel.categoryName,
          streamUrl: activeChannel.streamUrl,
          fallbackTsUrl: activeChannel.fallbackTsUrl,
          mediaType: 'live',
          itemId: activeChannel.id,
          accountId: activeChannel.accountId,
          poster: activeChannel.logo,
          customUserAgent: activeChannel.customUserAgent,
          customReferer: activeChannel.customReferer,
        }
      : null);

  const epgModalAccount = epgModalChannel
    ? accounts.find((a) => a.id === epgModalChannel.accountId) ??
      accounts.find((a) => a.isActive) ??
      accounts[0] ??
      null
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 sm:gap-3 p-2 sm:p-3 max-w-[1600px] w-full mx-auto overflow-hidden">
      {/* Mobile Drawer Toggle & Multi-View Bar */}
      <div className="flex lg:hidden items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setDrawerOpen((v) => !v)}
          className="min-h-[44px] px-3.5 rounded-xl glass-panel border border-slate-700/70 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer"
        >
          {drawerOpen ? (
            <PanelRightClose className="w-4 h-4 text-sky-400" />
          ) : (
            <PanelRightOpen className="w-4 h-4 text-sky-400" />
          )}
          <span>{drawerOpen ? 'إخفاء القنوات' : 'القنوات والأقسام'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenMultiView}
          className="min-h-[44px] px-3 rounded-xl bg-sky-500/15 border border-sky-400/40 text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Grid2x2 className="w-4 h-4" />
          <span>تعدد الشاشات</span>
        </button>
      </div>

      {/* Collapsible Categories + Virtualized Channel List */}
      <aside
        className={`${
          drawerOpen ? 'flex' : 'hidden lg:flex'
        } flex-col sm:flex-row lg:w-[480px] xl:w-[540px] shrink-0 gap-2 min-h-0 h-[44dvh] sm:h-[48dvh] lg:h-full`}
      >
        {/* Categories Sidebar */}
        <div className="w-full sm:w-44 lg:w-48 glass-panel rounded-2xl border border-slate-800/80 flex flex-col min-h-0 shrink-0 max-h-36 sm:max-h-full">
          <div className="p-2 border-b border-slate-800/80 space-y-1.5">
            <input
              type="search"
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              placeholder="تصفية الأقسام..."
              className="w-full bg-slate-900/80 border border-slate-700/70 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
            {sourceAccounts.length > 1 && (
              <select
                value={selectedAccountFilter}
                onChange={(e) => setSelectedAccountFilter(e.target.value)}
                className="w-full bg-slate-900/90 border border-slate-700/70 rounded-lg px-2 py-1 text-xs text-sky-300 focus:outline-none focus:border-sky-400"
                aria-label="تصفية حسب السيرفر"
              >
                <option value="ALL">جميع المصادر ({sourceAccounts.length})</option>
                {sourceAccounts.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            <button
              type="button"
              onClick={() => {
                setOnlyFavorites(false);
                setSelectedCategory('ALL');
              }}
              className={`w-full min-h-[40px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                !onlyFavorites && selectedCategory === 'ALL'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                  : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <span>كل القنوات</span>
              <span className="font-mono-tabular text-[11px] opacity-80">{channels.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setOnlyFavorites((v) => !v)}
              className={`w-full min-h-[40px] px-2.5 rounded-xl text-xs font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                onlyFavorites
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>المفضلة</span>
              </span>
              <span className="font-mono-tabular text-[11px] opacity-80">
                {favoriteIds.size}
              </span>
            </button>

            {categories.map((cat) => {
              const isLocked = cat.locked && !unlockedCategories.has(cat.name);
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => {
                    if (isLocked) {
                      onRequestUnlock(() => {
                        onMarkCategoryUnlocked(cat.name);
                        setOnlyFavorites(false);
                        setSelectedCategory(cat.name);
                      });
                      return;
                    }
                    setOnlyFavorites(false);
                    setSelectedCategory(cat.name);
                  }}
                  className={`w-full min-h-[40px] px-2.5 rounded-xl text-xs flex items-center justify-between gap-2 text-right cursor-pointer transition-colors ${
                    !onlyFavorites && selectedCategory === cat.name
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40 font-semibold'
                      : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  <span className="truncate flex items-center gap-1.5 min-w-0">
                    {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <span className="font-mono-tabular text-[11px] opacity-70 shrink-0">
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Virtualized Channel List */}
        <div className="flex-1 glass-panel rounded-2xl border border-slate-800/80 flex flex-col min-h-0 min-w-0">
          <div className="p-2 border-b border-slate-800/80 flex items-center gap-1.5">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث في القنوات..."
              className="flex-1 bg-transparent text-white placeholder-slate-500 focus:outline-none min-h-[38px] min-w-0"
            />
            <button
              type="button"
              onClick={() => setSortAlpha((v) => !v)}
              className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center cursor-pointer ${
                sortAlpha
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                  : 'text-slate-400 hover:bg-slate-800'
              }`}
              title="ترتيب أبجدي"
            >
              <ArrowDownAZ className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenMultiView}
              className="hidden lg:flex min-h-[34px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 text-[11px] font-semibold items-center gap-1 cursor-pointer shrink-0"
              title="مشاهدة عدة قنوات معاً"
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              <span>تعدد</span>
            </button>
            <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
              {filteredChannels.length}
            </span>
          </div>

          <div ref={listParentRef} className="flex-1 overflow-y-auto p-1.5">
            {filteredChannels.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-10">
                لا توجد قنوات مطابقة للبحث الحالي
              </div>
            ) : (
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: 'relative',
                  width: '100%',
                }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const ch = filteredChannels[virtualRow.index];
                  const isSelected = activeChannel?.id === ch.id;
                  const isFav = favoriteIds.has(ch.id);
                  const displayName = settings.autoCleanNames
                    ? ch.cleanName || ch.name
                    : ch.name;

                  const epgKey = (ch.tvgId || ch.streamId).toLowerCase();
                  const epgProgs = epgMap.get(epgKey) || [];
                  const epgSnap = getChannelNowNext(epgProgs, nowMs);

                  return (
                    <div
                      key={ch.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${virtualRow.size}px`,
                        transform: `translateY(${virtualRow.start}px)`,
                      }}
                      className="py-0.5"
                    >
                      <div
                        className={`h-full px-2 rounded-xl flex items-center justify-between gap-1.5 border transition-colors ${
                          isSelected
                            ? 'bg-sky-500/20 border-sky-400/50'
                            : 'bg-slate-900/50 hover:bg-slate-800/70 border-slate-800/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setCatchupSession(null);
                            setActiveChannel(ch);
                            if (window.innerWidth < 1024) {
                              setDrawerOpen(false);
                            }
                          }}
                          className="flex-1 min-w-0 h-full flex items-center gap-2.5 text-right cursor-pointer py-1.5"
                        >
                          <MediaThumbnail
                            src={ch.logo}
                            alt={displayName}
                            kind="live"
                            className="w-10 h-10 rounded-lg object-contain bg-slate-950/90 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-semibold text-white truncate">
                                {displayName}
                              </span>
                              {ch.hasCatchup && (
                                <History
                                  className="w-3 h-3 text-emerald-400 shrink-0"
                                  aria-label="يدعم Catch-Up"
                                />
                              )}
                            </div>

                            {epgSnap.current ? (
                              <div className="mt-0.5 space-y-1">
                                <div className="flex items-center justify-between gap-1 text-[10px] text-sky-300">
                                  <span className="truncate">{epgSnap.current.title}</span>
                                  <span className="font-mono-tabular shrink-0 text-slate-400">
                                    -{epgSnap.remainingMinutes}د
                                  </span>
                                </div>
                                <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
                                  <div
                                    className="h-full bg-sky-400"
                                    style={{ width: `${epgSnap.progressPct}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400 truncate">
                                {ch.accountName && sourceAccounts.length > 1
                                  ? `${ch.categoryName} · ${ch.accountName}`
                                  : ch.categoryName}
                              </div>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setEpgModalChannel(ch)}
                          className={`min-h-[40px] min-w-[38px] rounded-lg hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer ${
                            ch.hasCatchup ? 'text-emerald-400' : 'text-slate-400 hover:text-sky-300'
                          }`}
                          title="دليل البرامج و Catch-Up"
                          aria-label="دليل البرامج و Catch-Up"
                        >
                          <CalendarClock className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(ch.id)}
                          className="min-h-[40px] min-w-[38px] rounded-lg hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
                          aria-label={isFav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-500'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Embedded Live / Catch-Up Player */}
      <section className="flex-1 min-h-0 min-w-0 flex flex-col gap-2">
        {catchupSession && activeChannel && (
          <div className="shrink-0 rounded-xl bg-emerald-500/15 border border-emerald-400/40 px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="text-emerald-200 truncate">
              تشغيل من الأرشيف (Catch-Up): {catchupSession.title}
            </span>
            <button
              type="button"
              onClick={() => setCatchupSession(null)}
              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
            >
              العودة للبث المباشر
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0">
          {playerSession ? (
            <VideoPlayer
              session={playerSession}
              settings={settings}
              embedded
              allLiveChannels={channels}
              onOpenSettings={onGoToSettings}
              onUpdateSettings={onUpdateSettings}
              onMinimizeToPip={onMinimizeToPip}
            />
          ) : (
            <div className="w-full h-full rounded-2xl glass-panel border border-slate-800 flex items-center justify-center text-slate-400 text-sm">
              اختر قناة لبدء البث المباشر
            </div>
          )}
        </div>
      </section>

      {/* EPG & Catch-Up Modal */}
      <EpgCatchupModal
        channel={epgModalChannel}
        account={epgModalAccount}
        settings={settings}
        reminders={reminders}
        onClose={() => setEpgModalChannel(null)}
        onPlayCatchup={(prog, catchupUrl) => {
          if (!epgModalChannel) return;
          setActiveChannel(epgModalChannel);
          setCatchupSession({
            title: `${settings.autoCleanNames ? epgModalChannel.cleanName || epgModalChannel.name : epgModalChannel.name} — ${prog.title}`,
            subtitle: 'إعادة بث (Catch-Up TV)',
            streamUrl: catchupUrl,
            mediaType: 'live',
            itemId: epgModalChannel.id,
            accountId: epgModalChannel.accountId,
            poster: epgModalChannel.logo,
            isCatchup: true,
          });
        }}
        onToggleReminder={async (prog, action) => {
          if (!epgModalChannel) return;
          await onSaveReminder(prog, epgModalChannel, action);
        }}
        onRemoveReminder={onRemoveReminder}
      />
    </div>
  );
};
