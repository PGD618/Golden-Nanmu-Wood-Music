export interface LyricLine {
  time: number;
  text: string;
  translation?: string;
}

export interface ParsedLyrics {
  synced: boolean;
  lines: LyricLine[];
}

const TIMESTAMP_GLOBAL_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_RE = /^\[offset:([+-]?\d+)\]$/i;
const METADATA_LINE_RE = /^\[(ti|ar|al|by|re|ve|length|tool|sign|qq|total):.*\]$/i;

function parseFractionToSeconds(fraction?: string): number {
  if (!fraction) return 0;
  if (fraction.length === 1) return parseInt(fraction, 10) / 10;
  if (fraction.length === 2) return parseInt(fraction, 10) / 100;
  return parseInt(fraction.slice(0, 3), 10) / 1000;
}

/**
 * Parse LRC lyrics supporting:
 * - Multiple timestamps per line: `[00:12.50][01:24.00]Chorus`
 * - Optional fractional seconds with `.` or `:` (`[01:23]`, `[01:23.45]`, `[01:23.456]`, `[01:23:45]`)
 * - `[offset:+/-ms]` shift tag
 * - Bilingual / translated lyrics sharing the same timestamp (within 50ms)
 * - Unsynchronized plain-text lyrics fallback
 */
export function parseLyrics(raw?: string | null): ParsedLyrics {
  if (!raw || !raw.trim()) {
    return { synced: false, lines: [] };
  }

  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');

  let offsetSeconds = 0;
  const timedEntries: Array<{ time: number; text: string; order: number }> = [];
  const plainLines: string[] = [];

  rawLines.forEach((rawLine, lineIdx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;

    const offsetMatch = OFFSET_RE.exec(trimmed);
    if (offsetMatch) {
      offsetSeconds = parseInt(offsetMatch[1], 10) / 1000;
      return;
    }

    if (METADATA_LINE_RE.test(trimmed)) {
      return;
    }

    TIMESTAMP_GLOBAL_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = TIMESTAMP_GLOBAL_RE.exec(trimmed)) !== null) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const fraction = parseFractionToSeconds(match[3]);
      timestamps.push(minutes * 60 + seconds + fraction);
    }

    if (timestamps.length > 0) {
      const content = trimmed.replace(TIMESTAMP_GLOBAL_RE, '').trim();
      if (!content) return;
      timestamps.forEach((t) => {
        timedEntries.push({
          time: Math.max(0, t + offsetSeconds),
          text: content,
          order: lineIdx,
        });
      });
    } else {
      plainLines.push(trimmed);
    }
  });

  if (timedEntries.length === 0) {
    return {
      synced: false,
      lines: plainLines.map((text, idx) => ({ time: idx, text })),
    };
  }

  timedEntries.sort((a, b) => {
    if (Math.abs(a.time - b.time) < 0.001) {
      return a.order - b.order;
    }
    return a.time - b.time;
  });

  // Merge bilingual / translated lines that share the same timestamp (<= 50ms apart)
  const merged: LyricLine[] = [];
  for (const entry of timedEntries) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.time - entry.time) <= 0.05 && entry.text !== prev.text) {
      if (!prev.translation) {
        prev.translation = entry.text;
      } else {
        prev.translation = `${prev.translation} / ${entry.text}`;
      }
    } else {
      merged.push({ time: entry.time, text: entry.text });
    }
  }

  return { synced: true, lines: merged };
}

export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  // Slightly look ahead 80ms so lyric highlighting feels crisp and responsive
  const t = currentTime + 0.08;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
