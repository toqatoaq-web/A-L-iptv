import { iptvDb } from '../db/indexedDb';
import type {
  AccountRecord,
  AppSettings,
  LiveChannel,
  SeriesEpisode,
  SeriesItem,
  VodMovie,
} from '../types/iptv';
import { cleanMediaTitle } from '../utils/channelCleaner';
import type { M3uWorkerResponse } from '../workers/m3uWorker';

export function normalizeHostUrl(raw: string): string {
  let clean = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  return clean;
}

export function buildCloudflareWorkerUrl(workerBase: string, targetUrl: string): string {
  const base = workerBase.trim();
  if (!base) return targetUrl;
  const separator = base.includes('?') ? '&' : '?';
  return `${base.replace(/\/+$/, '')}${separator}url=${encodeURIComponent(targetUrl)}`;
}

export interface MetadataHeaderOptions {
  userAgent?: string;
  referer?: string;
}

/**
 * Fetches text/JSON/XML metadata ONLY (player_api.php, .m3u playlists, xmltv.php).
 * Video/audio streams (.m3u8, .ts, .mp4, .mkv, .mp3) MUST NEVER call this function.
 */
export async function fetchMetadataText(
  targetUrl: string,
  settings: AppSettings,
  headers?: MetadataHeaderOptions
): Promise<string> {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isHttpTarget = /^http:\/\//i.test(targetUrl);

  if (settings.proxyMode === 'cloudflare_worker' && settings.cloudflareWorkerUrl.trim()) {
    const workerReqUrl = buildCloudflareWorkerUrl(settings.cloudflareWorkerUrl, targetUrl);
    const res = await fetch(workerReqUrl);
    if (!res.ok) {
      throw new Error(`فشل جلب البيانات عبر Cloudflare Worker (${res.status})`);
    }
    return res.text();
  }

  // Try direct browser fetch first if it won't violate HTTPS Mixed-Content policy and no custom proxy headers required
  if (!(isHttpsPage && isHttpTarget) && !headers?.userAgent && !headers?.referer) {
    try {
      const directRes = await fetch(targetUrl, {
        method: 'GET',
        mode: 'cors',
      });
      if (directRes.ok) {
        return await directRes.text();
      }
    } catch {
      // Fall through to lightweight metadata-only Vercel proxy
    }
  }

  const params = new URLSearchParams({ url: targetUrl });
  if (headers?.userAgent?.trim()) params.set('ua', headers.userAgent.trim());
  if (headers?.referer?.trim()) params.set('referer', headers.referer.trim());

  const proxyUrl = `/api/proxy?${params.toString()}`;
  const proxyRes = await fetch(proxyUrl);
  if (!proxyRes.ok) {
    let reason = `HTTP ${proxyRes.status}`;
    try {
      const errJson = await proxyRes.json();
      if (errJson?.error) reason = errJson.error;
    } catch {
      // ignore non-json error
    }
    throw new Error(`تعذر جلب البيانات من الخادم: ${reason}`);
  }
  return proxyRes.text();
}

async function fetchMetadataJson<T>(
  url: string,
  settings: AppSettings,
  headers?: MetadataHeaderOptions
): Promise<T> {
  const text = await fetchMetadataText(url, settings, headers);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('استجابة الخادم ليست بصيغة JSON صالحة');
  }
}

interface XtreamAuthResponse {
  user_info?: {
    username?: string;
    status?: string;
    auth?: number | string;
    exp_date?: string | number | null;
    created_at?: string | number | null;
    max_connections?: string | number;
    active_cons?: string | number;
  };
}

interface XtreamCategory {
  category_id: string;
  category_name: string;
}

interface XtreamLiveRaw {
  stream_id: number | string;
  name: string;
  stream_icon?: string;
  epg_channel_id?: string;
  category_id?: string;
  tv_archive?: number | string;
  tv_archive_duration?: number | string;
}

interface XtreamVodRaw {
  stream_id: number | string;
  name: string;
  stream_icon?: string;
  rating?: string | number;
  category_id?: string;
  container_extension?: string;
}

interface XtreamSeriesRaw {
  series_id: number | string;
  name: string;
  cover?: string;
  plot?: string;
  cast?: string;
  genre?: string;
  releaseDate?: string;
  rating?: string | number;
  category_id?: string;
}

export async function authenticateXtream(
  hostInput: string,
  username: string,
  password: string,
  settings: AppSettings,
  headers?: MetadataHeaderOptions
) {
  const host = normalizeHostUrl(hostInput);
  const url = `${host}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const data = await fetchMetadataJson<XtreamAuthResponse>(url, settings, headers);

  if (!data.user_info || String(data.user_info.auth) === '0') {
    throw new Error('بيانات تسجيل الدخول غير صحيحة أو الحساب مرفوض من الخادم');
  }

  const createdAt = data.user_info.created_at ? Number(data.user_info.created_at) : undefined;
  const rawExp = data.user_info.exp_date;
  const expDate =
    rawExp !== null && rawExp !== undefined && String(rawExp).trim() !== '' && Number(rawExp) > 0
      ? Number(rawExp)
      : null;

  return {
    host,
    createdAt: Number.isFinite(createdAt) ? createdAt : undefined,
    expDate,
    statusText: data.user_info.status || 'Active',
    maxConnections: data.user_info.max_connections ? String(data.user_info.max_connections) : undefined,
    activeConnections: data.user_info.active_cons ? String(data.user_info.active_cons) : undefined,
  };
}

export async function syncXtreamAccount(
  account: AccountRecord,
  settings: AppSettings,
  onProgress?: (label: string) => void
): Promise<AccountRecord> {
  if (!account.host || !account.username || !account.password) {
    throw new Error('بيانات خادم Xtream غير مكتملة');
  }

  const headers: MetadataHeaderOptions = {
    userAgent: account.customUserAgent,
    referer: account.customReferer,
  };

  const host = normalizeHostUrl(account.host);
  const user = encodeURIComponent(account.username);
  const pass = encodeURIComponent(account.password);
  const baseApi = `${host}/player_api.php?username=${user}&password=${pass}`;

  onProgress?.('جاري التحقق من بيانات الاشتراك وتاريخ الانتهاء...');
  const authInfo = await authenticateXtream(
    host,
    account.username,
    account.password,
    settings,
    headers
  );

  onProgress?.('جاري تحميل الأقسام والقنوات والأفلام والمسلسلات...');
  const [
    liveCats,
    liveStreams,
    vodCats,
    vodStreams,
    seriesCats,
    seriesRaw,
  ] = await Promise.all([
    fetchMetadataJson<XtreamCategory[]>(`${baseApi}&action=get_live_categories`, settings, headers).catch(() => []),
    fetchMetadataJson<XtreamLiveRaw[]>(`${baseApi}&action=get_live_streams`, settings, headers).catch(() => []),
    fetchMetadataJson<XtreamCategory[]>(`${baseApi}&action=get_vod_categories`, settings, headers).catch(() => []),
    fetchMetadataJson<XtreamVodRaw[]>(`${baseApi}&action=get_vod_streams`, settings, headers).catch(() => []),
    fetchMetadataJson<XtreamCategory[]>(`${baseApi}&action=get_series_categories`, settings, headers).catch(() => []),
    fetchMetadataJson<XtreamSeriesRaw[]>(`${baseApi}&action=get_series`, settings, headers).catch(() => []),
  ]);

  onProgress?.('جاري تنظيم البيانات وتخزينها محلياً في IndexedDB...');

  const liveCatMap = new Map(
    (Array.isArray(liveCats) ? liveCats : []).map((c) => [String(c.category_id), c.category_name])
  );
  const vodCatMap = new Map(
    (Array.isArray(vodCats) ? vodCats : []).map((c) => [String(c.category_id), c.category_name])
  );
  const seriesCatMap = new Map(
    (Array.isArray(seriesCats) ? seriesCats : []).map((c) => [String(c.category_id), c.category_name])
  );

  const live: LiveChannel[] = (Array.isArray(liveStreams) ? liveStreams : []).map((item) => {
    const sid = String(item.stream_id);
    const catId = String(item.category_id || '0');
    const rawName = item.name || `Channel ${sid}`;
    const archiveDays = Number(item.tv_archive_duration || 0);
    const hasCatchup = String(item.tv_archive) === '1' || archiveDays > 0;
    return {
      id: `${account.id}:live:${sid}`,
      accountId: account.id,
      accountName: account.name,
      streamId: sid,
      name: rawName,
      cleanName: cleanMediaTitle(rawName),
      categoryId: catId,
      categoryName: liveCatMap.get(catId) || 'قنوات عامة',
      logo: item.stream_icon || '',
      streamUrl: `${host}/live/${user}/${pass}/${sid}.m3u8`,
      fallbackTsUrl: `${host}/live/${user}/${pass}/${sid}.ts`,
      tvgId: item.epg_channel_id || '',
      hasCatchup,
      catchupDays: archiveDays > 0 ? archiveDays : hasCatchup ? 3 : 0,
      customUserAgent: account.customUserAgent,
      customReferer: account.customReferer,
    };
  });

  const movies: VodMovie[] = (Array.isArray(vodStreams) ? vodStreams : []).map((item) => {
    const sid = String(item.stream_id);
    const catId = String(item.category_id || '0');
    const ext = item.container_extension || 'mp4';
    const rawName = item.name || `Movie ${sid}`;
    const yearMatch = rawName.match(/\b(19\d{2}|20\d{2})\b/);
    return {
      id: `${account.id}:movie:${sid}`,
      accountId: account.id,
      accountName: account.name,
      streamId: sid,
      name: rawName,
      cleanName: cleanMediaTitle(rawName),
      categoryId: catId,
      categoryName: vodCatMap.get(catId) || 'أفلام عامة',
      poster: item.stream_icon || '',
      streamUrl: `${host}/movie/${user}/${pass}/${sid}.${ext}`,
      containerExtension: ext,
      rating: item.rating ? String(item.rating) : undefined,
      year: yearMatch?.[1],
    };
  });

  const series: SeriesItem[] = (Array.isArray(seriesRaw) ? seriesRaw : []).map((item) => {
    const sid = String(item.series_id);
    const catId = String(item.category_id || '0');
    const rawName = item.name || `Series ${sid}`;
    const yearMatch = (item.releaseDate || rawName).match(/\b(19\d{2}|20\d{2})\b/);
    return {
      id: `${account.id}:series:${sid}`,
      accountId: account.id,
      accountName: account.name,
      seriesId: sid,
      name: rawName,
      cleanName: cleanMediaTitle(rawName),
      categoryId: catId,
      categoryName: seriesCatMap.get(catId) || 'مسلسلات عامة',
      poster: item.cover || '',
      plot: item.plot || '',
      cast: item.cast || '',
      genre: item.genre || '',
      rating: item.rating ? String(item.rating) : undefined,
      year: yearMatch?.[1],
    };
  });

  await iptvDb.replaceAccountMedia(account.id, live, movies, series);

  const updatedAccount: AccountRecord = {
    ...account,
    host,
    createdAt: authInfo.createdAt ?? account.createdAt,
    expDate: authInfo.expDate,
    statusText: authInfo.statusText,
    maxConnections: authInfo.maxConnections,
    activeConnections: authInfo.activeConnections,
    lastSyncedAt: Date.now(),
    channelCount: live.length,
    movieCount: movies.length,
    seriesCount: series.length,
  };

  await iptvDb.saveAccount(updatedAccount);
  return updatedAccount;
}

export async function fetchXtreamVodDetails(
  account: AccountRecord,
  movie: VodMovie,
  settings: AppSettings
): Promise<VodMovie> {
  if (account.type !== 'xtream' || !account.host || !account.username || !account.password) {
    return movie;
  }
  const host = normalizeHostUrl(account.host);
  const url = `${host}/player_api.php?username=${encodeURIComponent(account.username)}&password=${encodeURIComponent(account.password)}&action=get_vod_info&vod_id=${encodeURIComponent(movie.streamId)}`;

  try {
    const res = await fetchMetadataJson<{
      info?: {
        plot?: string;
        duration?: string;
        rating?: string | number;
        releasedate?: string;
        genre?: string;
        director?: string;
        cast?: string;
        movie_image?: string;
      };
    }>(url, settings, {
      userAgent: account.customUserAgent,
      referer: account.customReferer,
    });

    if (!res?.info) return movie;
    const enriched: VodMovie = {
      ...movie,
      plot: res.info.plot || movie.plot,
      duration: res.info.duration || movie.duration,
      rating: res.info.rating ? String(res.info.rating) : movie.rating,
      year: res.info.releasedate?.slice(0, 4) || movie.year,
      genre: res.info.genre || movie.genre,
      director: res.info.director || movie.director,
      cast: res.info.cast || movie.cast,
      poster: res.info.movie_image || movie.poster,
    };
    await iptvDb.updateMovieDetails(enriched);
    return enriched;
  } catch {
    return movie;
  }
}

export async function fetchXtreamSeriesDetails(
  account: AccountRecord,
  seriesItem: SeriesItem,
  settings: AppSettings
): Promise<SeriesItem> {
  if (account.type !== 'xtream' || !account.host || !account.username || !account.password) {
    return seriesItem;
  }
  const host = normalizeHostUrl(account.host);
  const user = encodeURIComponent(account.username);
  const pass = encodeURIComponent(account.password);
  const url = `${host}/player_api.php?username=${user}&password=${pass}&action=get_series_info&series_id=${encodeURIComponent(seriesItem.seriesId)}`;

  const res = await fetchMetadataJson<{
    info?: {
      name?: string;
      cover?: string;
      plot?: string;
      cast?: string;
      genre?: string;
      releaseDate?: string;
      rating?: string | number;
    };
    episodes?: Record<
      string,
      Array<{
        id: string | number;
        episode_num: number | string;
        season?: number | string;
        title?: string;
        container_extension?: string;
        info?: {
          duration?: string;
          plot?: string;
          movie_image?: string;
        };
      }>
    >;
  }>(url, settings, {
    userAgent: account.customUserAgent,
    referer: account.customReferer,
  });

  const seasons: Record<string, SeriesEpisode[]> = {};
  if (res.episodes && typeof res.episodes === 'object') {
    for (const [seasonKey, epList] of Object.entries(res.episodes)) {
      if (!Array.isArray(epList)) continue;
      const seasonNum = Number(seasonKey) || 1;
      seasons[seasonKey] = epList
        .map((ep) => {
          const epId = String(ep.id);
          const ext = ep.container_extension || 'mp4';
          return {
            id: epId,
            seasonNum: Number(ep.season ?? seasonNum) || seasonNum,
            episodeNum: Number(ep.episode_num) || 1,
            title: ep.title || `الحلقة ${ep.episode_num}`,
            streamUrl: `${host}/series/${user}/${pass}/${epId}.${ext}`,
            containerExtension: ext,
            duration: ep.info?.duration,
            plot: ep.info?.plot,
            poster: ep.info?.movie_image || res.info?.cover || seriesItem.poster,
          };
        })
        .sort((a, b) => a.episodeNum - b.episodeNum);
    }
  }

  const enriched: SeriesItem = {
    ...seriesItem,
    poster: res.info?.cover || seriesItem.poster,
    plot: res.info?.plot || seriesItem.plot,
    cast: res.info?.cast || seriesItem.cast,
    genre: res.info?.genre || seriesItem.genre,
    rating: res.info?.rating ? String(res.info.rating) : seriesItem.rating,
    year: res.info?.releaseDate?.slice(0, 4) || seriesItem.year,
    seasons,
  };

  await iptvDb.updateSeriesDetails(enriched);
  return enriched;
}

export function parseM3uInWorker(
  accountId: string,
  content: string,
  onProgress?: (processed: number) => void,
  accountMeta?: { accountName?: string; customUserAgent?: string; customReferer?: string }
): Promise<{ live: LiveChannel[]; movies: VodMovie[]; series: SeriesItem[] }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/m3uWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent<M3uWorkerResponse>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.processed);
      } else if (msg.type === 'done') {
        worker.terminate();
        const live = msg.live.map((c) => ({
          ...c,
          accountName: accountMeta?.accountName,
          cleanName: c.cleanName || cleanMediaTitle(c.name),
          customUserAgent: accountMeta?.customUserAgent,
          customReferer: accountMeta?.customReferer,
        }));
        const movies = msg.movies.map((m) => ({
          ...m,
          accountName: accountMeta?.accountName,
          cleanName: m.cleanName || cleanMediaTitle(m.name),
        }));
        const series = msg.series.map((s) => ({
          ...s,
          accountName: accountMeta?.accountName,
          cleanName: s.cleanName || cleanMediaTitle(s.name),
        }));
        resolve({ live, movies, series });
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || 'خطأ غير متوقع في محلل M3U'));
    };

    worker.postMessage({ accountId, content });
  });
}

export async function syncM3uAccount(
  account: AccountRecord,
  settings: AppSettings,
  rawFileContent?: string,
  onProgress?: (label: string) => void
): Promise<AccountRecord> {
  let content = rawFileContent;
  if (!content) {
    if (!account.m3uUrl) {
      throw new Error('يرجى إدخال رابط M3U أو رفع ملف قائمة التشغيل');
    }
    onProgress?.('جاري تحميل قائمة M3U النصية...');
    content = await fetchMetadataText(account.m3uUrl, settings, {
      userAgent: account.customUserAgent,
      referer: account.customReferer,
    });
  }

  if (!content.trim().startsWith('#EXTM3U') && !content.includes('#EXTINF')) {
    throw new Error('الملف أو الرابط لا يحتوي على قائمة M3U صالحة');
  }

  onProgress?.('جاري تحليل القنوات في الخلفية (Web Worker)...');
  const parsed = await parseM3uInWorker(
    account.id,
    content,
    (count) => {
      onProgress?.(`تم تحليل ${count.toLocaleString('en-US')} عنصر في الخلفية...`);
    },
    {
      accountName: account.name,
      customUserAgent: account.customUserAgent,
      customReferer: account.customReferer,
    }
  );

  onProgress?.('جاري حفظ القائمة في قاعدة البيانات المحلية IndexedDB...');
  await iptvDb.replaceAccountMedia(account.id, parsed.live, parsed.movies, parsed.series);

  const updatedAccount: AccountRecord = {
    ...account,
    createdAt: account.createdAt ?? Math.floor(Date.now() / 1000),
    lastSyncedAt: Date.now(),
    channelCount: parsed.live.length,
    movieCount: parsed.movies.length,
    seriesCount: parsed.series.length,
  };

  await iptvDb.saveAccount(updatedAccount);
  return updatedAccount;
}

const BACKGROUND_SYNC_INTERVAL_MS = 20 * 60 * 1000; // 20 minutes

/**
 * Silent non-blocking background refresh for accounts older than 20 minutes.
 */
export async function runSilentBackgroundSync(
  accounts: AccountRecord[],
  settings: AppSettings,
  onAccountUpdated: () => Promise<void>
): Promise<void> {
  if (!settings.silentBackgroundSync) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const now = Date.now();
  const staleAccounts = accounts.filter((acc) => {
    const canRemoteSync =
      (acc.type === 'xtream' && acc.host && acc.username && acc.password) ||
      (acc.type === 'm3u' && acc.m3uUrl);
    if (!canRemoteSync) return false;
    const age = now - (acc.lastSyncedAt ?? 0);
    return age > BACKGROUND_SYNC_INTERVAL_MS;
  });

  if (staleAccounts.length === 0) return;

  for (const acc of staleAccounts) {
    try {
      if (acc.type === 'xtream') {
        await syncXtreamAccount(acc, settings);
      } else {
        await syncM3uAccount(acc, settings);
      }
      await onAccountUpdated();
    } catch {
      // Silent background sync swallows network hiccups without disturbing the user
    }
  }
}
