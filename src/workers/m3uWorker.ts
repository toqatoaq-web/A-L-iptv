import type { LiveChannel, SeriesEpisode, SeriesItem, VodMovie } from '../types/iptv';

export interface M3uWorkerRequest {
  accountId: string;
  content: string;
}

export type M3uWorkerResponse =
  | { type: 'progress'; processed: number }
  | {
      type: 'done';
      live: LiveChannel[];
      movies: VodMovie[];
      series: SeriesItem[];
    }
  | { type: 'error'; message: string };

function extractAttr(line: string, attr: string): string {
  const regex = new RegExp(`${attr}=(?:"([^"]*)"|'([^']*)'|([^\\s,]+))`, 'i');
  const match = line.match(regex);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim();
}

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

const SERIES_NAME_REGEX =
  /^(.*?)(?:[\s._-]+(?:S(\d{1,2})\s*E(\d{1,3})|Season\s*(\d{1,2})\s*(?:Episode|Ep|E)\s*(\d{1,3})|الموسم\s*(\d{1,2})\s*(?:الحلقة|ح)\s*(\d{1,3})|ح\s*(\d{1,3})|الحلقة\s*(\d{1,3})))\b/i;

const MOVIE_GROUP_HINTS = [
  'movie',
  'movies',
  'vod',
  'film',
  'films',
  'cinema',
  'أفلام',
  'افلام',
  'سينما',
];

const SERIES_GROUP_HINTS = [
  'series',
  'tv show',
  'tv shows',
  'show',
  'episode',
  'anime',
  'مسلسل',
  'مسلسلات',
  'دراما',
  'انمي',
];

const VIDEO_FILE_EXT_REGEX = /\.(mp4|mkv|avi|mov|m4v|wmv|flv|webm)(\?.*)?$/i;

function classifyEntry(name: string, group: string, url: string) {
  const lowerUrl = url.toLowerCase();
  const lowerGroup = group.toLowerCase();

  const seriesMatch = name.match(SERIES_NAME_REGEX);
  const isSeriesUrl = lowerUrl.includes('/series/');
  const isSeriesGroup = SERIES_GROUP_HINTS.some((hint) => lowerGroup.includes(hint));

  if (seriesMatch || isSeriesUrl || isSeriesGroup) {
    const seasonNum = Number(
      seriesMatch?.[2] ?? seriesMatch?.[4] ?? seriesMatch?.[6] ?? 1
    ) || 1;
    const episodeNum = Number(
      seriesMatch?.[3] ??
        seriesMatch?.[5] ??
        seriesMatch?.[7] ??
        seriesMatch?.[8] ??
        seriesMatch?.[9] ??
        1
    ) || 1;
    const baseTitle = (seriesMatch?.[1] || name).replace(/[-_.]+$/, '').trim() || name;
    return { kind: 'series' as const, baseTitle, seasonNum, episodeNum };
  }

  const isMovieUrl = lowerUrl.includes('/movie/') || VIDEO_FILE_EXT_REGEX.test(lowerUrl);
  const isMovieGroup = MOVIE_GROUP_HINTS.some((hint) => lowerGroup.includes(hint));

  if (isMovieUrl || isMovieGroup) {
    return { kind: 'movie' as const };
  }

  return { kind: 'live' as const };
}

self.onmessage = (event: MessageEvent<M3uWorkerRequest>) => {
  try {
    const { accountId, content } = event.data;
    const lines = content.split(/\r?\n/);

    const live: LiveChannel[] = [];
    const movies: VodMovie[] = [];
    const seriesMap = new Map<string, SeriesItem>();

    let currentMeta: {
      name: string;
      logo: string;
      group: string;
      tvgId: string;
      catchupDays: number;
    } | null = null;
    let currentExtGrp = '';
    let processed = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      if (line.startsWith('#EXTINF')) {
        const commaIndex = line.indexOf(',');
        const attrPart = commaIndex !== -1 ? line.slice(0, commaIndex) : line;
        const rawTitle = commaIndex !== -1 ? line.slice(commaIndex + 1).trim() : '';

        const tvgName = extractAttr(attrPart, 'tvg-name');
        const logo = extractAttr(attrPart, 'tvg-logo');
        const group = extractAttr(attrPart, 'group-title') || currentExtGrp || 'عام';
        const tvgId = extractAttr(attrPart, 'tvg-id');
        const catchupDaysRaw = extractAttr(attrPart, 'catchup-days') || extractAttr(attrPart, 'tvg-rec');
        const catchupDays = Number(catchupDaysRaw) || 0;

        currentMeta = {
          name: rawTitle || tvgName || 'قناة بدون اسم',
          logo,
          group,
          tvgId,
          catchupDays,
        };
        continue;
      }

      if (line.startsWith('#EXTGRP:')) {
        currentExtGrp = line.slice(8).trim();
        if (currentMeta && (!currentMeta.group || currentMeta.group === 'عام')) {
          currentMeta.group = currentExtGrp;
        }
        continue;
      }

      if (line.startsWith('#')) continue;

      // This line is a stream URL
      if (/^https?:\/\//i.test(line)) {
        const meta = currentMeta ?? {
          name: line.split('/').pop()?.split('?')[0] || 'بث مباشر',
          logo: '',
          group: currentExtGrp || 'عام',
          tvgId: '',
          catchupDays: 0,
        };

        const streamHash = hashString(`${line}:${meta.name}:${processed}`);
        const classified = classifyEntry(meta.name, meta.group, line);

        if (classified.kind === 'live') {
          live.push({
            id: `${accountId}:live:${streamHash}`,
            accountId,
            streamId: streamHash,
            name: meta.name,
            categoryId: hashString(meta.group),
            categoryName: meta.group,
            logo: meta.logo,
            streamUrl: line,
            tvgId: meta.tvgId,
            hasCatchup: meta.catchupDays > 0,
            catchupDays: meta.catchupDays,
          });
        } else if (classified.kind === 'movie') {
          const yearMatch = meta.name.match(/\b(19\d{2}|20\d{2})\b/);
          movies.push({
            id: `${accountId}:movie:${streamHash}`,
            accountId,
            streamId: streamHash,
            name: meta.name,
            categoryId: hashString(meta.group),
            categoryName: meta.group,
            poster: meta.logo,
            streamUrl: line,
            year: yearMatch?.[1],
          });
        } else {
          const seriesKey = `${classified.baseTitle.toLowerCase()}::${meta.group.toLowerCase()}`;
          let series = seriesMap.get(seriesKey);
          if (!series) {
            const sId = hashString(seriesKey);
            series = {
              id: `${accountId}:series:${sId}`,
              accountId,
              seriesId: sId,
              name: classified.baseTitle,
              categoryId: hashString(meta.group),
              categoryName: meta.group,
              poster: meta.logo,
              seasons: {},
            };
            seriesMap.set(seriesKey, series);
          }

          const seasonKey = String(classified.seasonNum);
          if (!series.seasons![seasonKey]) {
            series.seasons![seasonKey] = [];
          }

          const episode: SeriesEpisode = {
            id: `${series.seriesId}:s${classified.seasonNum}:e${classified.episodeNum}:${streamHash}`,
            seasonNum: classified.seasonNum,
            episodeNum: classified.episodeNum,
            title: meta.name,
            streamUrl: line,
            poster: meta.logo,
          };
          series.seasons![seasonKey].push(episode);
        }

        processed++;
        if (processed % 1500 === 0) {
          self.postMessage({ type: 'progress', processed } satisfies M3uWorkerResponse);
        }
      }

      currentMeta = null;
    }

    const seriesList = Array.from(seriesMap.values()).map((s) => {
      if (s.seasons) {
        for (const key of Object.keys(s.seasons)) {
          s.seasons[key].sort((a, b) => a.episodeNum - b.episodeNum);
        }
      }
      return s;
    });

    self.postMessage({
      type: 'done',
      live,
      movies,
      series: seriesList,
    } satisfies M3uWorkerResponse);
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : 'فشل تحليل ملف M3U',
    } satisfies M3uWorkerResponse);
  }
};
