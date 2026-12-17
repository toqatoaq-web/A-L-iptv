import { iptvDb } from '../db/indexedDb';
import type {
  AccountRecord,
  AppSettings,
  LiveChannel,
  SeriesEpisode,
  SeriesItem,
  VodMovie,
} from '../types/iptv';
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

/**
 * Fetches text/JSON metadata ONLY (player_api.php, .m3u playlists).
 * Video streams (.m3u8, .ts, .mp4, .mkv) MUST NEVER call this function.
 */
export async function fetchMetadataText(
  targetUrl: string,
  settings: AppSettings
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

  // Try direct browser fetch first if it won't violate HTTPS Mixed-Content policy
  if (!(isHttpsPage && isHttpTarget)) {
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

  const proxyUrl = `/api/proxy?url=${encodeURIComponent(targetUrl)}`;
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

async function fetchMetadataJson<T>(url: string, settings: AppSettings): Promise<T> {
  const text = await fetchMetadataText(url, settings);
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
  server_info?: {
    url?: string;
    port?: string;
    https_port?: string;
    server_protocol?: string;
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
}

interface XtreamVodRaw {
  stream_id: number | string;
  name: string;
  stream_icon?: string;
  rating?: string | number;
  category_id?: string;
  container_extension?: string;
  added?: string;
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
  settings: AppSettings
) {
  const host = normalizeHostUrl(hostInput);
  const url = `${host}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const data = await fetchMetadataJson<XtreamAuthResponse>(url, settings);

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

  const host = normalizeHostUrl(account.host);
  const user = encodeURIComponent(account.username);
  const pass = encodeURIComponent(account.password);
  const baseApi = `${host}/player_api.php?username=${user}&password=${pass}`;

  onProgress?.('جاري التحقق من بيانات الاشتراك وتاريخ الانتهاء...');
  const authInfo = await authenticateXtream(host, account.username, account.password, settings);

  onProgress?.('جاري تحميل الأقسام والقنوات والأفلام والمسلسلات...');
  const [
    liveCats,
    liveStreams,
    vodCats,
    vodStreams,
    seriesCats,
    seriesRaw,
  ] = await Promise.all([
    fetchMetadataJson<XtreamCategory[]>(`${baseApi}&action=get_live_categories`, settings).catch(() => []),
    fetchMetadataJson<XtreamLiveRaw[]>(`${baseApi}&action=get_live_streams`, settings).catch(() => []),
    fetchMetadataJson<XtreamCategory[]>(`${baseApi}&action=get_vod_categories`, settings).catch(() => []),
    fetchMetadataJson<XtreamVodRaw[]>(`${baseApi}&action=get_vod_streams`, settings).catch(() => []),
    fetchMetadataJson<XtreamCategory[]>(`${baseApi}&action=get_series_categories`, settings).catch(() => []),
    fetchMetadataJson<XtreamSeriesRaw[]>(`${baseApi}&action=get_series`, settings).catch(() => []),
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
    return {
      id: `${account.id}:live:${sid}`,
      accountId: account.id,
      streamId: sid,
      name: item.name || `Channel ${sid}`,
      categoryId: catId,
      categoryName: liveCatMap.get(catId) || 'قنوات عامة',
      logo: item.stream_icon || '',
      streamUrl: `${host}/live/${user}/${pass}/${sid}.m3u8`,
      fallbackTsUrl: `${host}/live/${user}/${pass}/${sid}.ts`,
      tvgId: item.epg_channel_id || '',
    };
  });

  const movies: VodMovie[] = (Array.isArray(vodStreams) ? vodStreams : []).map((item) => {
    const sid = String(item.stream_id);
    const catId = String(item.category_id || '0');
    const ext = item.container_extension || 'mp4';
    const yearMatch = (item.name || '').match(/\b(19\d{2}|20\d{2})\b/);
    return {
      id: `${account.id}:movie:${sid}`,
      accountId: account.id,
      streamId: sid,
      name: item.name || `Movie ${sid}`,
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
    const yearMatch = (item.releaseDate || item.name || '').match(/\b(19\d{2}|20\d{2})\b/);
    return {
      id: `${account.id}:series:${sid}`,
      accountId: account.id,
      seriesId: sid,
      name: item.name || `Series ${sid}`,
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
    }>(url, settings);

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
  }>(url, settings);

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
  onProgress?: (processed: number) => void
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
        resolve({ live: msg.live, movies: msg.movies, series: msg.series });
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
    content = await fetchMetadataText(account.m3uUrl, settings);
  }

  if (!content.trim().startsWith('#EXTM3U') && !content.includes('#EXTINF')) {
    throw new Error('الملف أو الرابط لا يحتوي على قائمة M3U صالحة');
  }

  onProgress?.('جاري تحليل القنوات في الخلفية (Web Worker)...');
  const parsed = await parseM3uInWorker(account.id, content, (count) => {
    onProgress?.(`تم تحليل ${count.toLocaleString('en-US')} عنصر في الخلفية...`);
  });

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
