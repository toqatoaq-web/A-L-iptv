import type { IncomingMessage, ServerResponse } from 'node:http';
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const MAX_BYTES = 15 * 1024 * 1024; // 15MB strict cap for metadata/M3U playlists
const FETCH_TIMEOUT_MS = 20000;

const BLOCKED_EXTENSIONS = [
  '.ts',
  '.m4s',
  '.m3u8',
  '.mp4',
  '.mkv',
  '.avi',
  '.mov',
  '.flv',
  '.wmv',
  '.webm',
  '.mpg',
  '.mpeg',
  '.3gp',
  '.mp3',
  '.aac',
  '.ogg',
  '.flac',
  '.wav',
  '.m4a',
  '.opus',
  '.bin',
  '.exe',
  '.zip',
  '.iso',
];

const BLOCKED_CONTENT_TYPES = [
  'video/',
  'image/',
  'application/octet-stream',
  'application/mp4',
  'application/mp2t',
  'application/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/aacp',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/flac',
];

export interface ProxyIncomingMessage extends IncomingMessage {
  query?: Record<string, unknown>;
}

function isPrivateOrBlockedIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrBlockedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrBlockedIPv4(v4);
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // fc00::/7 ULA
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  return false;
}

function isBlockedIP(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrBlockedIPv4(ip);
  if (version === 6) return isPrivateOrBlockedIPv6(ip);
  return true;
}

async function assertSafeTargetUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError(400, 'Invalid URL parameter');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(403, 'Only http and https protocols are permitted');
  }

  const pathnameLower = parsed.pathname.toLowerCase();
  if (BLOCKED_EXTENSIONS.some((ext) => pathnameLower.endsWith(ext))) {
    throw new HttpError(403, 'Forbidden: video and binary media streams cannot use the metadata proxy');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new HttpError(403, 'Forbidden: internal network hosts are not allowed');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIP(hostname)) {
      throw new HttpError(403, 'Forbidden: private or loopback IP addresses are not allowed');
    }
  } else {
    try {
      const resolved = await lookup(hostname, { all: true });
      if (!resolved.length || resolved.some((entry) => isBlockedIP(entry.address))) {
        throw new HttpError(403, 'Forbidden: host resolves to a private or blocked address');
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(502, 'Unable to resolve target host');
    }
  }

  return parsed;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export default async function handler(req: ProxyIncomingMessage, res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  let targetParam = req.query?.url;
  if (!targetParam && req.url) {
    const reqUrl = new URL(req.url, 'http://localhost');
    targetParam = reqUrl.searchParams.get('url') ?? undefined;
  }

  const rawTarget = Array.isArray(targetParam) ? targetParam[0] : targetParam;
  if (!rawTarget || typeof rawTarget !== 'string') {
    sendJson(res, 400, { error: 'Missing required "url" query parameter' });
    return;
  }

  try {
    let currentUrl = await assertSafeTargetUrl(rawTarget.trim());
    let upstreamResponse: Response | null = null;

    // Follow redirects manually (max 3) so every hop is SSRF and media-extension validated
    const reqUrlParsed = req.url ? new URL(req.url, 'http://localhost') : null;
    const customUa =
      (typeof req.query?.ua === 'string' ? req.query.ua : reqUrlParsed?.searchParams.get('ua')) ||
      'NovaStream-IPTV-Metadata-Fetcher/1.0';
    const customReferer =
      typeof req.query?.referer === 'string'
        ? req.query.referer
        : reqUrlParsed?.searchParams.get('referer') || '';

    const fetchHeaders: Record<string, string> = {
      'User-Agent': customUa.slice(0, 256),
      Accept: 'application/json, text/plain, application/xml, text/xml, audio/x-mpegurl, application/x-mpegurl, */*',
    };
    if (customReferer && /^https?:\/\//i.test(customReferer)) {
      fetchHeaders.Referer = customReferer.slice(0, 512);
    }

    for (let hop = 0; hop < 4; hop++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

      try {
        const response = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: fetchHeaders,
        });

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location) {
            throw new HttpError(502, 'Redirect response missing Location header');
          }
          const nextUrl = new URL(location, currentUrl).toString();
          currentUrl = await assertSafeTargetUrl(nextUrl);
          continue;
        }

        upstreamResponse = response;
        break;
      } finally {
        clearTimeout(timeout);
      }
    }

    if (!upstreamResponse) {
      throw new HttpError(508, 'Too many redirects');
    }

    const contentType = (upstreamResponse.headers.get('content-type') || '').toLowerCase();
    if (BLOCKED_CONTENT_TYPES.some((blocked) => contentType.startsWith(blocked))) {
      throw new HttpError(403, `Forbidden: media Content-Type (${contentType}) is blocked on metadata proxy`);
    }

    const contentLengthHeader = upstreamResponse.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredSize = Number(contentLengthHeader);
      if (!Number.isNaN(declaredSize) && declaredSize > MAX_BYTES) {
        throw new HttpError(413, 'Payload too large (exceeds 15MB metadata cap)');
      }
    }

    if (!upstreamResponse.body) {
      const emptyText = await upstreamResponse.text();
      res.statusCode = upstreamResponse.status;
      res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
      res.end(emptyText);
      return;
    }

    const reader = upstreamResponse.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > MAX_BYTES) {
        await reader.cancel();
        throw new HttpError(413, 'Metadata response exceeded 15MB limit');
      }
      chunks.push(value);
    }

    const merged = Buffer.concat(chunks);

    // Inspect head of text to verify it is NOT an HLS media segment playlist (#EXT-X-TARGETDURATION)
    const headSample = merged.subarray(0, 1024).toString('utf8');
    if (
      headSample.includes('#EXT-X-TARGETDURATION') ||
      headSample.includes('#EXT-X-MEDIA-SEQUENCE') ||
      headSample.includes('#EXT-X-KEY')
    ) {
      throw new HttpError(403, 'Forbidden: HLS video stream manifests must connect directly from browser');
    }

    res.statusCode = upstreamResponse.status;
    res.setHeader('Content-Type', contentType || 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
    res.setHeader('X-Proxy-Mode', 'metadata-only');
    res.end(merged);
  } catch (err) {
    if (err instanceof HttpError) {
      sendJson(res, err.status, { error: err.message });
      return;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      sendJson(res, 504, { error: 'Upstream metadata server timed out' });
      return;
    }
    sendJson(res, 502, {
      error: err instanceof Error ? err.message : 'Failed to fetch upstream metadata',
    });
  }
}
