import { iptvDb } from '../db/indexedDb';
import type { AccountRecord, AppSettings, EpgProgram, LiveChannel } from '../types/iptv';
import { fetchMetadataText, normalizeHostUrl } from './iptvService';

/**
 * Parses XMLTV timestamp strings like "20261217183000 +0200" or "20261217183000"
 */
export function parseXmltvTimestamp(raw: string): number {
  const clean = raw.trim();
  const match = clean.match(
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?/
  );
  if (!match) return 0;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const min = Number(match[5]);
  const sec = Number(match[6]);

  let utcMs = Date.UTC(year, month, day, hour, min, sec);
  if (match[7]) {
    const sign = match[7] === '+' ? 1 : -1;
    const tzHours = Number(match[8]);
    const tzMins = Number(match[9]);
    const offsetMs = sign * (tzHours * 60 + tzMins) * 60 * 1000;
    utcMs -= offsetMs;
  }
  return utcMs;
}

export function parseXmltvContent(xmlText: string): EpgProgram[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const nodes = doc.getElementsByTagName('programme');
  const programs: EpgProgram[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const channelAttr = node.getAttribute('channel')?.trim();
    const startAttr = node.getAttribute('start')?.trim();
    const stopAttr = node.getAttribute('stop')?.trim();
    if (!channelAttr || !startAttr || !stopAttr) continue;

    const startMs = parseXmltvTimestamp(startAttr);
    const endMs = parseXmltvTimestamp(stopAttr);
    if (!startMs || !endMs || endMs <= startMs) continue;

    const titleNode = node.getElementsByTagName('title')[0];
    const descNode = node.getElementsByTagName('desc')[0];
    const title = titleNode?.textContent?.trim();
    if (!title) continue;

    const key = channelAttr.toLowerCase();
    programs.push({
      id: `${key}:${startMs}`,
      channelKey: key,
      title,
      description: descNode?.textContent?.trim() || '',
      startMs,
      endMs,
    });
  }

  return programs;
}

function decodeBase64Safe(input: string): string {
  try {
    const bin = atob(input);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return input;
  }
}

export async function syncXtreamChannelEpg(
  account: AccountRecord,
  channel: LiveChannel,
  settings: AppSettings
): Promise<EpgProgram[]> {
  if (account.type !== 'xtream' || !account.host || !account.username || !account.password) {
    return [];
  }

  const host = normalizeHostUrl(account.host);
  const url = `${host}/player_api.php?username=${encodeURIComponent(
    account.username
  )}&password=${encodeURIComponent(account.password)}&action=get_simple_data_table&stream_id=${encodeURIComponent(
    channel.streamId
  )}`;

  try {
    const raw = await fetchMetadataText(url, settings, {
      userAgent: account.customUserAgent,
      referer: account.customReferer,
    });
    const parsed = JSON.parse(raw) as {
      epg_listings?: Array<{
        id?: string;
        title?: string;
        description?: string;
        start_timestamp?: string | number;
        stop_timestamp?: string | number;
        start?: string;
        end?: string;
      }>;
    };

    const listings = parsed?.epg_listings;
    if (!Array.isArray(listings)) return [];

    const channelKey = (channel.tvgId || channel.streamId).toLowerCase();
    const programs: EpgProgram[] = [];

    for (const item of listings) {
      const startMs = item.start_timestamp
        ? Number(item.start_timestamp) * 1000
        : item.start
        ? Date.parse(item.start)
        : 0;
      const endMs = item.stop_timestamp
        ? Number(item.stop_timestamp) * 1000
        : item.end
        ? Date.parse(item.end)
        : 0;

      if (!startMs || !endMs || endMs <= startMs) continue;
      const rawTitle = item.title || '';
      const title = /^[A-Za-z0-9+/=]+$/.test(rawTitle) && rawTitle.length > 6
        ? decodeBase64Safe(rawTitle)
        : rawTitle;
      const rawDesc = item.description || '';
      const description = /^[A-Za-z0-9+/=]+$/.test(rawDesc) && rawDesc.length > 8
        ? decodeBase64Safe(rawDesc)
        : rawDesc;

      if (!title.trim()) continue;
      programs.push({
        id: `${channelKey}:${startMs}`,
        channelKey,
        title: title.trim(),
        description: description.trim(),
        startMs,
        endMs,
      });
    }

    if (programs.length > 0) {
      await iptvDb.saveEpgPrograms(programs);
    }
    return programs.sort((a, b) => a.startMs - b.startMs);
  } catch {
    return [];
  }
}

export async function syncAccountXmltvEpg(
  account: AccountRecord,
  settings: AppSettings
): Promise<number> {
  let epgUrl = account.epgUrl?.trim();
  if (!epgUrl && account.type === 'xtream' && account.host && account.username && account.password) {
    const host = normalizeHostUrl(account.host);
    epgUrl = `${host}/xmltv.php?username=${encodeURIComponent(
      account.username
    )}&password=${encodeURIComponent(account.password)}`;
  }
  if (!epgUrl) return 0;

  const xmlText = await fetchMetadataText(epgUrl, settings, {
    userAgent: account.customUserAgent,
    referer: account.customReferer,
  });
  const programs = parseXmltvContent(xmlText);
  if (programs.length > 0) {
    await iptvDb.saveEpgPrograms(programs);
  }
  return programs.length;
}

export interface ChannelEpgSnapshot {
  current: EpgProgram | null;
  next: EpgProgram | null;
  progressPct: number;
  remainingMinutes: number;
}

export function getChannelNowNext(
  programs: EpgProgram[],
  nowMs: number = Date.now()
): ChannelEpgSnapshot {
  if (!programs || programs.length === 0) {
    return { current: null, next: null, progressPct: 0, remainingMinutes: 0 };
  }

  let current: EpgProgram | null = null;
  let next: EpgProgram | null = null;

  for (let i = 0; i < programs.length; i++) {
    const p = programs[i];
    if (p.startMs <= nowMs && p.endMs > nowMs) {
      current = p;
      next = programs[i + 1] ?? null;
      break;
    }
    if (p.startMs > nowMs && !next) {
      next = p;
      break;
    }
  }

  if (!current) {
    return { current: null, next, progressPct: 0, remainingMinutes: 0 };
  }

  const total = current.endMs - current.startMs;
  const elapsed = nowMs - current.startMs;
  const progressPct = total > 0 ? Math.max(0, Math.min(100, (elapsed / total) * 100)) : 0;
  const remainingMinutes = Math.max(0, Math.ceil((current.endMs - nowMs) / 60000));

  return { current, next, progressPct, remainingMinutes };
}

/**
 * Builds an Xtream Timeshift / Catch-Up TV stream URL for past programs.
 */
export function buildXtreamCatchupUrl(
  account: AccountRecord,
  channel: LiveChannel,
  program: EpgProgram
): string {
  if (account.type !== 'xtream' || !account.host || !account.username || !account.password) {
    return channel.streamUrl;
  }

  const host = normalizeHostUrl(account.host);
  const user = encodeURIComponent(account.username);
  const pass = encodeURIComponent(account.password);
  const durationMins = Math.max(1, Math.ceil((program.endMs - program.startMs) / 60000));

  const d = new Date(program.startMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');

  const startFormatted = `${yyyy}-${mm}-${dd}:${hh}-${min}`;
  return `${host}/timeshift/${user}/${pass}/${durationMins}/${startFormatted}/${channel.streamId}.ts`;
}
