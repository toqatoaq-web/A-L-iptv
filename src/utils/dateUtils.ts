import type { AccountHealthStatus } from '../types/iptv';

const ARABIC_DAYS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export interface ArabicClockSnapshot {
  dayName: string;
  fullDate: string;
  time12: string;
  period: 'ص' | 'م';
}

export function getArabicClockSnapshot(date: Date = new Date()): ArabicClockSnapshot {
  const dayName = ARABIC_DAYS[date.getDay()];
  const day = date.getDate();
  const month = ARABIC_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  const fullDate = `${day} ${month} ${year}`;

  const rawHours = date.getHours();
  const period: 'ص' | 'م' = rawHours >= 12 ? 'م' : 'ص';
  const hours12 = rawHours % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const hoursStr = String(hours12).padStart(2, '0');

  return {
    dayName,
    fullDate,
    time12: `${hoursStr}:${minutes}:${seconds}`,
    period,
  };
}

export interface AccountExpiryInfo {
  status: AccountHealthStatus;
  statusLabel: string;
  shortBadge: string;
  remainingDetail: string;
  startDateFormatted: string;
  expiryDateFormatted: string;
  daysRemaining: number | null;
}

export function formatUnixDateAr(unixSeconds?: number | null): string {
  if (!unixSeconds || Number.isNaN(unixSeconds) || unixSeconds <= 0) {
    return 'غير محدد';
  }
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return 'غير محدد';
  const day = date.getDate();
  const month = ARABIC_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

export function getAccountExpiryInfo(
  expDate?: number | null,
  createdAt?: number,
  nowMs: number = Date.now()
): AccountExpiryInfo {
  const startDateFormatted = formatUnixDateAr(createdAt);

  if (!expDate || expDate <= 0) {
    return {
      status: 'unlimited',
      statusLabel: 'نشط · مفتوح',
      shortBadge: 'مفتوح المدة',
      remainingDetail: 'اشتراك غير محدد بمدة انتهاء',
      startDateFormatted,
      expiryDateFormatted: 'غير محدد (مفتوح)',
      daysRemaining: null,
    };
  }

  const expiryDateFormatted = formatUnixDateAr(expDate);
  const diffMs = expDate * 1000 - nowMs;

  if (diffMs <= 0) {
    const expiredDays = Math.floor(Math.abs(diffMs) / (1000 * 60 * 60 * 24));
    return {
      status: 'expired',
      statusLabel: 'منتهي الصلاحية / Expired',
      shortBadge: 'منتهي الصلاحية',
      remainingDetail:
        expiredDays > 0
          ? `انتهى منذ ${expiredDays} يوم`
          : 'انتهى اليوم',
      startDateFormatted,
      expiryDateFormatted,
      daysRemaining: 0,
    };
  }

  const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;

  const isExpiringSoon = days <= 7;
  const remainingDetail =
    days > 0
      ? `متبقي ${days} يوم و ${hours} ساعة`
      : `متبقي ${hours} ساعة فقط`;

  return {
    status: isExpiringSoon ? 'expiring_soon' : 'active',
    statusLabel: isExpiringSoon ? 'قارب على الانتهاء' : 'نشط',
    shortBadge: days > 0 ? `باقي ${days} يوم` : `باقي ${hours} ساعة`,
    remainingDetail,
    startDateFormatted,
    expiryDateFormatted,
    daysRemaining: days,
  };
}

export function formatDurationSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
  const s = Math.floor(totalSeconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
