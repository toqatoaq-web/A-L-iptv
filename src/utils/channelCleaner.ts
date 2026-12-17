/**
 * Regex-based channel & VOD name sanitizer.
 * Strips noisy IPTV provider prefixes, brackets, decorative symbols, and extra separators
 * while keeping core channel identity and optional quality labels intact.
 */
const DECORATIVE_SYMBOLS_REGEX = /[★✦✧❖◈◆◇■□●○•⚡🔥🎬📺⭐►▶◄◀]+/g;
const PREFIX_TAGS_REGEX =
  /^(?:\s*(?:\|[A-Z0-9\s-]{1,12}\||\[[^\]]{1,16}\]|\((?:VIP|AR|EN|FR|TR|UK|US|DE|ES|RAW|4K|FHD|UHD|HD|SD|HEVC|H265)\)|[A-Z]{2,3}\s*[:|-]\s*|VIP\s*[:|-]?\s*|[0-9]{1,3}\s*[-.]\s*))/i;
const TRAILING_SEPARATORS_REGEX = /[\s|•·\-_:]+$/g;
const LEADING_SEPARATORS_REGEX = /^[\s|•·\-_:]+/g;

export function cleanMediaTitle(rawName: string): string {
  if (!rawName) return '';
  let result = rawName.replace(DECORATIVE_SYMBOLS_REGEX, ' ');

  // Strip up to 3 stacked provider prefixes (e.g., "|AR| VIP - Channel Name")
  for (let i = 0; i < 3; i++) {
    const next = result.replace(PREFIX_TAGS_REGEX, '').trim();
    if (next === result) break;
    result = next;
  }

  result = result
    .replace(LEADING_SEPARATORS_REGEX, '')
    .replace(TRAILING_SEPARATORS_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return result || rawName.trim();
}

/**
 * Produces a canonical comparison key for matching equivalent channels across
 * resolutions (FHD / HD / SD / 4K / HEVC / Backup) or merged playlists.
 */
export function normalizeChannelMatchKey(rawName: string): string {
  const cleaned = cleanMediaTitle(rawName).toLowerCase();
  return cleaned
    .replace(/\b(4k|uhd|fhd|hd|sd|hevc|h265|h\.265|h264|raw|low|backup|bak|s1|s2|vip|ar|en)\b/gi, ' ')
    .replace(/[\[\]()|._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractQualityRank(rawName: string): number {
  const upper = rawName.toUpperCase();
  if (upper.includes('4K') || upper.includes('UHD')) return 4;
  if (upper.includes('FHD') || upper.includes('1080')) return 3;
  if (upper.includes('HD') || upper.includes('720')) return 2;
  if (upper.includes('SD') || upper.includes('LOW')) return 1;
  return 2;
}
