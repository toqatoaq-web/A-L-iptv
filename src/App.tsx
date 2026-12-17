import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AccountRecord,
  AppRoute,
  AppSettings,
  LiveChannel,
  MediaType,
  PlayerSession,
  SeriesItem,
  VodMovie,
  WatchHistoryItem,
} from './types/iptv';
import { DEFAULT_SETTINGS, iptvDb } from './db/indexedDb';
import { RadioPlayerProvider } from './context/RadioPlayerContext';
import { TopHeader } from './components/TopHeader';
import { HomeDashboard } from './components/HomeDashboard';
import { LiveTvScreen } from './components/LiveTvScreen';
import { MoviesScreen } from './components/MoviesScreen';
import { SeriesScreen } from './components/SeriesScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { VideoPlayer } from './components/VideoPlayer';
import { GlobalSearchModal } from './components/GlobalSearchModal';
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
  const [cacheUsageMb, setCacheUsageMb] = useState<number>(0);

  const [fullscreenSession, setFullscreenSession] = useState<PlayerSession | null>(null);
  const [selectedLiveFromSearch, setSelectedLiveFromSearch] = useState<LiveChannel | null>(null);
  const [selectedMovieFromSearch, setSelectedMovieFromSearch] = useState<VodMovie | null>(null);
  const [selectedSeriesFromSearch, setSelectedSeriesFromSearch] = useState<SeriesItem | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.isActive) ?? accounts[0] ?? null,
    [accounts]
  );

  const loadAllData = useCallback(async () => {
    const [loadedAccounts, loadedSettings, storageStats] = await Promise.all([
      iptvDb.getAccounts(),
      iptvDb.getSettings(),
      iptvDb.getStorageStats(),
    ]);
    setAccounts(loadedAccounts);
    setSettings(loadedSettings);
    setCacheUsageMb(storageStats.usageMb);

    const current = loadedAccounts.find((a) => a.isActive) ?? loadedAccounts[0] ?? null;
    if (!current) {
      setLiveChannels([]);
      setMovies([]);
      setSeries([]);
      setFavoriteIds(new Set());
      setWatchHistory([]);
      return;
    }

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
  }, []);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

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
    await iptvDb.toggleFavorite(activeAccount.id, mediaType, itemId);
    const favs = await iptvDb.getFavorites(activeAccount.id);
    setFavoriteIds(new Set(favs.map((f) => f.itemId)));
  };

  const handleSavePlaybackProgress = useCallback(
    async (session: PlayerSession, positionSeconds: number, durationSeconds: number) => {
      if (!activeAccount) return;
      const entry: WatchHistoryItem = {
        id: `${activeAccount.id}:${session.mediaType}:${session.itemId}`,
        accountId: activeAccount.id,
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
      const hist = await iptvDb.getWatchHistory(activeAccount.id);
      setWatchHistory(hist);
    },
    [activeAccount]
  );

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
        onNavigate={(next) => {
          setRoute(next);
          if (next !== 'live') setSelectedLiveFromSearch(null);
        }}
        accounts={accounts}
        activeAccount={activeAccount}
        onSwitchAccount={handleSwitchAccount}
        onOpenSearch={() => setSearchOpen(true)}
      />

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
          onNavigate={setRoute}
          onManageRadio={() => {
            setSettingsFocus('radio');
            setRoute('settings');
          }}
        />
      )}

      {route === 'live' && (
        <LiveTvScreen
          channels={liveChannels}
          favoriteIds={favoriteIds}
          onToggleFavorite={(id) => handleToggleFavorite('live', id)}
          settings={settings}
          hasActiveAccount={Boolean(activeAccount)}
          onGoToSettings={() => setRoute('settings')}
          initialChannel={selectedLiveFromSearch}
        />
      )}

      {route === 'movies' && (
        <MoviesScreen
          movies={movies}
          favoriteIds={favoriteIds}
          watchHistory={watchHistory}
          activeAccount={activeAccount}
          settings={settings}
          onToggleFavorite={(id) => handleToggleFavorite('movie', id)}
          onPlaySession={(session) => setFullscreenSession(session)}
          onGoToSettings={() => setRoute('settings')}
          initialMovie={selectedMovieFromSearch}
          onClearInitialMovie={() => setSelectedMovieFromSearch(null)}
        />
      )}

      {route === 'series' && (
        <SeriesScreen
          seriesList={series}
          favoriteIds={favoriteIds}
          watchHistory={watchHistory}
          activeAccount={activeAccount}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onToggleFavorite={(id) => handleToggleFavorite('series', id)}
          onPlaySession={(session) => setFullscreenSession(session)}
          onGoToSettings={() => setRoute('settings')}
          initialSeries={selectedSeriesFromSearch}
          onClearInitialSeries={() => setSelectedSeriesFromSearch(null)}
        />
      )}

      {route === 'settings' && (
        <SettingsScreen
          accounts={accounts}
          settings={settings}
          focusSection={settingsFocus}
          onClearFocusSection={() => setSettingsFocus(null)}
          onUpdateSettings={handleUpdateSettings}
          onRefreshData={loadAllData}
          onSwitchAccount={handleSwitchAccount}
        />
      )}

      {/* Fullscreen VOD / Series Player Overlay */}
      {fullscreenSession && (
        <VideoPlayer
          session={fullscreenSession}
          settings={settings}
          onClose={() => setFullscreenSession(null)}
          onOpenSettings={() => {
            setFullscreenSession(null);
            setRoute('settings');
          }}
          onSaveProgress={(pos, dur) =>
            handleSavePlaybackProgress(fullscreenSession, pos, dur)
          }
        />
      )}

      {/* Global Search Modal */}
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        liveChannels={liveChannels}
        movies={movies}
        series={series}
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
