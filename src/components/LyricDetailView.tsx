import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react';
import logo from '../assets/logo.png';
import { useAmbientCover } from '../hooks/useAmbientCover';
import { resolveAssetUrl } from '../services/tauriBridge';
import type { PlayMode, ThemeMode, Track } from '../types/music';
import { formatAudioBadge, formatTime } from '../utils/format';
import {
  findActiveLyricIndex,
  type LyricLine,
  type LyricWord,
  type ParsedLyrics,
} from '../utils/lrc';
import { CoverImage, CoverRevisionContext } from './CoverImage';

const KARAOKE_PALETTES: Record<
  ThemeMode,
  { unsung: string; sung: string; sweepStart: string; sweepMid: string; shadow: string }
> = {
  dark: {
    unsung: 'rgba(240, 228, 212, 0.34)',
    sung: '#fae09e',
    sweepStart: '#fff1c6',
    sweepMid: '#f4c358',
    shadow: '0 0 14px rgba(244, 198, 92, 0.36)',
  },
  light: {
    unsung: 'rgba(44, 31, 20, 0.28)',
    sung: '#9c5f0b',
    sweepStart: '#7f4b06',
    sweepMid: '#c7831b',
    shadow: '0 2px 12px rgba(184, 123, 27, 0.22)',
  },
};

interface KaraokeLineProps {
  words: LyricWord[];
  audioRef: React.RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  pausedTime?: number;
  lyricOffsetMs: number;
  theme: ThemeMode;
}

/**
 * Zero-React-rerender 60fps Enhanced LRC karaoke sweep.
 * Strictly driven by official `<mm:ss.xx>` WordSpan `[start, end]` bounds.
 */
const KaraokeLine: React.FC<KaraokeLineProps> = React.memo(
  ({ words, audioRef, isPlaying, pausedTime, lyricOffsetMs, theme }) => {
    const spanRefs = useRef<Array<HTMLSpanElement | null>>([]);
    const spanStateRef = useRef<Int8Array>(new Int8Array(0));
    const offsetSecRef = useRef(lyricOffsetMs / 1000);
    offsetSecRef.current = lyricOffsetMs / 1000;
    const pausedTimeRef = useRef(pausedTime);
    pausedTimeRef.current = pausedTime;
    const palette = KARAOKE_PALETTES[theme];

    const paintAtTime = useCallback(
      (rawAudioTime: number) => {
        const t = rawAudioTime + offsetSecRef.current;
        if (spanStateRef.current.length !== words.length) {
          spanStateRef.current = new Int8Array(words.length).fill(-1);
        }
        const states = spanStateRef.current;

        for (let i = 0; i < words.length; i++) {
          const seg = words[i];
          if (seg.isPauseSpace) continue;

          const el = spanRefs.current[i];
          if (!el) continue;

          const span = seg.end - seg.start;
          const ratio = span <= 0.001 ? (t >= seg.start ? 1 : 0) : (t - seg.start) / span;

          if (ratio >= 0.999) {
            if (states[i] !== 2) {
              el.style.backgroundImage = '';
              el.style.webkitBackgroundClip = '';
              el.style.backgroundClip = '';
              el.style.webkitTextFillColor = '';
              el.style.color = palette.sung;
              el.style.textShadow = palette.shadow;
              states[i] = 2;
            }
          } else if (ratio <= 0.001) {
            if (states[i] !== 0) {
              el.style.backgroundImage = '';
              el.style.webkitBackgroundClip = '';
              el.style.backgroundClip = '';
              el.style.webkitTextFillColor = '';
              el.style.textShadow = '';
              el.style.color = palette.unsung;
              states[i] = 0;
            }
          } else {
            const pct = +(ratio * 100).toFixed(1);
            const featherEnd = Math.min(100, +(pct + 8).toFixed(1));
            el.style.textShadow = '';
            el.style.color = 'transparent';
            el.style.webkitTextFillColor = 'transparent';
            el.style.webkitBackgroundClip = 'text';
            el.style.backgroundClip = 'text';
            el.style.backgroundImage = `linear-gradient(90deg, ${palette.sweepStart} 0%, ${palette.sweepMid} ${pct}%, ${palette.unsung} ${featherEnd}%, ${palette.unsung} 100%)`;
            states[i] = 1;
          }
        }
      },
      [words, palette],
    );

    // Reset span state cache and repaint synchronously ONLY when words, offset, or theme change
    useEffect(() => {
      spanStateRef.current = new Int8Array(words.length).fill(-1);
      paintAtTime(audioRef.current?.currentTime ?? pausedTimeRef.current ?? 0);
    }, [words, lyricOffsetMs, theme, audioRef, paintAtTime]);

    // Repaint synchronously while paused (e.g. scrubbing the progress bar when paused)
    useEffect(() => {
      if (!isPlaying && pausedTime !== undefined) {
        paintAtTime(pausedTime);
      }
    }, [isPlaying, pausedTime, paintAtTime]);

    // Repaint immediately after any audio seek (slider commit, lyric click, MediaSession seek)
    useEffect(() => {
      const audio = audioRef.current;
      if (!audio) return;
      const onSeeked = () => {
        paintAtTime(audio.currentTime);
      };
      audio.addEventListener('seeked', onSeeked);
      return () => {
        audio.removeEventListener('seeked', onSeeked);
      };
    }, [audioRef, paintAtTime]);

    useEffect(() => {
      if (!isPlaying) return;
      let rafId = 0;
      const tick = () => {
        if (audioRef.current) {
          paintAtTime(audioRef.current.currentTime);
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
      return () => window.cancelAnimationFrame(rafId);
    }, [isPlaying, audioRef, paintAtTime]);

    return (
      <span className="inline whitespace-pre-wrap">
        {words.map((seg, idx) =>
          seg.isPauseSpace ? (
            <span key={idx}>{seg.text}</span>
          ) : (
            <span
              key={idx}
              ref={(node) => {
                spanRefs.current[idx] = node;
              }}
              style={{ color: palette.unsung }}
            >
              {seg.text}
            </span>
          ),
        )}
      </span>
    );
  },
);

interface LyricRowProps {
  idx: number;
  line: LyricLine;
  synced: boolean;
  isActive: boolean;
  showTimestamp: boolean;
  showTranslation: boolean;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  pausedTime?: number;
  lyricOffsetMs: number;
  theme: ThemeMode;
  onSelect: (time: number) => void;
}

const LyricRow: React.FC<LyricRowProps> = React.memo(
  ({
    idx,
    line,
    synced,
    isActive,
    showTimestamp,
    showTranslation,
    audioRef,
    isPlaying,
    pausedTime,
    lyricOffsetMs,
    theme,
    onSelect,
  }) => {
    const hasWordSpans = Boolean(line.words && line.words.length > 0);
    return (
      <button
        id={`lyric-line-${idx}`}
        type="button"
        disabled={!synced}
        onClick={() => {
          if (synced) onSelect(line.time);
        }}
        className={`group w-full text-center md:text-left px-4 py-2.5 rounded-2xl transition-colors duration-200 block ${
          synced ? 'cursor-pointer hover:bg-[var(--accent-soft)]' : 'cursor-default'
        }`}
      >
        <div className="flex items-baseline justify-center md:justify-start gap-3">
          {synced && showTimestamp && (
            <span
              className={`hidden md:inline-block w-11 text-[11px] font-mono tabular-nums shrink-0 transition-opacity duration-200 ${
                isActive
                  ? 'text-[var(--accent-light)] opacity-100'
                  : 'text-[var(--text-muted)] opacity-0 group-hover:opacity-100'
              }`}
            >
              {formatTime(line.time)}
            </span>
          )}
          <div
            className={`flex-1 origin-center md:origin-left transition-transform duration-300 ease-out ${
              isActive ? 'scale-[1.09]' : 'scale-100'
            }`}
          >
            <p
              className={`font-display font-bold leading-snug text-[21px] lg:text-[26px] transition-colors duration-200 ${
                isActive
                  ? 'text-[var(--lyric-sung)]'
                  : synced
                    ? 'text-[var(--lyric-inactive)] group-hover:text-[var(--lyric-inactive-hover)]'
                    : 'text-[var(--lyric-plain)]'
              }`}
              style={
                isActive && !hasWordSpans
                  ? { textShadow: 'var(--lyric-sung-shadow)' }
                  : undefined
              }
            >
              {isActive && hasWordSpans ? (
                <KaraokeLine
                  words={line.words!}
                  audioRef={audioRef}
                  isPlaying={isPlaying}
                  pausedTime={pausedTime}
                  lyricOffsetMs={lyricOffsetMs}
                  theme={theme}
                />
              ) : (
                line.text
              )}
            </p>
            {showTranslation && line.translation && (
              <p
                className={`mt-1.5 text-sm md:text-[15px] transition-colors duration-200 ${
                  isActive
                    ? 'text-[var(--lyric-trans-active)]'
                    : 'text-[var(--lyric-trans-inactive)]'
                }`}
              >
                {line.translation}
              </p>
            )}
          </div>
        </div>
      </button>
    );
  },
);

interface LyricDetailViewProps {
  isOpen: boolean;
  onClose: () => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  currentTrack: Track | null;
  isPlaying: boolean;
  playMode: PlayMode;
  currentTime: number;
  duration: number;
  progressPercent: number;
  theme: ThemeMode;
  showLyricTimestamps: boolean;
  showLyricTranslation: boolean;
  onToggleLyricTranslation: () => void;
  lyricOffsetMs: number;
  onChangeLyricOffsetMs: (nextMs: number) => void;
  parsedLyrics: ParsedLyrics;
  activeLyricIdx: number;
  lyricsLoading: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onCyclePlayMode: () => void;
  onSeekStart: () => void;
  onSeekChange: (seconds: number) => void;
  onSeekEnd: (seconds?: number) => void;
  onSeekLyric: (seconds: number) => void;
  onOpenQueue: () => void;
}

function formatOffsetLabel(ms: number): string {
  if (ms === 0) return '0 ms';
  return `${ms > 0 ? '+' : ''}${ms} ms`;
}

export const LyricDetailView: React.FC<LyricDetailViewProps> = ({
  isOpen,
  onClose,
  audioRef,
  currentTrack,
  isPlaying,
  playMode,
  currentTime,
  duration,
  progressPercent,
  theme,
  showLyricTimestamps,
  showLyricTranslation,
  onToggleLyricTranslation,
  lyricOffsetMs,
  onChangeLyricOffsetMs,
  parsedLyrics,
  activeLyricIdx: fallbackActiveIdx,
  lyricsLoading,
  onTogglePlay,
  onPrev,
  onNext,
  onCyclePlayMode,
  onSeekStart,
  onSeekChange,
  onSeekEnd,
  onSeekLyric,
  onOpenQueue,
}) => {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [visible, setVisible] = useState(isOpen);
  const [isOffsetOpen, setIsOffsetOpen] = useState(false);
  const [activeLyricIdx, setActiveLyricIdx] = useState(fallbackActiveIdx);

  const coverRevision = useContext(CoverRevisionContext);
  const coverUrl = resolveAssetUrl(currentTrack?.coverPath, coverRevision);
  const ambientUrl = useAmbientCover(shouldRender ? coverUrl : undefined);
  const badge = currentTrack ? formatAudioBadge(currentTrack) : null;

  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const offsetPanelRef = useRef<HTMLDivElement | null>(null);
  const manualScrollUntilRef = useRef(0);
  const scrollRafRef = useRef(0);

  useEffect(() => {
    setActiveLyricIdx(fallbackActiveIdx);
  }, [fallbackActiveIdx]);

  useEffect(() => {
    if (!isOpen || !isPlaying || !parsedLyrics.synced || parsedLyrics.lines.length === 0) return;
    let rafId = 0;
    const offsetSec = lyricOffsetMs / 1000;
    const lines = parsedLyrics.lines;

    const watchLine = () => {
      const audio = audioRef.current;
      if (audio) {
        const nextIdx = findActiveLyricIndex(lines, audio.currentTime + offsetSec);
        setActiveLyricIdx((prev) => (prev === nextIdx ? prev : nextIdx));
      }
      rafId = window.requestAnimationFrame(watchLine);
    };

    rafId = window.requestAnimationFrame(watchLine);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, parsedLyrics, lyricOffsetMs, audioRef]);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      const id = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(id);
    }
    setVisible(false);
    setIsOffsetOpen(false);
    const timer = window.setTimeout(() => setShouldRender(false), 320);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOffsetOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (offsetPanelRef.current && !offsetPanelRef.current.contains(e.target as Node)) {
        setIsOffsetOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isOffsetOpen]);

  const stopScrollAnim = useCallback(() => {
    if (scrollRafRef.current) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = 0;
    }
  }, []);

  const scrollToActiveLine = useCallback(
    (idx: number, instant = false) => {
      const container = lyricsContainerRef.current;
      if (!container || idx < 0) return;
      const targetEl = document.getElementById(`lyric-line-${idx}`);
      if (!targetEl) return;

      stopScrollAnim();

      const containerRect = container.getBoundingClientRect();
      const elRect = targetEl.getBoundingClientRect();
      const rawTarget =
        container.scrollTop +
        (elRect.top - containerRect.top) -
        container.clientHeight * 0.44 +
        elRect.height * 0.5;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const targetTop = Math.max(0, Math.min(maxScroll, rawTarget));

      if (instant || Math.abs(targetTop - container.scrollTop) < 2) {
        container.scrollTop = targetTop;
        return;
      }

      const startTop = container.scrollTop;
      const delta = targetTop - startTop;
      const startTs = performance.now();
      const animDuration = 420;

      const step = (now: number) => {
        const elapsed = now - startTs;
        const p = Math.min(1, elapsed / animDuration);
        const eased = 1 - Math.pow(1 - p, 3);
        container.scrollTop = startTop + delta * eased;
        if (p < 1) {
          scrollRafRef.current = window.requestAnimationFrame(step);
        } else {
          scrollRafRef.current = 0;
        }
      };

      scrollRafRef.current = window.requestAnimationFrame(step);
    },
    [stopScrollAnim],
  );

  useEffect(() => {
    if (!visible || !parsedLyrics.synced || activeLyricIdx < 0) return;
    const id = window.requestAnimationFrame(() => scrollToActiveLine(activeLyricIdx, true));
    return () => window.cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentTrack?.id]);

  useEffect(() => {
    if (!visible || !parsedLyrics.synced || activeLyricIdx < 0) return;
    if (Date.now() < manualScrollUntilRef.current) return;
    scrollToActiveLine(activeLyricIdx, false);
  }, [activeLyricIdx, visible, parsedLyrics.synced, scrollToActiveLine]);

  useEffect(() => stopScrollAnim, [stopScrollAnim]);

  const pauseAutoScroll = useCallback(() => {
    stopScrollAnim();
    manualScrollUntilRef.current = Date.now() + 3500;
  }, [stopScrollAnim]);

  const handleSelectLyric = useCallback(
    (time: number) => {
      manualScrollUntilRef.current = 0;
      const targetAudioSec = Math.max(0, time - lyricOffsetMs / 1000);
      onSeekLyric(targetAudioSec);
    },
    [lyricOffsetMs, onSeekLyric],
  );

  if (!shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] bg-[var(--lyric-stage-bg)] transition-[transform,opacity] duration-300 ease-out will-change-transform ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-8 opacity-0 pointer-events-none'
      }`}
    >
      {/* 离屏预模糊氛围底图 */}
      {ambientUrl ? (
        <img
          src={ambientUrl}
          alt=""
          aria-hidden="true"
          style={{ opacity: 'var(--lyric-ambient-opacity)' }}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
        />
      ) : (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              theme === 'light'
                ? 'radial-gradient(ellipse 75% 65% at 28% 35%, rgba(212, 155, 56, 0.2), rgba(45, 106, 79, 0.08) 55%, #f5efe2 100%)'
                : 'radial-gradient(ellipse 75% 65% at 28% 35%, rgba(92, 59, 20, 0.45), rgba(18, 40, 26, 0.35) 55%, #0b0806 100%)',
          }}
        />
      )}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'var(--lyric-veil)' }}
      />

      <div className="relative h-full w-full flex flex-col px-8 md:px-14 py-7 max-w-[1520px] mx-auto">
        {/* 顶栏 */}
        <header className="flex items-center justify-between shrink-0 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl overflow-hidden ring-1 ring-[var(--border-strong)] bg-[#152e1d]">
              <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
            </div>
            <div>
              <span className="font-display text-base font-bold text-[var(--accent-bright)] tracking-widest">
                金丝楠音乐
              </span>
              {currentTrack && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  {currentTrack.album} ·{' '}
                  {badge?.specText ? `${badge.primary} ${badge.specText}` : currentTrack.format}
                  {parsedLyrics.hasEnhancedWords ? ' · 逐字歌词' : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {parsedLyrics.hasTranslations && (
              <button
                type="button"
                onClick={onToggleLyricTranslation}
                title={showLyricTranslation ? '隐藏中文翻译' : '显示中文翻译'}
                className={`px-3 py-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                  showLyricTranslation
                    ? 'bg-[var(--accent-soft-strong)] border-[var(--border-strong)] text-[var(--accent-bright)]'
                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                译
              </button>
            )}

            <div ref={offsetPanelRef} className="relative">
              <button
                type="button"
                onClick={() => setIsOffsetOpen((v) => !v)}
                title="歌词时钟偏移微调（适配蓝牙/音频缓冲延迟）"
                className={`flex items-center gap-1.5 px-3 py-2 rounded-full border text-xs transition-colors cursor-pointer ${
                  isOffsetOpen || lyricOffsetMs !== 0
                    ? 'bg-[var(--accent-soft-strong)] border-[var(--border-strong)] text-[var(--accent-bright)]'
                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-bright)]'
                }`}
              >
                <SlidersHorizontal size={14} />
                {lyricOffsetMs !== 0 && (
                  <span className="font-mono tabular-nums text-[11px]">
                    {formatOffsetLabel(lyricOffsetMs)}
                  </span>
                )}
              </button>

              {isOffsetOpen && (
                <div className="absolute right-0 mt-2 w-72 p-4 rounded-2xl nanmu-panel z-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--accent-bright)]">
                      歌词延迟校准
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeLyricOffsetMs(0)}
                      disabled={lyricOffsetMs === 0}
                      className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-bright)] disabled:opacity-35 cursor-pointer"
                    >
                      <RotateCcw size={11} />
                      重置
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => onChangeLyricOffsetMs(lyricOffsetMs - 200)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[11px] font-mono text-[var(--text-secondary)] cursor-pointer"
                    >
                      -200
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLyricOffsetMs(lyricOffsetMs - 50)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[11px] font-mono text-[var(--text-secondary)] cursor-pointer"
                    >
                      -50
                    </button>
                    <span className="flex-1 text-center text-xs font-mono tabular-nums font-semibold text-[var(--accent-bright)]">
                      {formatOffsetLabel(lyricOffsetMs)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeLyricOffsetMs(lyricOffsetMs + 50)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[11px] font-mono text-[var(--text-secondary)] cursor-pointer"
                    >
                      +50
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLyricOffsetMs(lyricOffsetMs + 200)}
                      className="px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-[11px] font-mono text-[var(--text-secondary)] cursor-pointer"
                    >
                      +200
                    </button>
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    正值使歌词提前、负值使歌词延后，用于补偿蓝牙耳机或系统音频缓冲延迟。
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenQueue}
              title="播放队列"
              className="p-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <ListMusic size={18} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="收起全屏歌词 (Esc)"
              className="p-2.5 rounded-full bg-[var(--bg-subtle)] hover:bg-[var(--bg-subtle-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <ChevronDown size={22} />
            </button>
          </div>
        </header>

        {/* 中间主舞台 */}
        <div className="flex-1 flex flex-col md:flex-row items-center gap-8 lg:gap-16 min-h-0">
          <div className="w-full max-w-[280px] md:w-[300px] lg:w-[380px] lg:max-w-[380px] shrink-0 flex flex-col items-center md:items-start">
            <div className="relative w-full aspect-square">
              <div
                className={`absolute -inset-6 rounded-full pointer-events-none transition-opacity duration-500 ${
                  isPlaying ? 'opacity-100' : 'opacity-25'
                }`}
                style={{
                  background:
                    theme === 'light'
                      ? 'radial-gradient(circle, rgba(196,139,40,0.18) 0%, transparent 68%)'
                      : 'radial-gradient(circle, rgba(212,155,56,0.22) 0%, rgba(27,74,44,0.1) 48%, transparent 72%)',
                }}
              />
              <div
                className={`relative w-full h-full rounded-[28px] overflow-hidden ring-1 ring-[var(--border-medium)] transition-[transform,opacity] duration-500 ${
                  theme === 'light'
                    ? 'shadow-[0_18px_40px_rgba(68,45,16,0.18)]'
                    : 'shadow-[0_24px_56px_rgba(0,0,0,0.68)]'
                } ${isPlaying ? 'scale-100 opacity-100' : 'scale-[0.95] opacity-85'}`}
              >
                <CoverImage
                  coverPath={currentTrack?.coverPath}
                  alt={currentTrack?.name || ''}
                  lazy={false}
                  fallbackClassName="w-full h-full bg-gradient-to-br from-[#201710] via-[#130e0a] to-[#13291b] flex items-center justify-center"
                  logoClassName="w-32 h-32 object-contain opacity-30"
                />
              </div>
            </div>

            <div className="w-full mt-7 text-center md:text-left">
              <h2 className="font-display text-2xl lg:text-3xl font-bold text-[var(--text-primary)] truncate">
                {currentTrack?.name || '未选择曲目'}
              </h2>
              <p className="text-base text-[var(--accent-light)] mt-1.5 truncate">
                {currentTrack?.artist || '等待播放'}
              </p>
              {currentTrack?.album && (
                <p className="text-xs text-[var(--text-muted)] mt-1 truncate">
                  专辑 · {currentTrack.album}
                </p>
              )}
            </div>
          </div>

          {/* 右侧歌词区 */}
          <div
            ref={lyricsContainerRef}
            onWheel={pauseAutoScroll}
            onTouchMove={pauseAutoScroll}
            className="flex-1 w-full h-full overflow-y-auto px-2 md:px-6 custom-scrollbar-lyrics mask-linear-fade will-change-scroll"
          >
            {lyricsLoading ? (
              <div className="h-full flex items-center justify-center text-[var(--text-muted)] text-base tracking-wider">
                正在读取歌词...
              </div>
            ) : parsedLyrics.lines.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center gap-2">
                <p className="font-display text-2xl text-[var(--text-faint)] tracking-widest">
                  暂无歌词
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  支持音频内嵌歌词，或将同名 .lrc 歌词文件置于歌曲同目录
                </p>
              </div>
            ) : (
              <div className="py-[26vh] space-y-5">
                {!parsedLyrics.synced && (
                  <div className="text-center mb-6">
                    <span className="inline-block px-3 py-1 rounded-full text-[11px] bg-[var(--accent-soft)] text-[var(--accent-bright)] border border-[var(--border-subtle)]">
                      纯文本歌词 · 无时间轴
                    </span>
                  </div>
                )}

                {parsedLyrics.lines.map((line, idx) => {
                  const rowActive = parsedLyrics.synced && activeLyricIdx === idx;
                  return (
                    <LyricRow
                      key={`${line.time}-${idx}`}
                      idx={idx}
                      line={line}
                      synced={parsedLyrics.synced}
                      isActive={rowActive}
                      showTimestamp={showLyricTimestamps}
                      showTranslation={showLyricTranslation}
                      audioRef={audioRef}
                      isPlaying={rowActive ? isPlaying : false}
                      pausedTime={rowActive && !isPlaying ? currentTime : undefined}
                      lyricOffsetMs={lyricOffsetMs}
                      theme={theme}
                      onSelect={handleSelectLyric}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 底部播控条 */}
        <footer className="mt-6 pt-4 shrink-0 space-y-5">
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-[var(--text-muted)]">
            <span className="w-12 text-right">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.1}
              value={duration > 0 ? Math.min(currentTime, duration) : 0}
              disabled={!currentTrack}
              onPointerDown={onSeekStart}
              onMouseDown={onSeekStart}
              onPointerUp={(e) => onSeekEnd(parseFloat(e.currentTarget.value))}
              onMouseUp={(e) => onSeekEnd(parseFloat(e.currentTarget.value))}
              onChange={(e) => onSeekChange(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--slider-fill-start) 0%, var(--slider-fill-end) ${progressPercent}%, var(--slider-track) ${progressPercent}%)`,
              }}
              className="flex-1 h-1.5 nanmu-slider disabled:opacity-40"
            />
            <span className="w-12">{formatTime(duration)}</span>
          </div>

          <div className="flex items-center justify-center gap-10">
            <button
              type="button"
              onClick={onCyclePlayMode}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                playMode === 'sequence'
                  ? 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  : 'text-[var(--accent-bright)] bg-[var(--accent-soft)]'
              }`}
            >
              {playMode === 'shuffle' ? (
                <Shuffle size={20} />
              ) : playMode === 'loop' ? (
                <Repeat1 size={20} />
              ) : (
                <Repeat size={20} />
              )}
            </button>

            <button
              type="button"
              onClick={onPrev}
              className="p-2 text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <SkipBack size={28} />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              className="w-16 h-16 rounded-full nanmu-gold-btn flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              {isPlaying ? (
                <Pause size={30} fill="currentColor" />
              ) : (
                <Play size={30} fill="currentColor" className="ml-1" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              className="p-2 text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <SkipForward size={28} />
            </button>

            <button
              type="button"
              onClick={onOpenQueue}
              title="播放队列"
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <ListMusic size={20} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
