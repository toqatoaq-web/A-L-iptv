import React, { useMemo, useState, useEffect } from 'react';
import { Search, X, Radio, Film, Clapperboard } from 'lucide-react';
import type {
  AppSettings,
  EpgProgram,
  LiveChannel,
  SeriesItem,
  VodMovie,
} from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';
import { getChannelNowNext } from '../services/epgService';

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  liveChannels: LiveChannel[];
  movies: VodMovie[];
  series: SeriesItem[];
  settings?: AppSettings;
  epgMap?: Map<string, EpgProgram[]>;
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
  settings,
  epgMap,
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
    const now = Date.now();
    const catPrefs = settings?.categoryPreferences || {};

    return {
      live: liveChannels
        .filter((c) => {
          if (catPrefs[c.categoryName]?.hidden) return false;
          const clean = (c.cleanName || c.name).toLowerCase();
          if (clean.includes(debouncedQuery) || c.name.toLowerCase().includes(debouncedQuery)) {
            return true;
          }
          if (epgMap) {
            const key = (c.tvgId || c.streamId).toLowerCase();
            const progs = epgMap.get(key);
            if (progs) {
              const snap = getChannelNowNext(progs, now);
              if (snap.current?.title.toLowerCase().includes(debouncedQuery)) return true;
            }
          }
          return false;
        })
        .slice(0, 20),
      movies: movies
        .filter((m) => {
          if (catPrefs[m.categoryName]?.hidden) return false;
          const clean = (m.cleanName || m.name).toLowerCase();
          return clean.includes(debouncedQuery) || m.name.toLowerCase().includes(debouncedQuery);
        })
        .slice(0, 20),
      series: series
        .filter((s) => {
          if (catPrefs[s.categoryName]?.hidden) return false;
          const clean = (s.cleanName || s.name).toLowerCase();
          return clean.includes(debouncedQuery) || s.name.toLowerCase().includes(debouncedQuery);
        })
        .slice(0, 20),
    };
  }, [debouncedQuery, liveChannels, movies, series, settings?.categoryPreferences, epgMap]);

  if (!open) return null;

  const totalCount = results.live.length + results.movies.length + results.series.length;
  const useClean = settings?.autoCleanNames ?? true;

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
            placeholder="ابحث عبر جميع القوائم (قنوات، أفلام، مسلسلات، برامج EPG)..."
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
              اكتب حرفين على الأقل للبحث الفوري عبر جميع المصادر المدمجة والقوائم المحلية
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
                    {results.live.map((ch) => {
                      const title = useClean ? ch.cleanName || ch.name : ch.name;
                      const key = (ch.tvgId || ch.streamId).toLowerCase();
                      const nowProg = epgMap ? getChannelNowNext(epgMap.get(key) || []).current : null;
                      return (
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
                            alt={title}
                            kind="live"
                            className="w-10 h-10 rounded-lg object-contain bg-slate-950 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{title}</div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {nowProg ? `الآن: ${nowProg.title}` : ch.categoryName}
                              {ch.accountName ? ` · ${ch.accountName}` : ''}
                            </div>
                          </div>
                        </button>
                      );
                    })}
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
                    {results.movies.map((m) => {
                      const title = useClean ? m.cleanName || m.name : m.name;
                      return (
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
                            alt={title}
                            kind="movie"
                            className="w-10 h-12 rounded-lg object-cover bg-slate-950 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{title}</div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {m.categoryName}
                              {m.accountName ? ` · ${m.accountName}` : ''}
                            </div>
                          </div>
                        </button>
                      );
                    })}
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
                    {results.series.map((s) => {
                      const title = useClean ? s.cleanName || s.name : s.name;
                      return (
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
                            alt={title}
                            kind="series"
                            className="w-10 h-12 rounded-lg object-cover bg-slate-950 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{title}</div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {s.categoryName}
                              {s.accountName ? ` · ${s.accountName}` : ''}
                            </div>
                          </div>
                        </button>
                      );
                    })}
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
