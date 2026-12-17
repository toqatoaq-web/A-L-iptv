import React from 'react';
import { Radio, Film, Clapperboard, Settings, Star, Play, Plus } from 'lucide-react';
import type { AccountRecord, AppRoute } from '../types/iptv';
import { LiveRadioStrip } from './LiveRadioStrip';

interface HomeDashboardProps {
  activeAccount: AccountRecord | null;
  accountsCount: number;
  liveCount: number;
  liveFavoritesCount: number;
  movieCount: number;
  continueWatchingCount: number;
  seriesCount: number;
  recentSeriesCount: number;
  cacheUsageMb: number;
  onNavigate: (route: AppRoute) => void;
  onManageRadio: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  activeAccount,
  accountsCount,
  liveCount,
  liveFavoritesCount,
  movieCount,
  continueWatchingCount,
  seriesCount,
  recentSeriesCount,
  cacheUsageMb,
  onNavigate,
  onManageRadio,
}) => {
  return (
    <main className="flex-1 min-h-0 flex flex-col justify-between gap-2 sm:gap-3 max-w-7xl w-full mx-auto px-3 sm:px-6 py-2 sm:py-3.5 overflow-hidden">
      {/* Compact Account Prompt when empty */}
      {!activeAccount ? (
        <div className="shrink-0 rounded-2xl glass-panel border border-sky-400/30 px-3 sm:px-4 py-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-white truncate">
              مرحباً بك في نوفا ستريم — أضف اشتراك Xtream Codes أو رابط M3U للبدء
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="min-h-[40px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة حساب</span>
          </button>
        </div>
      ) : null}

      {/* Exactly 4 Equal-Height Interactive Glassmorphic Boxes */}
      <section
        aria-label="الأقسام الرئيسية"
        className="flex-1 min-h-0 grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4 items-stretch"
      >
        {/* Box 1: البث المباشر (Live TV) */}
        <button
          type="button"
          onClick={() => onNavigate('live')}
          className="glass-card-interactive group rounded-2xl sm:rounded-3xl p-3 sm:p-5 flex flex-col justify-between text-right cursor-pointer min-h-[44px] focus:outline-none"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center relative">
              <Radio className="w-5 h-5 sm:w-6 sm:h-6 text-sky-400" />
              <span
                className="absolute -top-1 -left-1 w-3 h-3 rounded-full bg-rose-500 border-2 border-[#060A12] animate-live-beacon"
                aria-hidden="true"
              />
            </div>
            <span className="text-xs text-amber-300/90 flex items-center gap-1 font-medium">
              <Star className="w-3.5 h-3.5 fill-amber-300/80 text-amber-300" />
              <span className="font-mono-tabular">{liveFavoritesCount}</span>
              <span className="hidden sm:inline">مفضلة</span>
            </span>
          </div>

          <div className="my-auto py-1">
            <h2 className="font-display text-base sm:text-xl lg:text-2xl font-bold text-white group-hover:text-sky-300 transition-colors">
              البث المباشر
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 line-clamp-2 hidden sm:block">
              القنوات التلفزيونية والرياضية عالية الدقة
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
            <span>إجمالي القنوات</span>
            <span className="font-mono-tabular text-sm sm:text-base font-bold text-sky-300">
              {liveCount.toLocaleString('en-US')}
            </span>
          </div>
        </button>

        {/* Box 2: الأفلام (Movies) */}
        <button
          type="button"
          onClick={() => onNavigate('movies')}
          className="glass-card-interactive group rounded-2xl sm:rounded-3xl p-3 sm:p-5 flex flex-col justify-between text-right cursor-pointer min-h-[44px] focus:outline-none"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center">
              <Film className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-300" />
            </div>
            {continueWatchingCount > 0 && (
              <span className="text-xs text-sky-300 flex items-center gap-1 font-medium">
                <Play className="w-3.5 h-3.5 fill-sky-300" />
                <span className="font-mono-tabular">{continueWatchingCount}</span>
                <span className="hidden sm:inline">متابعة</span>
              </span>
            )}
          </div>

          <div className="my-auto py-1">
            <h2 className="font-display text-base sm:text-xl lg:text-2xl font-bold text-white group-hover:text-sky-300 transition-colors">
              الأفلام
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 line-clamp-2 hidden sm:block">
              مكتبة VOD المتكاملة مع استئناف المشاهدة
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
            <span>إجمالي الأفلام</span>
            <span className="font-mono-tabular text-sm sm:text-base font-bold text-indigo-300">
              {movieCount.toLocaleString('en-US')}
            </span>
          </div>
        </button>

        {/* Box 3: المسلسلات (Series) */}
        <button
          type="button"
          onClick={() => onNavigate('series')}
          className="glass-card-interactive group rounded-2xl sm:rounded-3xl p-3 sm:p-5 flex flex-col justify-between text-right cursor-pointer min-h-[44px] focus:outline-none"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
              <Clapperboard className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-300" />
            </div>
            {recentSeriesCount > 0 && (
              <span className="text-xs text-emerald-300 font-medium">
                <span className="font-mono-tabular">{recentSeriesCount}</span> حلقات
              </span>
            )}
          </div>

          <div className="my-auto py-1">
            <h2 className="font-display text-base sm:text-xl lg:text-2xl font-bold text-white group-hover:text-sky-300 transition-colors">
              المسلسلات
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 line-clamp-2 hidden sm:block">
              المواسم والحلقات مع التشغيل التلقائي
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
            <span>إجمالي المسلسلات</span>
            <span className="font-mono-tabular text-sm sm:text-base font-bold text-emerald-300">
              {seriesCount.toLocaleString('en-US')}
            </span>
          </div>
        </button>

        {/* Box 4: الإعدادات (Settings) */}
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="glass-card-interactive group rounded-2xl sm:rounded-3xl p-3 sm:p-5 flex flex-col justify-between text-right cursor-pointer min-h-[44px] focus:outline-none"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-slate-700/35 border border-slate-600/40 flex items-center justify-center">
              <Settings className="w-5 h-5 sm:w-6 sm:h-6 text-slate-200 group-hover:text-sky-300 transition-colors" />
            </div>
            <span className="text-xs text-slate-400 font-mono-tabular">
              {cacheUsageMb.toFixed(1)} MB
            </span>
          </div>

          <div className="my-auto py-1">
            <h2 className="font-display text-base sm:text-xl lg:text-2xl font-bold text-white group-hover:text-sky-300 transition-colors">
              الإعدادات
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 line-clamp-2 hidden sm:block">
              الحسابات، الإذاعات، الكاش والبروكسي
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-300">
            <span>الحسابات المسجلة</span>
            <span className="font-mono-tabular text-sm sm:text-base font-bold text-slate-100">
              {accountsCount}
            </span>
          </div>
        </button>
      </section>

      {/* Compact Live Radio Strip Dock */}
      <LiveRadioStrip onManageStations={onManageRadio} />

      {/* Subtle Developer Footer */}
      <footer className="shrink-0 text-center">
        <p className="text-[11px] sm:text-xs text-slate-500 font-medium tracking-wide" dir="ltr">
          Developed by Amir Lamay
        </p>
      </footer>
    </main>
  );
};
