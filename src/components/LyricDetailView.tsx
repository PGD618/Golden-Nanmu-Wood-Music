import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import logo from '../assets/logo.png';
import { useAmbientCover } from '../hooks/useAmbientCover';
import { resolveAssetUrl } from '../services/tauriBridge';
import type { PlayMode, Track } from '../types/music';
import { formatTime } from '../utils/format';
import { buildKaraokeSegments, type LyricLine, type ParsedLyrics } from '../utils/lrc';
import { CoverImage } from './CoverImage';

const UNSUNG_COLOR = 'rgba(240, 228, 212, 0.34)';
const SUNG_COLOR = '#fae09e';
const SUNG_SHADOW = '0 0 14px rgba(244, 198, 92, 0.36)';

interface KaraokeLineProps {
  line: LyricLine;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  currentTime: number;
  trackDuration: number;
}

/**
 * Zero-React-rerender 60fps Kugou-style karaoke line.
 * Updates ONLY the 1–2 currently sweeping character DOM nodes via refs inside rAF,
 * keeping LyricDetailView completely free of 60fps React reconciliation overhead.
 */
const KaraokeLine: React.FC<KaraokeLineProps> = React.memo(
  ({ line, audioRef, isPlaying, currentTime, trackDuration }) => {
    const segments = useMemo(
      () => buildKaraokeSegments(line, trackDuration),
      [line, trackDuration],
    );
    const spanRefs = useRef<Array<HTMLSpanElement | null>>([]);
    // State cache per character: -1 uninitialized, 0 unsung, 1 sweeping, 2 sung
    const charStateRef = useRef<Int8Array>(new Int8Array(0));

    const paintAtTime = useCallback(
      (t: number) => {
        if (charStateRef.current.length !== segments.length) {
          charStateRef.current = new Int8Array(segments.length).fill(-1);
        }
        const states = charStateRef.current;

        for (let i = 0; i < segments.length; i++) {
          const el = spanRefs.current[i];
          if (!el) continue;

          const seg = segments[i];
          const span = Math.max(0.05, seg.end - seg.start);
          const ratio = (t - seg.start) / span;

          if (ratio >= 0.999) {
            if (states[i] !== 2) {
              el.style.backgroundImage = '';
              el.style.webkitBackgroundClip = '';
              el.style.backgroundClip = '';
              el.style.webkitTextFillColor = '';
              el.style.color = SUNG_COLOR;
              el.style.textShadow = SUNG_SHADOW;
              states[i] = 2;
            }
          } else if (ratio <= 0.001) {
            if (states[i] !== 0) {
              el.style.backgroundImage = '';
              el.style.webkitBackgroundClip = '';
              el.style.backgroundClip = '';
              el.style.webkitTextFillColor = '';
              el.style.textShadow = '';
              el.style.color = UNSUNG_COLOR;
              states[i] = 0;
            }
          } else {
            const pct = +(ratio * 100).toFixed(1);
            const featherEnd = Math.min(100, +(pct + 10).toFixed(1));
            el.style.textShadow = '';
            el.style.color = 'transparent';
            el.style.webkitTextFillColor = 'transparent';
            el.style.webkitBackgroundClip = 'text';
            el.style.backgroundClip = 'text';
            el.style.backgroundImage = `linear-gradient(90deg, #fff1c6 0%, #f4c358 ${pct}%, ${UNSUNG_COLOR} ${featherEnd}%, ${UNSUNG_COLOR} 100%)`;
            states[i] = 1;
          }
        }
      },
      [segments],
    );

    // Paint immediately on mount, seek, or pause
    useEffect(() => {
      charStateRef.current = new Int8Array(segments.length).fill(-1);
      paintAtTime(audioRef.current?.currentTime ?? currentTime);
    }, [segments, currentTime, audioRef, paintAtTime]);

    // 60fps direct DOM sweep while playing (zero React setState!)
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
        {segments.map((seg, idx) => (
          <span
            key={idx}
            ref={(node) => {
              spanRefs.current[idx] = node;
            }}
            style={{ color: UNSUNG_COLOR }}
          >
            {seg.text}
          </span>
        ))}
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
  audioRef: React.RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  currentTime: number;
  trackDuration: number;
  onSelect: (time: number) => void;
}

const LyricRow: React.FC<LyricRowProps> = React.memo(
  ({
    idx,
    line,
    synced,
    isActive,
    showTimestamp,
    audioRef,
    isPlaying,
    currentTime,
    trackDuration,
    onSelect,
  }) => (
    <button
      id={`lyric-line-${idx}`}
      type="button"
      disabled={!synced}
      onClick={() => {
        if (synced) onSelect(line.time);
      }}
      className={`group w-full text-center md:text-left px-4 py-2.5 rounded-2xl transition-colors duration-200 block ${
        synced ? 'cursor-pointer hover:bg-[#d49b38]/8' : 'cursor-default'
      }`}
    >
      <div className="flex items-baseline justify-center md:justify-start gap-3">
        {synced && showTimestamp && (
          <span
            className={`hidden md:inline-block w-11 text-[11px] font-mono tabular-nums shrink-0 transition-opacity duration-200 ${
              isActive
                ? 'text-[#f4d382]/90 opacity-100'
                : 'text-[#8c7b66] opacity-0 group-hover:opacity-100'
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
                ? 'text-[#fae09e]'
                : synced
                  ? 'text-[#d6c7b4]/35 group-hover:text-[#f5efe6]/75'
                  : 'text-[#ece1d2]/80'
            }`}
          >
            {isActive ? (
              <KaraokeLine
                line={line}
                audioRef={audioRef}
                isPlaying={isPlaying}
                currentTime={currentTime}
                trackDuration={trackDuration}
              />
            ) : (
              line.text
            )}
          </p>
          {line.translation && (
            <p
              className={`mt-1.5 text-sm md:text-[15px] transition-colors duration-200 ${
                isActive
                  ? 'text-[#e3bb69]'
                  : 'text-[#a6947e]/35 group-hover:text-[#c7b396]/70'
              }`}
            >
              {line.translation}
            </p>
          )}
        </div>
      </div>
    </button>
  ),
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
  isFavorite: boolean;
  showLyricTimestamps: boolean;
  parsedLyrics: ParsedLyrics;
  activeLyricIdx: number;
  lyricsLoading: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onCyclePlayMode: () => void;
  onSeekStart: () => void;
  onSeekChange: (seconds: number) => void;
  onSeekEnd: () => void;
  onSeekLyric: (seconds: number) => void;
  onToggleFavorite: () => void;
  onOpenQueue: () => void;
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
  isFavorite,
  showLyricTimestamps,
  parsedLyrics,
  activeLyricIdx,
  lyricsLoading,
  onTogglePlay,
  onPrev,
  onNext,
  onCyclePlayMode,
  onSeekStart,
  onSeekChange,
  onSeekEnd,
  onSeekLyric,
  onToggleFavorite,
  onOpenQueue,
}) => {
  // Unmount heavy full-screen DOM when completely closed so main view resizing stays 60fps
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [visible, setVisible] = useState(isOpen);
  const coverUrl = resolveAssetUrl(currentTrack?.coverPath);
  const ambientUrl = useAmbientCover(shouldRender ? coverUrl : undefined);

  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const manualScrollUntilRef = useRef(0);
  const scrollRafRef = useRef(0);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      const id = window.requestAnimationFrame(() => setVisible(true));
      return () => window.cancelAnimationFrame(id);
    }
    setVisible(false);
    const timer = window.setTimeout(() => setShouldRender(false), 320);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  const stopScrollAnim = useCallback(() => {
    if (scrollRafRef.current) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = 0;
    }
  }, []);

  // Interruptible cubic-ease-out scrollTop animator (far smoother than WebKitGTK scrollIntoView)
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
        // Cubic ease-out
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

  // Snap to active line right when opening detail view
  useEffect(() => {
    if (!visible || !parsedLyrics.synced || activeLyricIdx < 0) return;
    const id = window.requestAnimationFrame(() => scrollToActiveLine(activeLyricIdx, true));
    return () => window.cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentTrack?.id]);

  // Smoothly scroll when active lyric line advances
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
      onSeekLyric(time);
    },
    [onSeekLyric],
  );

  if (!shouldRender) return null;

  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#0b0806] transition-[transform,opacity] duration-300 ease-out will-change-transform ${
        visible
          ? 'translate-y-0 opacity-100'
          : 'translate-y-8 opacity-0 pointer-events-none'
      }`}
    >
      {/* 离屏预模糊氛围底图（零实时 CSS blur 滤镜开销） */}
      {ambientUrl ? (
        <img
          src={ambientUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-60 pointer-events-none select-none"
        />
      ) : (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse 75% 65% at 28% 35%, rgba(92, 59, 20, 0.45), rgba(18, 40, 26, 0.35) 55%, #0b0806 100%)',
          }}
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0b0806]/68 via-[#100b08]/65 to-[#090705]/90 pointer-events-none" />

      <div className="relative h-full w-full flex flex-col px-8 md:px-14 py-7 max-w-[1520px] mx-auto">
        {/* 顶栏 */}
        <header className="flex items-center justify-between shrink-0 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl overflow-hidden ring-1 ring-[#f4d382]/35 bg-[#152e1d]">
              <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
            </div>
            <div>
              <span className="font-display text-base font-bold text-[#fae4a5] tracking-widest">
                金丝楠音乐
              </span>
              {currentTrack && (
                <p className="text-[11px] text-[#9e8d77]">
                  {currentTrack.album} · {currentTrack.format}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onOpenQueue}
              title="播放队列"
              className="p-2.5 rounded-full bg-white/5 hover:bg-[#d49b38]/15 border border-[#d49b38]/15 text-[#d4c4b0] hover:text-[#fae4a5] transition-colors cursor-pointer"
            >
              <ListMusic size={18} />
            </button>
            <button
              onClick={onClose}
              title="收起全屏歌词 (Esc)"
              className="p-2.5 rounded-full bg-white/5 hover:bg-white/12 border border-white/10 text-[#f5efe6] transition-colors cursor-pointer"
            >
              <ChevronDown size={22} />
            </button>
          </div>
        </header>

        {/* 中间主舞台 */}
        <div className="flex-1 flex flex-col md:flex-row items-center gap-8 lg:gap-16 min-h-0 overflow-hidden">
          {/* 左侧：黑金封面展示 */}
          <div className="w-full max-w-[280px] md:w-[300px] lg:w-[380px] lg:max-w-[380px] shrink-0 flex flex-col items-center md:items-start">
            <div className="relative w-full aspect-square">
              {/* 纯渐变氛围光环（替代高开销 blur-2xl） */}
              <div
                className={`absolute -inset-8 rounded-full pointer-events-none transition-opacity duration-500 ${
                  isPlaying ? 'opacity-100' : 'opacity-25'
                }`}
                style={{
                  background:
                    'radial-gradient(circle, rgba(212,155,56,0.22) 0%, rgba(27,74,44,0.12) 48%, transparent 72%)',
                }}
              />
              <div
                className={`relative w-full h-full rounded-[28px] overflow-hidden ring-1 ring-[#f4d382]/28 shadow-[0_24px_56px_rgba(0,0,0,0.72)] transition-[transform,opacity] duration-500 ${
                  isPlaying ? 'scale-100 opacity-100' : 'scale-[0.95] opacity-85'
                }`}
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
              <div className="flex items-center justify-center md:justify-between gap-3">
                <h2 className="font-display text-2xl lg:text-3xl font-bold text-[#f5efe6] truncate">
                  {currentTrack?.name || '未选择曲目'}
                </h2>
                {currentTrack && (
                  <button
                    onClick={onToggleFavorite}
                    title={isFavorite ? '取消喜欢' : '加入我喜欢的'}
                    className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
                      isFavorite
                        ? 'text-rose-400 bg-rose-500/15'
                        : 'text-[#9e8d77] hover:text-rose-300 hover:bg-white/8'
                    }`}
                  >
                    <Heart size={20} fill={isFavorite ? 'currentColor' : 'none'} />
                  </button>
                )}
              </div>
              <p className="text-base text-[#e0b25a] mt-1.5 truncate">
                {currentTrack?.artist || '等待播放'}
              </p>
              {currentTrack?.album && (
                <p className="text-xs text-[#8f7e69] mt-1 truncate">
                  专辑 · {currentTrack.album}
                </p>
              )}
            </div>
          </div>

          {/* 右侧：丝滑滚屏 + 零重渲染 60fps 逐字金丝高光歌词 */}
          <div
            ref={lyricsContainerRef}
            onWheel={pauseAutoScroll}
            onTouchMove={pauseAutoScroll}
            className="flex-1 w-full h-full overflow-y-auto px-2 md:px-6 custom-scrollbar-lyrics mask-linear-fade will-change-scroll"
          >
            {lyricsLoading ? (
              <div className="h-full flex items-center justify-center text-[#9c8b76] text-base tracking-wider">
                正在读取歌词...
              </div>
            ) : parsedLyrics.lines.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center gap-2">
                <p className="font-display text-2xl text-[#f5efe6]/30 tracking-widest">
                  暂无歌词
                </p>
                <p className="text-xs text-[#8c7b66]/70">
                  支持音频内嵌歌词，或将同名 .lrc 歌词文件置于歌曲同目录
                </p>
              </div>
            ) : (
              <div className="py-[26vh] space-y-5">
                {!parsedLyrics.synced && (
                  <div className="text-center mb-6">
                    <span className="inline-block px-3 py-1 rounded-full text-[11px] bg-[#d49b38]/12 text-[#d8b36b] border border-[#d49b38]/20">
                      纯文本歌词 · 无时间轴
                    </span>
                  </div>
                )}

                {parsedLyrics.lines.map((line, idx) => (
                  <LyricRow
                    key={`${line.time}-${idx}`}
                    idx={idx}
                    line={line}
                    synced={parsedLyrics.synced}
                    isActive={parsedLyrics.synced && activeLyricIdx === idx}
                    showTimestamp={showLyricTimestamps}
                    audioRef={audioRef}
                    isPlaying={isPlaying}
                    currentTime={currentTime}
                    trackDuration={duration}
                    onSelect={handleSelectLyric}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 底部播控条 */}
        <footer className="mt-6 pt-4 shrink-0 space-y-5">
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-[#a6947e]">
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
              onPointerUp={onSeekEnd}
              onMouseUp={onSeekEnd}
              onChange={(e) => onSeekChange(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, #e5b755 0%, #f4d382 ${progressPercent}%, rgba(244,211,130,0.16) ${progressPercent}%)`,
              }}
              className="flex-1 h-1.5 nanmu-slider disabled:opacity-40"
            />
            <span className="w-12">{formatTime(duration)}</span>
          </div>

          <div className="flex items-center justify-center gap-10">
            <button
              onClick={onCyclePlayMode}
              className={`p-2 rounded-xl transition-colors cursor-pointer ${
                playMode === 'sequence'
                  ? 'text-[#9c8b76] hover:text-[#f5efe6]'
                  : 'text-[#f4d382] bg-[#d49b38]/14'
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
              onClick={onPrev}
              className="p-2 text-[#d6c7b4] hover:text-[#fae4a5] transition-colors cursor-pointer"
            >
              <SkipBack size={28} />
            </button>

            <button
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
              onClick={onNext}
              className="p-2 text-[#d6c7b4] hover:text-[#fae4a5] transition-colors cursor-pointer"
            >
              <SkipForward size={28} />
            </button>

            <button
              onClick={onToggleFavorite}
              disabled={!currentTrack}
              className={`p-2 rounded-xl transition-colors cursor-pointer disabled:opacity-35 ${
                isFavorite
                  ? 'text-rose-400 bg-rose-500/15'
                  : 'text-[#9c8b76] hover:text-rose-300'
              }`}
            >
              <Heart size={20} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
