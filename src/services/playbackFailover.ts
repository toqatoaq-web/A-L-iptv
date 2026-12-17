import type { LiveChannel } from '../types/iptv';
import { extractQualityRank, normalizeChannelMatchKey } from '../utils/channelCleaner';

/**
 * Finds backup/alternative streams for the currently failing channel across all
 * cached channels (including different resolutions like FHD -> HD -> SD or backup servers).
 */
export function findFailoverCandidates(
  currentChannelId: string,
  currentTitle: string,
  currentStreamUrl: string,
  allChannels: LiveChannel[],
  triedUrls: Set<string>
): LiveChannel[] {
  const targetKey = normalizeChannelMatchKey(currentTitle);
  if (!targetKey || targetKey.length < 2) return [];

  const matches = allChannels.filter((ch) => {
    if (ch.id === currentChannelId) return false;
    if (ch.streamUrl === currentStreamUrl) return false;
    if (triedUrls.has(ch.streamUrl)) return false;

    const candidateKey = normalizeChannelMatchKey(ch.name);
    if (!candidateKey) return false;

    return (
      candidateKey === targetKey ||
      (candidateKey.length >= 4 &&
        targetKey.length >= 4 &&
        (candidateKey.includes(targetKey) || targetKey.includes(candidateKey)))
    );
  });

  // Sort by quality rank descending (prefer HD/FHD backup before SD)
  return matches.sort((a, b) => {
    const exactA = normalizeChannelMatchKey(a.name) === targetKey ? 1 : 0;
    const exactB = normalizeChannelMatchKey(b.name) === targetKey ? 1 : 0;
    if (exactA !== exactB) return exactB - exactA;
    return extractQualityRank(b.name) - extractQualityRank(a.name);
  });
}
