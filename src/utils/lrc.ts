export interface LyricWord {
  text: string;
  start: number;
  end: number;
  /** True for whitespace-only pause segments like `<00:25.67> <00:26.81>` */
  isPauseSpace?: boolean;
}

export interface LyricLine {
  time: number;
  endTime?: number;
  text: string;
  translation?: string;
  /** Present and non-empty ONLY for Enhanced LRC lines carrying `<mm:ss.xx>` word timestamps */
  words?: LyricWord[];
}

export interface ParsedLyrics {
  synced: boolean;
  hasEnhancedWords: boolean;
  hasTranslations: boolean;
  lines: LyricLine[];
}

const TIMESTAMP_GLOBAL_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const ENHANCED_TAG_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
const OFFSET_RE = /^\[offset:([+-]?\d+)\]$/i;
const METADATA_LINE_RE = /^\[(ti|ar|al|by|re|ve|length|tool|sign|qq|total):.*\]$/i;

function parseFractionToSeconds(fraction?: string): number {
  if (!fraction) return 0;
  if (fraction.length === 1) return parseInt(fraction, 10) / 10;
  if (fraction.length === 2) return parseInt(fraction, 10) / 100;
  return parseInt(fraction.slice(0, 3), 10) / 1000;
}

interface EnhancedLineResult {
  cleanText: string;
  words?: LyricWord[];
  closingEndTime?: number;
}

/**
 * Parse inline Enhanced LRC `<mm:ss.xx>` / `<mm:ss.xxx>` word timestamps strictly per spec:
 * - Each `<t_i>` and its following segment `seg_i` up to `<t_{i+1}>` forms a WordSpan `{ start: t_i, end: t_{i+1} }`.
 * - Empty `seg_i` (such as closing `<t_end>` at line end, or adjacent `<t_prev_end><t_next_start>`)
 *   is NOT emitted as a visible span; it closes the previous span's `end` and records `closingEndTime`.
 * - Whitespace-only segments (such as English breath pauses `<00:25.67> <00:26.81>on `) are kept
 *   with `isPauseSpace: true` so word spacing never collapses while remaining neutral during pauses.
 */
function parseEnhancedWords(rawContent: string, offsetSeconds: number): EnhancedLineResult {
  ENHANCED_TAG_RE.lastIndex = 0;
  const tags: Array<{ time: number; index: number; endIndex: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = ENHANCED_TAG_RE.exec(rawContent)) !== null) {
    const t =
      parseInt(match[1], 10) * 60 +
      parseInt(match[2], 10) +
      parseFractionToSeconds(match[3]) -
      offsetSeconds;
    tags.push({
      time: Math.max(0, t),
      index: match.index,
      endIndex: match.index + match[0].length,
    });
  }

  if (tags.length === 0) {
    return { cleanText: rawContent.trim() };
  }

  const words: LyricWord[] = [];
  const prefixText = rawContent.slice(0, tags[0].index);
  if (prefixText.trim().length > 0) {
    words.push({
      text: prefixText.trimStart(),
      start: tags[0].time,
      end: tags[0].time,
    });
  }

  let closingEndTime: number | undefined;

  for (let i = 0; i < tags.length; i++) {
    const curTag = tags[i];
    const nextTag = tags[i + 1];
    const segText = nextTag
      ? rawContent.slice(curTag.endIndex, nextTag.index)
      : rawContent.slice(curTag.endIndex);

    if (segText.length === 0) {
      // Closing tag at line end or silent boundary marker between adjacent tags
      if (!nextTag) {
        closingEndTime = curTag.time;
      }
      continue;
    }

    const isPauseSpace = segText.trim().length === 0;
    // Ignore trailing pure whitespace after the closing tag
    if (isPauseSpace && !nextTag) {
      closingEndTime = curTag.time;
      continue;
    }

    const segEnd = nextTag
      ? Math.max(curTag.time, nextTag.time)
      : curTag.time + Math.max(0.3, segText.trim().length * 0.25);

    words.push({
      text: segText,
      start: curTag.time,
      end: segEnd,
      isPauseSpace: isPauseSpace || undefined,
    });
  }

  // Drop leading/trailing pure whitespace spans while keeping internal breath spaces intact
  while (words.length > 0 && words[0].isPauseSpace) {
    words.shift();
  }
  while (words.length > 0 && words[words.length - 1].isPauseSpace) {
    words.pop();
  }

  const cleanText = words.map((w) => w.text).join('').trim();
  if (closingEndTime === undefined && words.length > 0) {
    closingEndTime = words[words.length - 1].end;
  }

  return {
    cleanText,
    words: words.length > 0 ? words : undefined,
    closingEndTime,
  };
}

/**
 * Parse standard & Enhanced LRC lyrics supporting:
 * - Standard Enhanced LRC `<mm:ss.xx>` / `<mm:ss.xxx>` word-by-word spans + line closing `<t_end>`
 * - Mid-line breath pauses (`<t_end> <t_next>`) preserving natural word spacing
 * - Same-timestamp bilingual translation merging (`<= 50ms`, prefers Enhanced line as primary)
 * - Multiple line timestamps (`[00:12.50][01:24.00]Chorus`)
 * - Empty line end-markers (`[00:32.03]`) for standard line-level LRC
 * - Standard `[offset:+/-ms]` shift tag (`+500` = 500ms earlier -> `t - offset`)
 * - Plain unsynchronized text lyrics fallback
 */
export function parseLyrics(raw?: string | null): ParsedLyrics {
  if (!raw || !raw.trim()) {
    return { synced: false, hasEnhancedWords: false, hasTranslations: false, lines: [] };
  }

  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');

  let offsetSeconds = 0;
  const timedEntries: Array<{
    time: number;
    endTime?: number;
    text: string;
    words?: LyricWord[];
    order: number;
  }> = [];
  const endMarkers: number[] = [];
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
      const { cleanText, words, closingEndTime } = parseEnhancedWords(rawContent, offsetSeconds);
      if (!cleanText) {
        timestamps.forEach((t) => {
          endMarkers.push(Math.max(0, t - offsetSeconds));
        });
        return;
      }
      timestamps.forEach((t, tsIdx) => {
        timedEntries.push({
          time: Math.max(0, t - offsetSeconds),
          endTime: tsIdx === 0 ? closingEndTime : undefined,
          text: cleanText,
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
      hasEnhancedWords: false,
      hasTranslations: false,
      lines: plainLines.map((text, idx) => ({ time: idx, text })),
    };
  }

  timedEntries.sort((a, b) => {
    if (Math.abs(a.time - b.time) < 0.001) {
      return a.order - b.order;
    }
    return a.time - b.time;
  });
  endMarkers.sort((a, b) => a - b);

  // Merge bilingual / translated lines that share the same timestamp (<= 50ms apart)
  const merged: LyricLine[] = [];
  for (const entry of timedEntries) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.time - entry.time) <= 0.05 && entry.text !== prev.text) {
      const prevHasWords = Boolean(prev.words && prev.words.length > 0);
      const entryHasWords = Boolean(entry.words && entry.words.length > 0);

      if (!prevHasWords && entryHasWords) {
        // Translation appeared before the enhanced main line: promote enhanced line to primary
        prev.translation = prev.translation ? `${prev.text} / ${prev.translation}` : prev.text;
        prev.text = entry.text;
        prev.words = entry.words;
        prev.endTime = entry.endTime;
      } else if (!entryHasWords) {
        // Standard case: plain translation line follows primary line
        prev.translation = prev.translation ? `${prev.translation} / ${entry.text}` : entry.text;
      } else {
        // Both lines have their own word-by-word timestamps (e.g. duet): keep as separate line
        merged.push({
          time: entry.time,
          endTime: entry.endTime,
          text: entry.text,
          words: entry.words,
        });
      }
    } else {
      merged.push({
        time: entry.time,
        endTime: entry.endTime,
        text: entry.text,
        words: entry.words,
      });
    }
  }

  // Fill endTime for lines that did not carry an explicit closing `<t_end>`
  let markerCursor = 0;
  let hasEnhancedWords = false;
  let hasTranslations = false;
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    if (cur.translation) {
      hasTranslations = true;
    }
    const nextTime = merged[i + 1]?.time ?? Number.POSITIVE_INFINITY;

    if (cur.words && cur.words.length > 0) {
      hasEnhancedWords = true;
      // If the final word had no closing tag, clamp its end to nextTime when available
      const lastWord = cur.words[cur.words.length - 1];
      if (cur.endTime === undefined) {
        if (Number.isFinite(nextTime) && nextTime > lastWord.start) {
          lastWord.end = Math.min(lastWord.end, nextTime);
        }
        cur.endTime = lastWord.end;
      }
      continue;
    }

    while (markerCursor < endMarkers.length && endMarkers[markerCursor] <= cur.time + 0.15) {
      markerCursor += 1;
    }
    const explicitEnd =
      markerCursor < endMarkers.length && endMarkers[markerCursor] < nextTime
        ? endMarkers[markerCursor]
        : null;

    if (explicitEnd !== null) {
      cur.endTime = Math.max(cur.time + 0.25, explicitEnd);
    } else if (Number.isFinite(nextTime)) {
      cur.endTime = nextTime;
    }
  }

  return { synced: true, hasEnhancedWords, hasTranslations, lines: merged };
}

export function findActiveLyricIndex(lines: LyricLine[], effectiveTime: number): number {
  if (lines.length === 0) return -1;
  // Tiny 30ms lead ensures KaraokeLine mounts right before the first character starts sweeping
  const t = effectiveTime + 0.03;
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
