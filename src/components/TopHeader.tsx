import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Maximize2,
  Minimize2,
  ChevronDown,
  ArrowRight,
  Download,
  UserCheck,
  Tv2,
  Settings,
  Grid2x2,
} from 'lucide-react';
import type { AccountRecord, AppRoute } from '../types/iptv';
import { useArabicClock } from '../hooks/useArabicClock';
import { getAccountExpiryInfo } from '../utils/dateUtils';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface TopHeaderProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  accounts: AccountRecord[];
  activeAccount: AccountRecord | null;
  onSwitchAccount: (accountId: string) => void;
  onOpenSearch: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  route,
  onNavigate,
  accounts,
  activeAccount,
  onSwitchAccount,
  onOpenSearch,
}) => {
  const clock = useArabicClock();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    if (dropdownOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [dropdownOpen]);

  const handleToggleFullscreenAndLandscape = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orientation?.lock) {
          await orientation.lock('landscape').catch(() => undefined);
        }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Orientation lock or fullscreen may be blocked on desktop Safari; ignore gracefully
    }
  };

  const activeExpiry = activeAccount
    ? getAccountExpiryInfo(activeAccount.expDate, activeAccount.createdAt)
    : null;

  const statusTextColor =
    activeExpiry?.status === 'expired'
      ? 'text-rose-400'
      : activeExpiry?.status === 'expiring_soon'
      ? 'text-amber-300'
      : 'text-emerald-300';

  const routeTitle: Record<AppRoute, string> = {
    home: 'نوفا ستريم',
    live: 'البث المباشر',
    movies: 'الأفلام',
    series: 'المسلسلات',
    multiview: 'تعدد الشاشات',
    settings: 'الإعدادات',
  };

  return (
    <>
      <header className="glass-panel shrink-0 z-30 border-b border-slate-800/80 px-3 sm:px-5 py-2">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
          {/* Right Zone (RTL start): Brand / Back + Live Arabic Day, Date & 12h Clock */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            {route !== 'home' ? (
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-xl bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/70 text-slate-100 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="العودة إلى الرئيسية"
              >
                <ArrowRight className="w-4 h-4 text-sky-400" />
                <span className="text-xs sm:text-sm font-semibold hidden sm:inline">الرئيسية</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 shrink-0">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
                  <Tv2 className="w-5 h-5 text-sky-400" />
                </div>
                <span className="font-display font-bold text-base sm:text-lg text-white whitespace-nowrap">
                  {routeTitle[route]}
                </span>
              </div>
            )}

            {route !== 'home' && (
              <h1 className="font-display font-bold text-sm sm:text-base text-white whitespace-nowrap truncate">
                {routeTitle[route]}
              </h1>
            )}

            {/* Live Arabic Day, Date & 12-hour Clock */}
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-300 border-r border-slate-700/70 pr-4 whitespace-nowrap shrink-0">
              <span className="font-semibold text-sky-300">{clock.dayName}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>{clock.fullDate}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono-tabular text-sm font-semibold text-white" dir="ltr">
                {clock.time12}
              </span>
              <span className="text-sky-400 font-semibold">{clock.period}</span>
            </div>
          </div>

          {/* Center / Compact Mobile Clock */}
          <div className="flex md:hidden items-center gap-1.5 text-[11px] text-slate-300 whitespace-nowrap shrink-0">
            <span className="font-semibold text-sky-300 hidden xs:inline">{clock.dayName}</span>
            <span className="font-mono-tabular font-semibold text-white" dir="ltr">
              {clock.time12}
            </span>
            <span className="text-sky-400 font-semibold">{clock.period}</span>
          </div>

          {/* Left Zone (RTL end): Active Account Switcher + Search + PWA Install + Fullscreen/Rotate */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Account Switcher Dropdown */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setDropdownOpen((v) => !v)}
                className="min-h-[44px] px-2.5 sm:px-3.5 rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-700/70 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-expanded={dropdownOpen}
              >
                <UserCheck className="w-4 h-4 text-sky-400 shrink-0" />
                {activeAccount ? (
                  <span className="flex items-center gap-1.5 text-xs sm:text-sm max-w-[140px] sm:max-w-[240px] truncate">
                    <span className="font-semibold text-slate-100 truncate">
                      {activeAccount.name}
                    </span>
                    <span className="text-slate-500 hidden sm:inline" aria-hidden="true">·</span>
                    <span className={`font-semibold hidden sm:inline ${statusTextColor}`}>
                      {activeExpiry?.shortBadge}
                    </span>
                  </span>
                ) : (
                  <span className="text-xs sm:text-sm text-amber-300 font-medium">
                    إضافة حساب
                  </span>
                )}
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              {dropdownOpen && (
                <div className="absolute left-0 mt-2 w-72 rounded-2xl glass-panel border border-slate-700/80 shadow-2xl p-2 z-50">
                  <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-300">الحسابات المسجلة</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        onNavigate('settings');
                      }}
                      className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>إدارة</span>
                    </button>
                  </div>

                  {accounts.length === 0 ? (
                    <div className="p-3 text-center">
                      <p className="text-xs text-slate-400 mb-2">لا توجد حسابات مسجلة بعد</p>
                      <button
                        type="button"
                        onClick={() => {
                          setDropdownOpen(false);
                          onNavigate('settings');
                        }}
                        className="w-full min-h-[40px] rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                      >
                        إضافة اشتراك Xtream أو M3U
                      </button>
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-y-auto py-1 space-y-1">
                      {accounts.map((acc) => {
                        const exp = getAccountExpiryInfo(acc.expDate, acc.createdAt);
                        const color =
                          exp.status === 'expired'
                            ? 'text-rose-400'
                            : exp.status === 'expiring_soon'
                            ? 'text-amber-300'
                            : 'text-emerald-300';
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              setDropdownOpen(false);
                              onSwitchAccount(acc.id);
                            }}
                            className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-right flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              acc.isActive
                                ? 'bg-sky-500/15 border border-sky-400/40'
                                : 'hover:bg-slate-800/70 border border-transparent'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">
                                {acc.name}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {acc.type === 'xtream' ? 'Xtream Codes' : 'قائمة M3U'} ·{' '}
                                <span className={color}>{exp.shortBadge}</span>
                              </div>
                            </div>
                            {acc.isActive && (
                              <span className="text-[11px] font-semibold text-sky-300 shrink-0">
                                نشط
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Multi-View Quick Trigger */}
            <button
              type="button"
              onClick={() => onNavigate('multiview')}
              className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                route === 'multiview'
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'bg-slate-900/90 hover:bg-slate-800/90 border-slate-700/70 text-slate-200 hover:text-sky-300'
              }`}
              aria-label="تعدد الشاشات"
              title="البث متعدد الشاشات (Multi-View)"
            >
              <Grid2x2 className="w-4 h-4" />
            </button>

            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={onOpenSearch}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-700/70 flex items-center justify-center text-slate-200 hover:text-sky-300 transition-colors cursor-pointer"
              aria-label="بحث شامل"
              title="بحث شامل"
            >
              <Search className="w-4 h-4" />
            </button>

            {/* PWA Install Button */}
            {!isInstalled && (isInstallable || isIOS) && (
              <button
                type="button"
                onClick={() => (isInstallable ? install() : setShowIOSModal(true))}
                className="min-h-[44px] px-2.5 sm:px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="تثبيت التطبيق"
              >
                <Download className="w-4 h-4" />
                <span className="hidden lg:inline">تثبيت التطبيق</span>
              </button>
            )}

            {/* Fullscreen & Landscape Lock Button */}
            <button
              type="button"
              onClick={handleToggleFullscreenAndLandscape}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900/90 hover:bg-slate-800/90 border border-slate-700/70 flex items-center justify-center text-slate-200 hover:text-sky-300 transition-colors cursor-pointer"
              aria-label="ملء الشاشة والوضع الأفقي"
              title="ملء الشاشة / الوضع الأفقي"
            >
              {isFullscreen ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl glass-panel border border-slate-700 p-5 text-right">
            <h3 className="font-display text-lg font-bold text-white mb-2">
              تثبيت نوفا ستريم على iOS
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed mb-4">
              1. اضغط على زر <strong>المشاركة (Share)</strong> في شريط Safari.
              <br />
              2. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> لتشغيل التطبيق بوضع أفقي كامل.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full min-h-[44px] rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm cursor-pointer"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
};
