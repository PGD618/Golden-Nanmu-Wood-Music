export interface LyricWord {
  text: string;
  start: number;
  end: number;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  text: string;
  translation?: string;
  /** Present when Enhanced LRC word timestamps `<mm:ss.xx>` exist */
  words?: LyricWord[];
}

export interface ParsedLyrics {
  synced: boolean;
  lines: LyricLine[];
}

const TIMESTAMP_GLOBAL_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_WORD_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
const OFFSET_RE = /^\[offset:([+-]?\d+)\]$/i;
const METADATA_LINE_RE = /^\[(ti|ar|al|by|re|ve|length|tool|sign|qq|total):.*\]$/i;

function parseFractionToSeconds(fraction?: string): number {
  if (!fraction) return 0;
  if (fraction.length === 1) return parseInt(fraction, 10) / 10;
  if (fraction.length === 2) return parseInt(fraction, 10) / 100;
  return parseInt(fraction.slice(0, 3), 10) / 1000;
}

function parseEnhancedWords(rawContent: string, offsetSeconds: number): { cleanText: string; words?: LyricWord[] } {
  ENHANCED_WORD_RE.lastIndex = 0;
  const rawMatches: Array<{ start: number; text: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = ENHANCED_WORD_RE.exec(rawContent)) !== null) {
    const t =
      parseInt(match[1], 10) * 60 +
      parseInt(match[2], 10) +
      parseFractionToSeconds(match[3]) +
      offsetSeconds;
    rawMatches.push({ start: Math.max(0, t), text: match[4] });
  }

  if (rawMatches.length === 0) {
    return { cleanText: rawContent.trim() };
  }

  const words: LyricWord[] = [];
  for (let i = 0; i < rawMatches.length; i++) {
    const cur = rawMatches[i];
    if (!cur.text) continue;
    const nextStart = rawMatches[i + 1]?.start ?? cur.start + Math.max(0.35, cur.text.length * 0.28);
    words.push({
      text: cur.text,
      start: cur.start,
      end: Math.max(cur.start + 0.08, nextStart),
    });
  }

  const cleanText = words.map((w) => w.text).join('').trim();
  return {
    cleanText,
    words: words.length > 0 ? words : undefined,
  };
}

/**
 * Parse LRC lyrics supporting:
 * - Multiple timestamps per line: `[00:12.50][01:24.00]Chorus`
 * - Enhanced LRC word-by-word karaoke tags: `[00:12.50]<00:12.50>花<00:12.90>店`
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
  const timedEntries: Array<{
    time: number;
    text: string;
    words?: LyricWord[];
    order: number;
  }> = [];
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
      const rawContent = trimmed.replace(TIMESTAMP_GLOBAL_RE, '');
      const { cleanText, words } = parseEnhancedWords(rawContent, offsetSeconds);
      if (!cleanText) return;
      timestamps.forEach((t, tsIdx) => {
        timedEntries.push({
          time: Math.max(0, t + offsetSeconds),
          text: cleanText,
          // Enhanced word tags only align with the first timestamp if multiple exist
          words: tsIdx === 0 ? words : undefined,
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
      merged.push({
        time: entry.time,
        text: entry.text,
        words: entry.words,
      });
    }
  }

  // Compute endTime for each synced line to drive Kugou-style karaoke sweep smoothly
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    if (cur.words && cur.words.length > 0) {
      cur.endTime = cur.words[cur.words.length - 1].end;
      continue;
    }
    const next = merged[i + 1];
    if (next) {
      const gap = Math.max(0.4, next.time - cur.time);
      // Cap long instrumental interludes so a short lyric doesn't crawl across a 15s solo
      const charCount = Array.from(cur.text).length;
      const estimatedMax = Math.max(3.2, charCount * 0.55);
      cur.endTime = cur.time + Math.min(gap, estimatedMax);
    } else {
      const charCount = Array.from(cur.text).length;
      cur.endTime = cur.time + Math.max(3.0, charCount * 0.35);
    }
  }

  return { synced: true, lines: merged };
}

function charTimingWeight(ch: string): number {
  if (/\s/.test(ch)) return 0.55;
  if (/[，。、！？,.!?;；：:\-—~·]/.test(ch)) return 0.65;
  if (/[a-zA-Z0-9]/.test(ch)) return 0.52;
  return 1.0; // CJK ideographs and full-width chars
}

/**
 * Produce per-character / per-word karaoke timing segments for an active lyric line.
 * Uses Enhanced LRC word tags if available, or distributes line duration naturally by character weight.
 */
export function buildKaraokeSegments(line: LyricLine, trackDuration = 0): LyricWord[] {
  if (line.words && line.words.length > 0) {
    return line.words;
  }

  const chars = Array.from(line.text);
  if (chars.length === 0) return [];

  let endTime = line.endTime ?? line.time + Math.max(3.0, chars.length * 0.35);
  if (trackDuration > line.time + 0.3 && endTime > trackDuration) {
    endTime = trackDuration;
  }
  const totalDur = Math.max(0.35, endTime - line.time);

  const weights = chars.map(charTimingWeight);
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;

  const segments: LyricWord[] = [];
  let cursor = line.time;
  for (let i = 0; i < chars.length; i++) {
    const segDur = (weights[i] / weightSum) * totalDur;
    segments.push({
      text: chars[i],
      start: cursor,
      end: cursor + segDur,
    });
    cursor += segDur;
  }
  return segments;
}

export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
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
