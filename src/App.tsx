import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Tv, X } from 'lucide-react';
import type {
  AccountRecord,
  AppRoute,
  AppSettings,
  EpgProgram,
  EpgReminder,
  LiveChannel,
  MediaType,
  PlayerSession,
  ReminderAction,
  SeriesItem,
  VodMovie,
  WatchHistoryItem,
} from './types/iptv';
import { DEFAULT_SETTINGS, iptvDb } from './db/indexedDb';
import { runSilentBackgroundSync } from './services/iptvService';
import { RadioPlayerProvider } from './context/RadioPlayerContext';
import { TopHeader } from './components/TopHeader';
import { HomeDashboard } from './components/HomeDashboard';
import { LiveTvScreen } from './components/LiveTvScreen';
import { MoviesScreen } from './components/MoviesScreen';
import { SeriesScreen } from './components/SeriesScreen';
import { MultiViewScreen } from './components/MultiViewScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { VideoPlayer } from './components/VideoPlayer';
import { FloatingPipPlayer } from './components/FloatingPipPlayer';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { PinLockModal } from './components/PinLockModal';
import { OfflineIndicator } from './components/OfflineIndicator';

function AppShell() {
  const [route, setRoute] = useState<AppRoute>('home');
  const [settingsFocus, setSettingsFocus] = useState<'accounts' | 'radio' | null>(null);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [liveChannels, setLiveChannels] = useState<LiveChannel[]>([]);
  const [movies, setMovies] = useState<VodMovie[]>([]);
  const [series, setSeries] = useState<SeriesItem[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [epgMap, setEpgMap] = useState<Map<string, EpgProgram[]>>(new Map());
  const [reminders, setReminders] = useState<EpgReminder[]>([]);
  const [cacheUsageMb, setCacheUsageMb] = useState<number>(0);

  const [fullscreenSession, setFullscreenSession] = useState<PlayerSession | null>(null);
  const [pipSession, setPipSession] = useState<PlayerSession | null>(null);
  const [selectedLiveFromSearch, setSelectedLiveFromSearch] = useState<LiveChannel | null>(null);
  const [selectedMovieFromSearch, setSelectedMovieFromSearch] = useState<VodMovie | null>(null);
  const [selectedSeriesFromSearch, setSelectedSeriesFromSearch] = useState<SeriesItem | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  // PIN lock & category unlock state
  const [settingsPinUnlocked, setSettingsPinUnlocked] = useState(false);
  const [unlockedCategories, setUnlockedCategories] = useState<Set<string>>(new Set());
  const [pinModalState, setPinModalState] = useState<{
    open: boolean;
    title?: string;
    onVerified: () => void;
  } | null>(null);

  // Active Reminder Toast Banner
  const [reminderToast, setReminderToast] = useState<{
    title: string;
    channelId: string;
  } | null>(null);

  const silentSyncStartedRef = useRef(false);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.isActive) ?? accounts[0] ?? null,
    [accounts]
  );

  const loadAllData = useCallback(async () => {
    const [loadedAccounts, loadedSettings, storageStats, allEpg, loadedReminders] =
      await Promise.all([
        iptvDb.getAccounts(),
        iptvDb.getSettings(),
        iptvDb.getStorageStats(),
        iptvDb.getAllEpgPrograms(),
        iptvDb.getReminders(),
      ]);

    setAccounts(loadedAccounts);
    setSettings(loadedSettings);
    setCacheUsageMb(storageStats.usageMb);
    setReminders(loadedReminders);

    const groupedEpg = new Map<string, EpgProgram[]>();
    for (const p of allEpg) {
      const list = groupedEpg.get(p.channelKey);
      if (list) list.push(p);
      else groupedEpg.set(p.channelKey, [p]);
    }
    for (const list of groupedEpg.values()) {
      list.sort((a, b) => a.startMs - b.startMs);
    }
    setEpgMap(groupedEpg);

    const current = loadedAccounts.find((a) => a.isActive) ?? loadedAccounts[0] ?? null;
    if (!current) {
      setLiveChannels([]);
      setMovies([]);
      setSeries([]);
      setFavoriteIds(new Set());
      setWatchHistory([]);
      return;
    }

    if (loadedSettings.mergeAllAccounts && loadedAccounts.length > 1) {
      const enabledIds = new Set(
        loadedAccounts.filter((a) => a.enabledForMerge ?? true).map((a) => a.id)
      );
      if (enabledIds.size === 0) enabledIds.add(current.id);

      const [allLive, allMovies, allSeries, allFavs, allHist] = await Promise.all([
        iptvDb.getLiveChannels(),
        iptvDb.getMovies(),
        iptvDb.getSeries(),
        iptvDb.getFavorites(),
        iptvDb.getWatchHistory(),
      ]);

      setLiveChannels(allLive.filter((c) => enabledIds.has(c.accountId)));
      setMovies(allMovies.filter((m) => enabledIds.has(m.accountId)));
      setSeries(allSeries.filter((s) => enabledIds.has(s.accountId)));
      setFavoriteIds(new Set(allFavs.map((f) => f.itemId)));
      setWatchHistory(allHist);
    } else {
      const [liveList, movieList, seriesList, favList, histList] = await Promise.all([
        iptvDb.getLiveChannels(current.id),
        iptvDb.getMovies(current.id),
        iptvDb.getSeries(current.id),
        iptvDb.getFavorites(current.id),
        iptvDb.getWatchHistory(current.id),
      ]);

      setLiveChannels(liveList);
      setMovies(movieList);
      setSeries(seriesList);
      setFavoriteIds(new Set(favList.map((f) => f.itemId)));
      setWatchHistory(histList);
    }

    // Trigger non-blocking silent background sync once after boot
    if (!silentSyncStartedRef.current && loadedAccounts.length > 0) {
      silentSyncStartedRef.current = true;
      runSilentBackgroundSync(loadedAccounts, loadedSettings, async () => {
        await loadAllData();
      });
    }
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Smart EPG Reminder Watchdog (15s interval)
  useEffect(() => {
    if (reminders.length === 0) return;

    const checkReminders = async () => {
      const now = Date.now();
      let changed = false;

      for (const rem of reminders) {
        if (rem.triggered) continue;

        if (
          rem.action === 'notify_2min' &&
          now >= rem.startMs - 2 * 60 * 1000 &&
          now < rem.startMs + 60 * 1000
        ) {
          changed = true;
          await iptvDb.saveReminder({ ...rem, triggered: true });
          setReminderToast({
            title: `يبدأ قريباً: ${rem.programTitle} على ${rem.channelName}`,
            channelId: rem.channelId,
          });
        } else if (
          rem.action === 'auto_switch' &&
          now >= rem.startMs &&
          now < rem.startMs + 2 * 60 * 1000
        ) {
          changed = true;
          await iptvDb.saveReminder({ ...rem, triggered: true });
          const targetCh = liveChannels.find((c) => c.id === rem.channelId);
          if (targetCh) {
            setSelectedLiveFromSearch(targetCh);
            setRoute('live');
            setReminderToast({
              title: `تم التحويل التلقائي لمتابعة: ${rem.programTitle}`,
              channelId: rem.channelId,
            });
          }
        }
      }

      if (changed) {
        const refreshed = await iptvDb.getReminders();
        setReminders(refreshed);
      }
    };

    checkReminders();
    const timer = window.setInterval(checkReminders, 15000);
    return () => window.clearInterval(timer);
  }, [reminders, liveChannels]);

  const handleSwitchAccount = async (accountId: string) => {
    await iptvDb.setActiveAccount(accountId);
    setSelectedLiveFromSearch(null);
    await loadAllData();
  };

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await iptvDb.saveSettings(next);
  };

  const handleToggleFavorite = async (mediaType: MediaType, itemId: string) => {
    if (!activeAccount) return;
    const ownerAccountId = itemId.split(':')[0] || activeAccount.id;
    await iptvDb.toggleFavorite(ownerAccountId, mediaType, itemId);
    const favs = settings.mergeAllAccounts
      ? await iptvDb.getFavorites()
      : await iptvDb.getFavorites(activeAccount.id);
    setFavoriteIds(new Set(favs.map((f) => f.itemId)));
  };

  const handleSavePlaybackProgress = useCallback(
    async (session: PlayerSession, positionSeconds: number, durationSeconds: number) => {
      if (!activeAccount) return;
      const targetAccountId = session.accountId || activeAccount.id;
      const entry: WatchHistoryItem = {
        id: `${targetAccountId}:${session.mediaType}:${session.itemId}`,
        accountId: targetAccountId,
        mediaType: session.mediaType,
        itemId: session.itemId,
        title: session.title,
        poster: session.poster,
        streamUrl: session.streamUrl,
        positionSeconds,
        durationSeconds,
        seasonNum: session.seasonNum,
        episodeNum: session.episodeNum,
        episodeId: session.episodeId,
        updatedAt: Date.now(),
      };
      await iptvDb.saveWatchHistory(entry);
      const hist = settings.mergeAllAccounts
        ? await iptvDb.getWatchHistory()
        : await iptvDb.getWatchHistory(activeAccount.id);
      setWatchHistory(hist);
    },
    [activeAccount, settings.mergeAllAccounts]
  );

  const handleSaveReminder = async (
    program: EpgProgram,
    channel: LiveChannel,
    action: ReminderAction
  ) => {
    const reminder: EpgReminder = {
      id: `rem_${program.id}`,
      programId: program.id,
      channelId: channel.id,
      channelName: settings.autoCleanNames ? channel.cleanName || channel.name : channel.name,
      programTitle: program.title,
      startMs: program.startMs,
      action,
      triggered: false,
    };
    await iptvDb.saveReminder(reminder);
    setReminders(await iptvDb.getReminders());
  };

  const handleRemoveReminder = async (reminderId: string) => {
    await iptvDb.deleteReminder(reminderId);
    setReminders(await iptvDb.getReminders());
  };

  const navigateWithPinGuard = useCallback(
    (next: AppRoute) => {
      if (
        next === 'settings' &&
        settings.lockSettingsWithPin &&
        settings.pinHash &&
        !settingsPinUnlocked
      ) {
        setPinModalState({
          open: true,
          title: 'أدخل الرقم السري للدخول إلى الإعدادات',
          onVerified: () => {
            setSettingsPinUnlocked(true);
            setRoute('settings');
          },
        });
        return;
      }
      setRoute(next);
      if (next !== 'live') setSelectedLiveFromSearch(null);
    },
    [settings.lockSettingsWithPin, settings.pinHash, settingsPinUnlocked]
  );

  const requestCategoryUnlock = useCallback(
    (onSuccess: () => void) => {
      if (!settings.pinHash) {
        onSuccess();
        return;
      }
      setPinModalState({
        open: true,
        title: 'هذا التصنيف مقفل — أدخل الرقم السري',
        onVerified: onSuccess,
      });
    },
    [settings.pinHash]
  );

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    for (const c of liveChannels) set.add(c.categoryName);
    for (const m of movies) set.add(m.categoryName);
    for (const s of series) set.add(s.categoryName);
    return Array.from(set);
  }, [liveChannels, movies, series]);

  const liveFavoritesCount = useMemo(
    () => liveChannels.filter((c) => favoriteIds.has(c.id)).length,
    [liveChannels, favoriteIds]
  );

  const continueWatchingMoviesCount = useMemo(
    () => watchHistory.filter((h) => h.mediaType === 'movie').length,
    [watchHistory]
  );

  const recentSeriesEpisodesCount = useMemo(
    () => watchHistory.filter((h) => h.mediaType === 'series').length,
    [watchHistory]
  );

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#060A12] text-slate-100 safe-area-shell overflow-hidden relative">
      {/* Subtle ambient background glow */}
      <div
        className="pointer-events-none fixed inset-0 opacity-45"
        style={{
          background:
            'radial-gradient(circle at 80% 10%, rgba(14, 165, 233, 0.14), transparent 45%), radial-gradient(circle at 15% 85%, rgba(99, 102, 241, 0.10), transparent 40%)',
        }}
        aria-hidden="true"
      />

      <TopHeader
        route={route}
        onNavigate={navigateWithPinGuard}
        accounts={accounts}
        activeAccount={activeAccount}
        onSwitchAccount={handleSwitchAccount}
        onOpenSearch={() => setSearchOpen(true)}
      />

      {/* Smart Reminder Toast */}
      {reminderToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md rounded-2xl glass-panel border border-amber-400/50 p-3 shadow-2xl flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">
              {reminderToast.title}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const ch = liveChannels.find((c) => c.id === reminderToast.channelId);
                if (ch) {
                  setSelectedLiveFromSearch(ch);
                  setRoute('live');
                }
                setReminderToast(null);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Tv className="w-3 h-3" />
              <span>مشاهدة</span>
            </button>
            <button
              type="button"
              onClick={() => setReminderToast(null)}
              className="w-7 h-7 rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-400 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {route === 'home' && (
        <HomeDashboard
          activeAccount={activeAccount}
          accountsCount={accounts.length}
          liveCount={liveChannels.length}
          liveFavoritesCount={liveFavoritesCount}
          movieCount={movies.length}
          continueWatchingCount={continueWatchingMoviesCount}
          seriesCount={series.length}
          recentSeriesCount={recentSeriesEpisodesCount}
          cacheUsageMb={cacheUsageMb}
          onNavigate={navigateWithPinGuard}
          onManageRadio={() => {
            setSettingsFocus('radio');
            navigateWithPinGuard('settings');
          }}
        />
      )}

      {route === 'live' && (
        <LiveTvScreen
          channels={liveChannels}
          accounts={accounts}
          favoriteIds={favoriteIds}
          onToggleFavorite={(id) => handleToggleFavorite('live', id)}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          hasActiveAccount={Boolean(activeAccount)}
          onGoToSettings={() => navigateWithPinGuard('settings')}
          onOpenMultiView={() => setRoute('multiview')}
          onMinimizeToPip={(session) => setPipSession(session)}
          epgMap={epgMap}
          reminders={reminders}
          onSaveReminder={handleSaveReminder}
          onRemoveReminder={handleRemoveReminder}
          onRequestUnlock={requestCategoryUnlock}
          unlockedCategories={unlockedCategories}
          onMarkCategoryUnlocked={(cat) =>
            setUnlockedCategories((prev) => new Set(prev).add(cat))
          }
          initialChannel={selectedLiveFromSearch}
        />
      )}

      {route === 'movies' && (
        <MoviesScreen
          movies={movies}
          accounts={accounts}
          favoriteIds={favoriteIds}
          watchHistory={watchHistory}
          activeAccount={activeAccount}
          settings={settings}
          onToggleFavorite={(id) => handleToggleFavorite('movie', id)}
          onPlaySession={(session) => {
            setPipSession(null);
            setFullscreenSession(session);
          }}
          onGoToSettings={() => navigateWithPinGuard('settings')}
          onRequestUnlock={requestCategoryUnlock}
          unlockedCategories={unlockedCategories}
          onMarkCategoryUnlocked={(cat) =>
            setUnlockedCategories((prev) => new Set(prev).add(cat))
          }
          initialMovie={selectedMovieFromSearch}
          onClearInitialMovie={() => setSelectedMovieFromSearch(null)}
        />
      )}

      {route === 'series' && (
        <SeriesScreen
          seriesList={series}
          accounts={accounts}
          favoriteIds={favoriteIds}
          watchHistory={watchHistory}
          activeAccount={activeAccount}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onToggleFavorite={(id) => handleToggleFavorite('series', id)}
          onPlaySession={(session) => {
            setPipSession(null);
            setFullscreenSession(session);
          }}
          onGoToSettings={() => navigateWithPinGuard('settings')}
          onRequestUnlock={requestCategoryUnlock}
          unlockedCategories={unlockedCategories}
          onMarkCategoryUnlocked={(cat) =>
            setUnlockedCategories((prev) => new Set(prev).add(cat))
          }
          initialSeries={selectedSeriesFromSearch}
          onClearInitialSeries={() => setSelectedSeriesFromSearch(null)}
        />
      )}

      {route === 'multiview' && (
        <MultiViewScreen
          channels={liveChannels}
          settings={settings}
          onExpandToSingle={(ch) => {
            setSelectedLiveFromSearch(ch);
            setRoute('live');
          }}
        />
      )}

      {route === 'settings' && (
        <SettingsScreen
          accounts={accounts}
          settings={settings}
          allCategories={allCategories}
          focusSection={settingsFocus}
          onClearFocusSection={() => setSettingsFocus(null)}
          onUpdateSettings={handleUpdateSettings}
          onRefreshData={loadAllData}
          onSwitchAccount={handleSwitchAccount}
        />
      )}

      {/* Fullscreen Player Overlay */}
      {fullscreenSession && (
        <VideoPlayer
          session={fullscreenSession}
          settings={settings}
          allLiveChannels={liveChannels}
          onClose={() => setFullscreenSession(null)}
          onOpenSettings={() => {
            setFullscreenSession(null);
            navigateWithPinGuard('settings');
          }}
          onUpdateSettings={handleUpdateSettings}
          onMinimizeToPip={(session) => {
            setFullscreenSession(null);
            setPipSession(session);
          }}
          onSaveProgress={(pos, dur) =>
            handleSavePlaybackProgress(fullscreenSession, pos, dur)
          }
        />
      )}

      {/* Floating In-App Mini-Player */}
      {pipSession && !fullscreenSession && (
        <FloatingPipPlayer
          session={pipSession}
          settings={settings}
          onExpand={() => {
            setFullscreenSession(pipSession);
            setPipSession(null);
          }}
          onClose={() => setPipSession(null)}
        />
      )}

      {/* Global Instant Search Modal */}
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        liveChannels={liveChannels}
        movies={movies}
        series={series}
        settings={settings}
        epgMap={epgMap}
        onSelectLive={(ch) => {
          setSelectedLiveFromSearch(ch);
          setRoute('live');
        }}
        onSelectMovie={(m) => {
          setSelectedMovieFromSearch(m);
          setRoute('movies');
        }}
        onSelectSeries={(s) => {
          setSelectedSeriesFromSearch(s);
          setRoute('series');
        }}
      />

      {/* PIN Verification Modal */}
      <PinLockModal
        open={Boolean(pinModalState?.open)}
        title={pinModalState?.title}
        pinHash={settings.pinHash}
        pinSalt={settings.pinSalt}
        onSuccess={() => {
          const cb = pinModalState?.onVerified;
          setPinModalState(null);
          cb?.();
        }}
        onCancel={() => setPinModalState(null)}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <RadioPlayerProvider>
      <AppShell />
    </RadioPlayerProvider>
  );
}
