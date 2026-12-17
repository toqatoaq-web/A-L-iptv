import React, { useMemo, useState, useEffect } from 'react';
import { Search, X, Radio, Film, Clapperboard } from 'lucide-react';
import type { LiveChannel, SeriesItem, VodMovie } from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  liveChannels: LiveChannel[];
  movies: VodMovie[];
  series: SeriesItem[];
  onSelectLive: (channel: LiveChannel) => void;
  onSelectMovie: (movie: VodMovie) => void;
  onSelectSeries: (seriesItem: SeriesItem) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  onClose,
  liveChannels,
  movies,
  series,
  onSelectLive,
  onSelectMovie,
  onSelectSeries,
}) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim().toLowerCase()), 180);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const results = useMemo(() => {
    if (!debouncedQuery || debouncedQuery.length < 2) {
      return { live: [], movies: [], series: [] };
    }
    return {
      live: liveChannels
        .filter((c) => c.name.toLowerCase().includes(debouncedQuery))
        .slice(0, 15),
      movies: movies
        .filter((m) => m.name.toLowerCase().includes(debouncedQuery))
        .slice(0, 15),
      series: series
        .filter((s) => s.name.toLowerCase().includes(debouncedQuery))
        .slice(0, 15),
    };
  }, [debouncedQuery, liveChannels, movies, series]);

  if (!open) return null;

  const totalCount = results.live.length + results.movies.length + results.series.length;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-start justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl glass-panel border border-slate-700/80 shadow-2xl overflow-hidden mt-4 sm:mt-10">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <Search className="w-5 h-5 text-sky-400 shrink-0" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن قناة، فيلم، أو مسلسل..."
            className="flex-1 bg-transparent text-white placeholder-slate-400 focus:outline-none min-h-[44px]"
          />
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
            aria-label="إغلاق البحث"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="max-h-[65dvh] overflow-y-auto p-4 space-y-5">
          {!debouncedQuery || debouncedQuery.length < 2 ? (
            <p className="text-center text-sm text-slate-400 py-8">
              اكتب حرفين على الأقل للبحث الفوري عبر جميع القنوات والأفلام والمسلسلات المخزنة محلياً
            </p>
          ) : totalCount === 0 ? (
            <p className="text-center text-sm text-slate-400 py-8">
              لا توجد نتائج مطابقة لعبارة "{query}"
            </p>
          ) : (
            <>
              {results.live.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-sky-300 mb-2 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5" />
                    <span>البث المباشر ({results.live.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.live.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          onSelectLive(ch);
                          onClose();
                        }}
                        className="min-h-[48px] p-2 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 text-right cursor-pointer"
                      >
                        <MediaThumbnail
                          src={ch.logo}
                          alt={ch.name}
                          kind="live"
                          className="w-10 h-10 rounded-lg object-contain bg-slate-950 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{ch.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">{ch.categoryName}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.movies.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-indigo-300 mb-2 flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5" />
                    <span>الأفلام ({results.movies.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.movies.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSelectMovie(m);
                          onClose();
                        }}
                        className="min-h-[48px] p-2 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 text-right cursor-pointer"
                      >
                        <MediaThumbnail
                          src={m.poster}
                          alt={m.name}
                          kind="movie"
                          className="w-10 h-12 rounded-lg object-cover bg-slate-950 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{m.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">{m.categoryName}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {results.series.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-emerald-300 mb-2 flex items-center gap-1.5">
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>المسلسلات ({results.series.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {results.series.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          onSelectSeries(s);
                          onClose();
                        }}
                        className="min-h-[48px] p-2 rounded-xl bg-slate-900/70 hover:bg-slate-800 border border-slate-800 flex items-center gap-3 text-right cursor-pointer"
                      >
                        <MediaThumbnail
                          src={s.poster}
                          alt={s.name}
                          kind="series"
                          className="w-10 h-12 rounded-lg object-cover bg-slate-950 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{s.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">{s.categoryName}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
