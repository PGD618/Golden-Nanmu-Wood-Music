import type { Track } from '../types/music';
import { formatAudioBadge } from '../utils/format.ts';

export interface SanitizedTrackMetadata {
  title: string;
  artist: string;
  album: string;
  format: string;
  audioBadge: string;
  specText: string | null;
  isHiRes: boolean;
  isLossless: boolean;
  duration: number;
}

export interface NowPlayingSyncPayload {
  isPlaying: boolean;
  updatedAt: string;
  track: SanitizedTrackMetadata | null;
}

export interface MyWebSyncConfig {
  enabled: boolean;
  endpoint: string;
  token: string;
}

const DEFAULT_THROTTLE_MS = 1500;
const REQUEST_TIMEOUT_MS = 5000;

/**
 * Strictly allow HTTPS endpoints (plus loopback HTTP for local my-web development).
 */
export function isValidSyncEndpoint(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (parsed.protocol === 'http:') {
      return (
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '[::1]' ||
        parsed.hostname === '::1'
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Build a strictly privacy-sanitized Now Playing payload.
 * NEVER includes local file `path`, `coverPath`, `previewAudioUrl`, `previewLyrics`,
 * `fileSize`, or any `mediaServerInfo.token`.
 */
export function buildSanitizedNowPlayingPayload(
  track: Track | null,
  isPlaying: boolean,
  now: Date = new Date(),
): NowPlayingSyncPayload {
  if (!track) {
    return {
      isPlaying: false,
      updatedAt: now.toISOString(),
      track: null,
    };
  }

  const badge = formatAudioBadge(track);
  return {
    isPlaying: Boolean(isPlaying),
    updatedAt: now.toISOString(),
    track: {
      title: String(track.name || ''),
      artist: String(track.artist || ''),
      album: String(track.album || ''),
      format: String(track.format || ''),
      audioBadge: badge.primary,
      specText: badge.specText,
      isHiRes: badge.isHiRes,
      isLossless: badge.isLossless,
      duration: Number.isFinite(track.duration) && track.duration > 0 ? Math.round(track.duration) : 0,
    },
  };
}

export async function postNowPlayingPayload(
  config: MyWebSyncConfig,
  payload: NowPlayingSyncPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!config.enabled) return false;
  const endpoint = config.endpoint.trim();
  if (!isValidSyncEndpoint(endpoint)) return false;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = config.token.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      keepalive: true,
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    // Offline-first: never surface network failures or disrupt local playback
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}

export interface ThrottledMyWebSync {
  push: (config: MyWebSyncConfig, track: Track | null, isPlaying: boolean) => void;
  dispose: () => void;
}

/**
 * Throttled Now Playing sync client: coalesces rapid track switches / play-pause bursts
 * and deduplicates identical `(endpoint, trackId, isPlaying)` states.
 */
export function createMyWebSyncClient(
  throttleMs: number = DEFAULT_THROTTLE_MS,
  fetchImpl: typeof fetch = fetch,
): ThrottledMyWebSync {
  let lastSentAt = 0;
  let lastStateKey = '';
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let pending: { config: MyWebSyncConfig; track: Track | null; isPlaying: boolean } | null = null;

  const flush = () => {
    timerId = null;
    if (!pending) return;
    const job = pending;
    pending = null;

    if (!job.config.enabled || !isValidSyncEndpoint(job.config.endpoint)) {
      return;
    }

    const stateKey = `${job.config.endpoint.trim()}|${job.track?.id ?? ''}|${job.isPlaying ? '1' : '0'}`;
    if (stateKey === lastStateKey) return;

    lastStateKey = stateKey;
    lastSentAt = Date.now();
    const payload = buildSanitizedNowPlayingPayload(job.track, job.isPlaying);
    void postNowPlayingPayload(job.config, payload, fetchImpl);
  };

  const push = (config: MyWebSyncConfig, track: Track | null, isPlaying: boolean) => {
    if (!config.enabled || !isValidSyncEndpoint(config.endpoint)) {
      pending = null;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      return;
    }

    const stateKey = `${config.endpoint.trim()}|${track?.id ?? ''}|${isPlaying ? '1' : '0'}`;
    if (stateKey === lastStateKey && !pending) return;

    pending = { config, track, isPlaying };
    const elapsed = Date.now() - lastSentAt;
    if (elapsed >= throttleMs) {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      flush();
    } else if (timerId === null) {
      timerId = setTimeout(flush, throttleMs - elapsed);
    }
  };

  const dispose = () => {
    pending = null;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  return { push, dispose };
}
