import type { Track } from '../types/music';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function folderDisplayName(dirPath: string): string {
  const normalized = dirPath.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || dirPath;
}

export function formatSampleRate(hz?: number | null): string | null {
  if (!hz || !Number.isFinite(hz) || hz <= 0) return null;
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

export function formatChannels(channels?: number | null): string | null {
  if (!channels || !Number.isFinite(channels) || channels <= 0) return null;
  if (channels === 1) return '单声道 (1ch)';
  if (channels === 2) return '立体声 (2ch)';
  if (channels === 6) return '5.1 声道 (6ch)';
  return `${channels} 声道`;
}

export function isHiResTrack(track: Pick<Track, 'format' | 'bitDepth' | 'sampleRate'>): boolean {
  const lossless = track.format === 'FLAC' || track.format === 'WAV';
  if (!lossless) return false;
  return (track.bitDepth ?? 0) >= 24 || (track.sampleRate ?? 0) > 48000;
}

export interface AudioBadgeInfo {
  primary: string;
  specText: string | null;
  isHiRes: boolean;
  isLossless: boolean;
}

export function formatAudioBadge(
  track: Pick<Track, 'format' | 'bitDepth' | 'sampleRate' | 'bitrate'>,
): AudioBadgeInfo {
  const isLossless = track.format === 'FLAC' || track.format === 'WAV';
  const isHiRes = isHiResTrack(track);
  const srCompact =
    track.sampleRate && track.sampleRate > 0
      ? Number.isInteger(track.sampleRate / 1000)
        ? `${track.sampleRate / 1000}kHz`
        : `${(track.sampleRate / 1000).toFixed(1)}kHz`
      : null;

  let specText: string | null = null;
  if (track.bitDepth && srCompact) {
    specText = `${track.bitDepth}bit/${srCompact}`;
  } else if (srCompact) {
    specText = srCompact;
  } else if (track.bitrate && track.bitrate > 0) {
    specText = `${track.bitrate}kbps`;
  }

  return {
    primary: isHiRes ? 'Hi-Res' : track.format,
    specText,
    isHiRes,
    isLossless,
  };
}

/** Compare semver strings like "v0.2.4" vs "0.3.0". Returns >0 if a > b, <0 if a < b, 0 if equal. */
export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
