export type AccountType = 'xtream' | 'm3u';

export type AccountHealthStatus = 'active' | 'expiring_soon' | 'expired' | 'unlimited';

export interface AccountRecord {
  id: string;
  name: string;
  type: AccountType;
  host?: string;
  username?: string;
  password?: string;
  m3uUrl?: string;
  createdAt?: number; // Unix timestamp in seconds
  expDate?: number | null; // Unix timestamp in seconds, null/0 means unlimited
  maxConnections?: string;
  activeConnections?: string;
  statusText?: string;
  isActive: boolean;
  lastSyncedAt?: number;
  channelCount?: number;
  movieCount?: number;
  seriesCount?: number;
}

export interface LiveChannel {
  id: string;
  accountId: string;
  streamId: string;
  name: string;
  categoryId: string;
  categoryName: string;
  logo: string;
  streamUrl: string;
  fallbackTsUrl?: string;
  tvgId?: string;
}

export interface VodMovie {
  id: string;
  accountId: string;
  streamId: string;
  name: string;
  categoryId: string;
  categoryName: string;
  poster: string;
  streamUrl: string;
  containerExtension?: string;
  rating?: string;
  year?: string;
  plot?: string;
  duration?: string;
  genre?: string;
  director?: string;
  cast?: string;
}

export interface SeriesEpisode {
  id: string;
  episodeNum: number;
  seasonNum: number;
  title: string;
  streamUrl: string;
  containerExtension?: string;
  duration?: string;
  plot?: string;
  poster?: string;
}

export interface SeriesItem {
  id: string;
  accountId: string;
  seriesId: string;
  name: string;
  categoryId: string;
  categoryName: string;
  poster: string;
  rating?: string;
  year?: string;
  plot?: string;
  genre?: string;
  cast?: string;
  seasons?: Record<string, SeriesEpisode[]>;
}

export type MediaType = 'live' | 'movie' | 'series';

export interface FavoriteItem {
  id: string;
  accountId: string;
  mediaType: MediaType;
  itemId: string;
  addedAt: number;
}

export interface WatchHistoryItem {
  id: string;
  accountId: string;
  mediaType: MediaType;
  itemId: string;
  title: string;
  poster?: string;
  streamUrl: string;
  positionSeconds: number;
  durationSeconds: number;
  seasonNum?: number;
  episodeNum?: number;
  episodeId?: string;
  updatedAt: number;
}

export type ProxyMode = 'direct_with_vercel_proxy' | 'cloudflare_worker';

export interface AppSettings {
  id: 'singleton';
  proxyMode: ProxyMode;
  cloudflareWorkerUrl: string;
  autoPlayNextEpisode: boolean;
  preferredAspectRatio: 'contain' | 'cover' | 'fill';
}

export type AppRoute = 'home' | 'live' | 'movies' | 'series' | 'settings';

export interface PlayerSession {
  title: string;
  subtitle?: string;
  streamUrl: string;
  fallbackTsUrl?: string;
  mediaType: MediaType;
  itemId: string;
  poster?: string;
  resumeSeconds?: number;
  seasonNum?: number;
  episodeNum?: number;
  episodeId?: string;
  nextEpisode?: SeriesEpisode;
  onPlayNextEpisode?: () => void;
}

export interface RadioStation {
  id: string;
  name: string;
  subtitle: string;
  primaryUrl: string;
  fallbackUrl: string;
  isDefault?: boolean;
  createdAt: number;
}

export type RadioPlaybackStatus =
  | 'idle'
  | 'connecting'
  | 'playing'
  | 'reconnecting'
  | 'error';

