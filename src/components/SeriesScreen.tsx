import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Search,
  Star,
  Clapperboard,
  Play,
  X,
  CheckCircle2,
  Settings,
  Lock,
} from 'lucide-react';
import type {
  AccountRecord,
  AppSettings,
  PlayerSession,
  SeriesEpisode,
  SeriesItem,
  WatchHistoryItem,
} from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';
import { fetchXtreamSeriesDetails } from '../services/iptvService';

interface SeriesScreenProps {
  seriesList: SeriesItem[];
  accounts?: AccountRecord[];
  favoriteIds: Set<string>;
  watchHistory: WatchHistoryItem[];
  activeAccount: AccountRecord | null;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onToggleFavorite: (itemId: string) => void;
  onPlaySession: (session: PlayerSession) => void;
  onGoToSettings: () => void;
  onRequestUnlock?: (onSuccess: () => void) => void;
  unlockedCategories?: Set<string>;
  onMarkCategoryUnlocked?: (catName: string) => void;
  initialSeries?: SeriesItem | null;
  onClearInitialSeries?: () => void;
}

export const SeriesScreen: React.FC<SeriesScreenProps> = ({
  seriesList,
  accounts,
  favoriteIds,
  watchHistory,
  activeAccount,
  settings,
  onUpdateSettings,
  onToggleFavorite,
  onPlaySession,
  onGoToSettings,
  onRequestUnlock,
  unlockedCategories,
  onMarkCategoryUnlocked,
  initialSeries,
  onClearInitialSeries,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedSeries, setSelectedSeries] = useState<SeriesItem | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<string>('1');
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);

  const gridRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(5);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchTerm.trim().toLowerCase()), 180);
    return () => window.clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    if (initialSeries) {
      openSeriesDetail(initialSeries);
      onClearInitialSeries?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSeries]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const updateCols = () => {
      const w = el.clientWidth;
      if (w >= 1200) setCols(6);
      else if (w >= 960) setCols(5);
      else if (w >= 700) setCols(4);
      else if (w >= 480) setCols(3);
      else setCols(2);
    };
    updateCols();
    const ro = new ResizeObserver(updateCols);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const watchedEpisodeIds = useMemo(() => {
    const set = new Set<string>();
    for (const h of watchHistory) {
      if (h.mediaType === 'series' && h.episodeId) {
        set.add(h.episodeId);
      }
    }
    return set;
  }, [watchHistory]);

  const catPrefs = settings.categoryPreferences || {};

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of seriesList) {
      if (catPrefs[s.categoryName]?.hidden) continue;
      set.add(s.categoryName);
    }
    return Array.from(set).sort(
      (a, b) => (catPrefs[a]?.order ?? Number.MAX_SAFE_INTEGER) - (catPrefs[b]?.order ?? Number.MAX_SAFE_INTEGER)
    );
  }, [seriesList, catPrefs]);

  const filteredSeries = useMemo(() => {
    return seriesList.filter((s) => {
      const pref = catPrefs[s.categoryName];
      if (pref?.hidden) return false;
      if (pref?.locked && settings.pinHash && !unlockedCategories?.has(s.categoryName)) {
        return false;
      }
      if (onlyFavorites && !favoriteIds.has(s.id)) return false;
      if (selectedCategory !== 'ALL' && s.categoryName !== selectedCategory) return false;
      if (debouncedSearch) {
        const clean = (settings.autoCleanNames ? s.cleanName || s.name : s.name).toLowerCase();
        if (!clean.includes(debouncedSearch) && !s.name.toLowerCase().includes(debouncedSearch)) {
          return false;
        }
      }
      return true;
    });
  }, [
    seriesList,
    catPrefs,
    settings.pinHash,
    settings.autoCleanNames,
    unlockedCategories,
    onlyFavorites,
    favoriteIds,
    selectedCategory,
    debouncedSearch,
  ]);

  const rowCount = Math.ceil(filteredSeries.length / cols);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => gridRef.current,
    estimateSize: () => 270,
    overscan: 4,
  });

  const openSeriesDetail = async (item: SeriesItem) => {
    setSelectedSeries(item);
    const existingSeasons = item.seasons ? Object.keys(item.seasons) : [];
    if (existingSeasons.length > 0) {
      setSelectedSeason(existingSeasons[0]);
      return;
    }
    const ownerAccount = accounts?.find((a) => a.id === item.accountId) ?? activeAccount;
    if (ownerAccount?.type === 'xtream') {
      setLoadingEpisodes(true);
      try {
        const enriched = await fetchXtreamSeriesDetails(ownerAccount, item, settings);
        setSelectedSeries(enriched);
        const keys = enriched.seasons ? Object.keys(enriched.seasons) : [];
        if (keys.length > 0) setSelectedSeason(keys[0]);
      } finally {
        setLoadingEpisodes(false);
      }
    }
  };

  const launchEpisode = (seriesItem: SeriesItem, seasonKey: string, epIndex: number) => {
    const seasonsMap = seriesItem.seasons || {};
    const seasonKeys = Object.keys(seasonsMap).sort((a, b) => Number(a) - Number(b));
    const currentList = seasonsMap[seasonKey] || [];
    const episode = currentList[epIndex];
    if (!episode) return;

    // Determine next episode across current or next season
    let nextEp: SeriesEpisode | undefined;
    let nextSeasonKey = seasonKey;
    let nextEpIndex = epIndex + 1;

    if (nextEpIndex < currentList.length) {
      nextEp = currentList[nextEpIndex];
    } else {
      const sPos = seasonKeys.indexOf(seasonKey);
      if (sPos !== -1 && sPos + 1 < seasonKeys.length) {
        nextSeasonKey = seasonKeys[sPos + 1];
        nextEpIndex = 0;
        nextEp = seasonsMap[nextSeasonKey]?.[0];
      }
    }

    const displayName = settings.autoCleanNames
      ? seriesItem.cleanName || seriesItem.name
      : seriesItem.name;

    onPlaySession({
      title: `${displayName} — ح${episode.episodeNum}`,
      subtitle: `الموسم ${episode.seasonNum} · ${episode.title}`,
      streamUrl: episode.streamUrl,
      mediaType: 'series',
      itemId: seriesItem.id,
      accountId: seriesItem.accountId,
      poster: episode.poster || seriesItem.poster,
      seasonNum: episode.seasonNum,
      episodeNum: episode.episodeNum,
      episodeId: episode.id,
      nextEpisode: nextEp,
      onPlayNextEpisode: nextEp
        ? () => launchEpisode(seriesItem, nextSeasonKey, nextEpIndex)
        : undefined,
    });
    setSelectedSeries(null);
  };

  if (!activeAccount || seriesList.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl glass-panel border border-slate-800 p-6 text-center">
          <Clapperboard className="w-12 h-12 text-emerald-300 mx-auto mb-3" />
          <h2 className="font-display text-lg font-bold text-white mb-2">
            {activeAccount ? 'لا توجد مسلسلات متاحة في هذا الحساب' : 'لا يوجد حساب نشط'}
          </h2>
          <p className="text-sm text-slate-400 mb-5">
            قم بإضافة اشتراك Xtream Codes أو قائمة M3U تحتوي على مسلسلات من الإعدادات.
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

  const seasonKeys = selectedSeries?.seasons
    ? Object.keys(selectedSeries.seasons).sort((a, b) => Number(a) - Number(b))
    : [];
  const activeEpisodes = selectedSeries?.seasons?.[selectedSeason] ?? [];

  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-7xl w-full mx-auto px-3 sm:px-5 py-3 gap-3 overflow-hidden">
      {/* Search + Favorites Toolbar */}
      <div className="shrink-0 flex items-center gap-2">
        <div className="flex-1 glass-panel rounded-xl px-3 flex items-center gap-2 border border-slate-800/80">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ابحث عن مسلسل..."
            className="flex-1 bg-transparent text-white placeholder-slate-500 focus:outline-none min-h-[44px]"
          />
          <span className="font-mono-tabular text-xs text-slate-400">{filteredSeries.length}</span>
        </div>

        <button
          type="button"
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 ${
            onlyFavorites
              ? 'bg-amber-400 text-slate-950'
              : 'glass-panel text-slate-300 hover:text-white'
          }`}
        >
          <Star className="w-3.5 h-3.5" />
          <span>المفضلة</span>
        </button>
      </div>

      {/* Category Filter Strip */}
      <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('ALL')}
          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer ${
            selectedCategory === 'ALL'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
              : 'bg-slate-900/70 text-slate-300 border border-slate-800 hover:border-slate-700'
          }`}
        >
          جميع التصنيفات
        </button>
        {categories.map((cat) => {
          const isLocked = Boolean(catPrefs[cat]?.locked && settings.pinHash && !unlockedCategories?.has(cat));
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                if (isLocked && onRequestUnlock) {
                  onRequestUnlock(() => {
                    onMarkCategoryUnlocked?.(cat);
                    setSelectedCategory(cat);
                  });
                  return;
                }
                setSelectedCategory(cat);
              }}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                selectedCategory === cat
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 font-semibold'
                  : 'bg-slate-900/70 text-slate-300 border border-slate-800 hover:border-slate-700'
              }`}
            >
              {isLocked && <Lock className="w-3 h-3 text-amber-400" />}
              <span>{cat}</span>
            </button>
          );
        })}
      </div>

      {/* Virtualized Series Grid */}
      <div ref={gridRef} className="flex-1 min-h-0 overflow-y-auto pr-1">
        {filteredSeries.length === 0 ? (
          <div className="text-center text-sm text-slate-400 py-14">
            لا توجد مسلسلات مطابقة للفلتر المحدد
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
              const startIndex = virtualRow.index * cols;
              const rowItems = filteredSeries.slice(startIndex, startIndex + cols);

              return (
                <div
                  key={virtualRow.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  }}
                  className="grid gap-3 pb-3"
                >
                  {rowItems.map((series) => {
                    const isFav = favoriteIds.has(series.id);
                    return (
                      <div
                        key={series.id}
                        className="group relative rounded-2xl glass-card-interactive overflow-hidden flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => openSeriesDetail(series)}
                          className="flex-1 flex flex-col text-right cursor-pointer min-h-0"
                        >
                          <div className="relative w-full flex-1 min-h-0 overflow-hidden bg-slate-950">
                            <MediaThumbnail
                              src={series.poster}
                              alt={series.name}
                              kind="series"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 to-transparent" />
                          </div>
                          <div className="p-2.5 shrink-0">
                            <h3 className="text-xs sm:text-sm font-semibold text-white truncate">
                              {settings.autoCleanNames ? series.cleanName || series.name : series.name}
                            </h3>
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              {series.categoryName}
                              {series.year ? ` · ${series.year}` : ''}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(series.id)}
                          className="absolute top-2 left-2 w-9 h-9 rounded-xl bg-black/65 backdrop-blur-md flex items-center justify-center cursor-pointer hover:bg-black/85"
                          aria-label={isFav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Series Detail Sheet (Seasons & Episodes) */}
      {selectedSeries && (
        <div className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-3xl max-h-[90dvh] rounded-3xl glass-panel border border-slate-700/80 shadow-2xl flex flex-col overflow-hidden">
            {/* Header & Synopsis */}
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-start gap-4 shrink-0">
              <div className="w-20 sm:w-28 aspect-[2/3] rounded-xl overflow-hidden bg-slate-950 shrink-0">
                <MediaThumbnail
                  src={selectedSeries.poster}
                  alt={selectedSeries.name}
                  kind="series"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-lg sm:text-xl font-bold text-white truncate">
                    {settings.autoCleanNames
                      ? selectedSeries.cleanName || selectedSeries.name
                      : selectedSeries.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSelectedSeries(null)}
                    className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer shrink-0"
                    aria-label="إغلاق"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <p className="text-xs text-slate-400 mt-0.5">
                  {selectedSeries.categoryName}
                  {selectedSeries.rating ? ` · ★ ${selectedSeries.rating}` : ''}
                </p>

                {selectedSeries.plot && (
                  <p className="text-xs text-slate-300 mt-2 line-clamp-2">{selectedSeries.plot}</p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.autoPlayNextEpisode}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...settings,
                          autoPlayNextEpisode: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-emerald-400 rounded cursor-pointer"
                    />
                    <span>تشغيل تلقائي للحلقة التالية</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Season Tabs */}
            {seasonKeys.length > 0 && (
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {seasonKeys.map((sk) => (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => setSelectedSeason(sk)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      selectedSeason === sk
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    الموسم {sk}
                  </button>
                ))}
              </div>
            )}

            {/* Episodes List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loadingEpisodes ? (
                <div className="text-center text-sm text-slate-300 py-10">
                  جاري جلب المواسم والحلقات...
                </div>
              ) : activeEpisodes.length === 0 ? (
                <div className="text-center text-sm text-slate-400 py-10">
                  لا توجد حلقات متاحة لهذا الموسم
                </div>
              ) : (
                activeEpisodes.map((ep, idx) => {
                  const isWatched = watchedEpisodeIds.has(ep.id);
                  return (
                    <button
                      key={ep.id}
                      type="button"
                      onClick={() => launchEpisode(selectedSeries, selectedSeason, idx)}
                      className="w-full min-h-[56px] p-3 rounded-2xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-800 flex items-center justify-between gap-3 text-right cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                          <Play className="w-4 h-4 text-emerald-300 fill-emerald-300" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-semibold text-white truncate">
                            الحلقة {ep.episodeNum}: {ep.title}
                          </div>
                          {ep.duration && (
                            <div className="text-[11px] text-slate-400">{ep.duration}</div>
                          )}
                        </div>
                      </div>

                      {isWatched && (
                        <span className="text-xs text-emerald-300 flex items-center gap-1 shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                          <span className="hidden sm:inline">تمت المشاهدة</span>
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
