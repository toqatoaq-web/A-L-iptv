import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Search,
  Star,
  Film,
  Play,
  X,
  Clock,
  Calendar,
  Settings,
  Lock,
} from 'lucide-react';
import type {
  AccountRecord,
  AppSettings,
  PlayerSession,
  VodMovie,
  WatchHistoryItem,
} from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';
import { fetchXtreamVodDetails } from '../services/iptvService';
import { formatDurationSeconds } from '../utils/dateUtils';

interface MoviesScreenProps {
  movies: VodMovie[];
  accounts?: AccountRecord[];
  favoriteIds: Set<string>;
  watchHistory: WatchHistoryItem[];
  activeAccount: AccountRecord | null;
  settings: AppSettings;
  onToggleFavorite: (itemId: string) => void;
  onPlaySession: (session: PlayerSession) => void;
  onGoToSettings: () => void;
  onRequestUnlock?: (onSuccess: () => void) => void;
  unlockedCategories?: Set<string>;
  onMarkCategoryUnlocked?: (catName: string) => void;
  initialMovie?: VodMovie | null;
  onClearInitialMovie?: () => void;
}

export const MoviesScreen: React.FC<MoviesScreenProps> = ({
  movies,
  accounts,
  favoriteIds,
  watchHistory,
  activeAccount,
  settings,
  onToggleFavorite,
  onPlaySession,
  onGoToSettings,
  onRequestUnlock,
  unlockedCategories,
  onMarkCategoryUnlocked,
  initialMovie,
  onClearInitialMovie,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [filterMode, setFilterMode] = useState<'all' | 'favorites' | 'continue'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedMovie, setSelectedMovie] = useState<VodMovie | null>(initialMovie ?? null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  const gridRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(5);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchTerm.trim().toLowerCase()), 180);
    return () => window.clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    if (initialMovie) {
      openMovieDetail(initialMovie);
      onClearInitialMovie?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMovie]);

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

  const historyMap = useMemo(() => {
    const map = new Map<string, WatchHistoryItem>();
    for (const h of watchHistory) {
      if (h.mediaType === 'movie') map.set(h.itemId, h);
    }
    return map;
  }, [watchHistory]);

  const catPrefs = settings.categoryPreferences || {};

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const m of movies) {
      if (catPrefs[m.categoryName]?.hidden) continue;
      set.add(m.categoryName);
    }
    return Array.from(set).sort(
      (a, b) => (catPrefs[a]?.order ?? Number.MAX_SAFE_INTEGER) - (catPrefs[b]?.order ?? Number.MAX_SAFE_INTEGER)
    );
  }, [movies, catPrefs]);

  const filteredMovies = useMemo(() => {
    return movies.filter((m) => {
      const pref = catPrefs[m.categoryName];
      if (pref?.hidden) return false;
      if (pref?.locked && settings.pinHash && !unlockedCategories?.has(m.categoryName)) {
        return false;
      }
      if (filterMode === 'favorites' && !favoriteIds.has(m.id)) return false;
      if (filterMode === 'continue' && !historyMap.has(m.id)) return false;
      if (selectedCategory !== 'ALL' && m.categoryName !== selectedCategory) return false;
      if (debouncedSearch) {
        const clean = (settings.autoCleanNames ? m.cleanName || m.name : m.name).toLowerCase();
        if (!clean.includes(debouncedSearch) && !m.name.toLowerCase().includes(debouncedSearch)) {
          return false;
        }
      }
      return true;
    });
  }, [
    movies,
    catPrefs,
    settings.pinHash,
    settings.autoCleanNames,
    unlockedCategories,
    filterMode,
    favoriteIds,
    historyMap,
    selectedCategory,
    debouncedSearch,
  ]);

  const rowCount = Math.ceil(filteredMovies.length / cols);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => gridRef.current,
    estimateSize: () => 270,
    overscan: 4,
  });

  const openMovieDetail = async (movie: VodMovie) => {
    setSelectedMovie(movie);
    const ownerAccount = accounts?.find((a) => a.id === movie.accountId) ?? activeAccount;
    if (ownerAccount?.type === 'xtream' && !movie.plot) {
      setLoadingDetails(true);
      try {
        const enriched = await fetchXtreamVodDetails(ownerAccount, movie, settings);
        setSelectedMovie(enriched);
      } finally {
        setLoadingDetails(false);
      }
    }
  };

  if (!activeAccount || movies.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl glass-panel border border-slate-800 p-6 text-center">
          <Film className="w-12 h-12 text-indigo-300 mx-auto mb-3" />
          <h2 className="font-display text-lg font-bold text-white mb-2">
            {activeAccount ? 'لا توجد أفلام متاحة في هذا الحساب' : 'لا يوجد حساب نشط'}
          </h2>
          <p className="text-sm text-slate-400 mb-5">
            قم بإضافة اشتراك Xtream Codes أو قائمة M3U تحتوي على أفلام VOD من الإعدادات.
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

  const activeMovieHistory = selectedMovie ? historyMap.get(selectedMovie.id) : undefined;

  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-7xl w-full mx-auto px-3 sm:px-5 py-3 gap-3 overflow-hidden">
      {/* Search + Mode Filter Toolbar */}
      <div className="shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="flex-1 glass-panel rounded-xl px-3 flex items-center gap-2 border border-slate-800/80">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ابحث عن فيلم..."
            className="flex-1 bg-transparent text-white placeholder-slate-500 focus:outline-none min-h-[44px]"
          />
          <span className="font-mono-tabular text-xs text-slate-400">{filteredMovies.length}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap ${
              filterMode === 'all'
                ? 'bg-sky-500 text-slate-950'
                : 'glass-panel text-slate-300 hover:text-white'
            }`}
          >
            الكل
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('continue')}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              filterMode === 'continue'
                ? 'bg-indigo-500 text-white'
                : 'glass-panel text-slate-300 hover:text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5" />
            <span>متابعة المشاهدة</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('favorites')}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              filterMode === 'favorites'
                ? 'bg-amber-400 text-slate-950'
                : 'glass-panel text-slate-300 hover:text-white'
            }`}
          >
            <Star className="w-3.5 h-3.5" />
            <span>المفضلة</span>
          </button>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('ALL')}
          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer ${
            selectedCategory === 'ALL'
              ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50'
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
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-400/50 font-semibold'
                  : 'bg-slate-900/70 text-slate-300 border border-slate-800 hover:border-slate-700'
              }`}
            >
              {isLocked && <Lock className="w-3 h-3 text-amber-400" />}
              <span>{cat}</span>
            </button>
          );
        })}
      </div>

      {/* Virtualized Poster Grid */}
      <div ref={gridRef} className="flex-1 min-h-0 overflow-y-auto pr-1">
        {filteredMovies.length === 0 ? (
          <div className="text-center text-sm text-slate-400 py-14">
            لا توجد أفلام مطابقة للفلتر المحدد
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
              const rowItems = filteredMovies.slice(startIndex, startIndex + cols);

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
                  {rowItems.map((movie) => {
                    const isFav = favoriteIds.has(movie.id);
                    const hist = historyMap.get(movie.id);
                    const progressPct =
                      hist && hist.durationSeconds > 0
                        ? Math.min(100, Math.round((hist.positionSeconds / hist.durationSeconds) * 100))
                        : 0;

                    return (
                      <div
                        key={movie.id}
                        className="group relative rounded-2xl glass-card-interactive overflow-hidden flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => openMovieDetail(movie)}
                          className="flex-1 flex flex-col text-right cursor-pointer min-h-0"
                        >
                          <div className="relative w-full flex-1 min-h-0 overflow-hidden bg-slate-950">
                            <MediaThumbnail
                              src={movie.poster}
                              alt={movie.name}
                              kind="movie"
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 to-transparent" />
                            {progressPct > 0 && (
                              <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-800">
                                <div
                                  className="h-full bg-sky-400"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            )}
                          </div>
                          <div className="p-2.5 shrink-0">
                            <h3 className="text-xs sm:text-sm font-semibold text-white truncate">
                              {settings.autoCleanNames ? movie.cleanName || movie.name : movie.name}
                            </h3>
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              {movie.categoryName}
                              {movie.year ? ` · ${movie.year}` : ''}
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(movie.id)}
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

      {/* Movie Detail Sheet */}
      {selectedMovie && (
        <div className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl glass-panel border border-slate-700/80 shadow-2xl overflow-hidden my-auto">
            <div className="flex flex-col sm:flex-row gap-4 p-4 sm:p-6">
              <div className="w-32 sm:w-44 aspect-[2/3] rounded-2xl overflow-hidden bg-slate-950 shrink-0 mx-auto sm:mx-0">
                <MediaThumbnail
                  src={selectedMovie.poster}
                  alt={selectedMovie.name}
                  kind="movie"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="flex-1 min-w-0 flex flex-col justify-between text-right">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="font-display text-lg sm:text-2xl font-bold text-white">
                      {settings.autoCleanNames
                        ? selectedMovie.cleanName || selectedMovie.name
                        : selectedMovie.name}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSelectedMovie(null)}
                      className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer shrink-0"
                      aria-label="إغلاق"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 mt-1.5">
                    <span>{selectedMovie.categoryName}</span>
                    {selectedMovie.year && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-sky-400" />
                          {selectedMovie.year}
                        </span>
                      </>
                    )}
                    {selectedMovie.duration && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-sky-400" />
                          {selectedMovie.duration}
                        </span>
                      </>
                    )}
                    {selectedMovie.rating && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="text-amber-300 font-semibold">
                          ★ {selectedMovie.rating}
                        </span>
                      </>
                    )}
                  </div>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mt-3 max-h-32 overflow-y-auto">
                    {loadingDetails
                      ? 'جاري تحميل تفاصيل الفيلم...'
                      : selectedMovie.plot || 'لا يوجد وصف تفصيلي متاح لهذا الفيلم.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-5 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      const resumeSec =
                        activeMovieHistory && activeMovieHistory.positionSeconds > 10
                          ? activeMovieHistory.positionSeconds
                          : 0;
                      onPlaySession({
                        title: settings.autoCleanNames
                          ? selectedMovie.cleanName || selectedMovie.name
                          : selectedMovie.name,
                        subtitle: selectedMovie.categoryName,
                        streamUrl: selectedMovie.streamUrl,
                        mediaType: 'movie',
                        itemId: selectedMovie.id,
                        accountId: selectedMovie.accountId,
                        poster: selectedMovie.poster,
                        resumeSeconds: resumeSec,
                      });
                      setSelectedMovie(null);
                    }}
                    className="flex-1 min-h-[46px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-slate-950" />
                    <span>
                      {activeMovieHistory && activeMovieHistory.positionSeconds > 10
                        ? `استئناف من ${formatDurationSeconds(activeMovieHistory.positionSeconds)}`
                        : 'تشغيل الفيلم'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFavorite(selectedMovie.id)}
                    className="min-h-[46px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-sm flex items-center gap-1.5 cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        favoriteIds.has(selectedMovie.id)
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-400'
                      }`}
                    />
                    <span>المفضلة</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
