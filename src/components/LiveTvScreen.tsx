import React, { useMemo, useRef, useState, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Search,
  Star,
  Tv,
  PanelRightOpen,
  PanelRightClose,
  Settings,
} from 'lucide-react';
import type { AppSettings, LiveChannel, PlayerSession } from '../types/iptv';
import { MediaThumbnail } from './MediaThumbnail';
import { VideoPlayer } from './VideoPlayer';

interface LiveTvScreenProps {
  channels: LiveChannel[];
  favoriteIds: Set<string>;
  onToggleFavorite: (itemId: string) => void;
  settings: AppSettings;
  hasActiveAccount: boolean;
  onGoToSettings: () => void;
  initialChannel?: LiveChannel | null;
}

export const LiveTvScreen: React.FC<LiveTvScreenProps> = ({
  channels,
  favoriteIds,
  onToggleFavorite,
  settings,
  hasActiveAccount,
  onGoToSettings,
  initialChannel,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [catSearch, setCatSearch] = useState('');
  const [activeChannel, setActiveChannel] = useState<LiveChannel | null>(
    initialChannel ?? null
  );
  const [drawerOpen, setDrawerOpen] = useState(true);

  const listParentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchTerm.trim().toLowerCase()), 150);
    return () => window.clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    if (initialChannel) {
      setActiveChannel(initialChannel);
    } else if (!activeChannel && channels.length > 0) {
      setActiveChannel(channels[0]);
    }
  }, [initialChannel, channels, activeChannel]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ch of channels) {
      counts.set(ch.categoryName, (counts.get(ch.categoryName) ?? 0) + 1);
    }
    const list = Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
    if (!catSearch.trim()) return list;
    const q = catSearch.trim().toLowerCase();
    return list.filter((c) => c.name.toLowerCase().includes(q));
  }, [channels, catSearch]);

  const filteredChannels = useMemo(() => {
    return channels.filter((ch) => {
      if (onlyFavorites && !favoriteIds.has(ch.id)) return false;
      if (selectedCategory !== 'ALL' && ch.categoryName !== selectedCategory) return false;
      if (debouncedSearch && !ch.name.toLowerCase().includes(debouncedSearch)) return false;
      return true;
    });
  }, [channels, onlyFavorites, favoriteIds, selectedCategory, debouncedSearch]);

  const rowVirtualizer = useVirtualizer({
    count: filteredChannels.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 62,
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

  const playerSession: PlayerSession | null = activeChannel
    ? {
        title: activeChannel.name,
        subtitle: activeChannel.categoryName,
        streamUrl: activeChannel.streamUrl,
        fallbackTsUrl: activeChannel.fallbackTsUrl,
        mediaType: 'live',
        itemId: activeChannel.id,
        poster: activeChannel.logo,
      }
    : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 sm:gap-3 p-2 sm:p-3 max-w-[1600px] w-full mx-auto overflow-hidden">
      {/* Mobile Drawer Toggle Bar */}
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
          <span>{drawerOpen ? 'إخفاء قائمة القنوات' : 'إظهار القنوات والأقسام'}</span>
        </button>

        <span className="text-xs text-slate-400 truncate">
          {activeChannel?.name ?? 'اختر قناة'}
        </span>
      </div>

      {/* Collapsible Categories + Virtualized Channel List */}
      <aside
        className={`${
          drawerOpen ? 'flex' : 'hidden lg:flex'
        } flex-col sm:flex-row lg:w-[460px] xl:w-[520px] shrink-0 gap-2 min-h-0 h-[44dvh] sm:h-[48dvh] lg:h-full`}
      >
        {/* Categories Sidebar */}
        <div className="w-full sm:w-44 lg:w-48 glass-panel rounded-2xl border border-slate-800/80 flex flex-col min-h-0 shrink-0 max-h-36 sm:max-h-full">
          <div className="p-2 border-b border-slate-800/80 flex items-center gap-1.5">
            <input
              type="search"
              value={catSearch}
              onChange={(e) => setCatSearch(e.target.value)}
              placeholder="تصفية الأقسام..."
              className="w-full bg-slate-900/80 border border-slate-700/70 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
            />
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

            {categories.map((cat) => (
              <button
                key={cat.name}
                type="button"
                onClick={() => {
                  setOnlyFavorites(false);
                  setSelectedCategory(cat.name);
                }}
                className={`w-full min-h-[40px] px-2.5 rounded-xl text-xs flex items-center justify-between gap-2 text-right cursor-pointer transition-colors ${
                  !onlyFavorites && selectedCategory === cat.name
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40 font-semibold'
                    : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                <span className="truncate">{cat.name}</span>
                <span className="font-mono-tabular text-[11px] opacity-70 shrink-0">
                  {cat.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Virtualized Channel List */}
        <div className="flex-1 glass-panel rounded-2xl border border-slate-800/80 flex flex-col min-h-0 min-w-0">
          <div className="p-2 border-b border-slate-800/80 flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ابحث في القنوات..."
              className="flex-1 bg-transparent text-white placeholder-slate-500 focus:outline-none min-h-[38px]"
            />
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
                        className={`h-full px-2.5 rounded-xl flex items-center justify-between gap-2 border transition-colors ${
                          isSelected
                            ? 'bg-sky-500/20 border-sky-400/50'
                            : 'bg-slate-900/50 hover:bg-slate-800/70 border-slate-800/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveChannel(ch);
                            if (window.innerWidth < 1024) {
                              setDrawerOpen(false);
                            }
                          }}
                          className="flex-1 min-w-0 h-full flex items-center gap-2.5 text-right cursor-pointer"
                        >
                          <MediaThumbnail
                            src={ch.logo}
                            alt={ch.name}
                            kind="live"
                            className="w-10 h-10 rounded-lg object-contain bg-slate-950/90 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-semibold text-white truncate">
                              {ch.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {ch.categoryName}
                            </div>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleFavorite(ch.id)}
                          className="min-h-[44px] min-w-[44px] rounded-lg hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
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

      {/* Embedded Live Player */}
      <section className="flex-1 min-h-0 min-w-0">
        {playerSession ? (
          <VideoPlayer
            session={playerSession}
            settings={settings}
            embedded
            onOpenSettings={onGoToSettings}
          />
        ) : (
          <div className="w-full h-full rounded-2xl glass-panel border border-slate-800 flex items-center justify-center text-slate-400 text-sm">
            اختر قناة لبدء البث المباشر
          </div>
        )}
      </section>
    </div>
  );
};
