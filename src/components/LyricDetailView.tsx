import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { resolveAssetUrl } from '../services/tauriBridge';
import type { PlayMode, Track } from '../types/music';
import { formatTime } from '../utils/format';
import { buildKaraokeSegments, type LyricLine, type ParsedLyrics } from '../utils/lrc';
import { CoverImage } from './CoverImage';

interface KaraokeLineProps {
  line: LyricLine;
  currentTime: number;
  trackDuration: number;
}

const KaraokeLine: React.FC<KaraokeLineProps> = ({ line, currentTime, trackDuration }) => {
  const segments = useMemo(
    () => buildKaraokeSegments(line, trackDuration),
    [line, trackDuration],
  );

  return (
    <span className="inline whitespace-pre-wrap">
      {segments.map((seg, idx) => {
        const span = Math.max(0.05, seg.end - seg.start);
        const ratio = Math.max(0, Math.min(1, (currentTime - seg.start) / span));

        if (ratio >= 0.999) {
          return (
            <span
              key={idx}
              style={{
                color: '#fae09e',
                textShadow: '0 0 18px rgba(244, 198, 92, 0.38)',
              }}
            >
              {seg.text}
            </span>
          );
        }

        if (ratio <= 0.001) {
          return (
            <span
              key={idx}
              style={{
                color: 'rgba(240, 228, 212, 0.34)',
              }}
            >
              {seg.text}
            </span>
          );
        }

        const pct = +(ratio * 100).toFixed(1);
        const featherEnd = Math.min(100, +(pct + 10).toFixed(1));
        return (
          <span
            key={idx}
            style={{
              backgroundImage: `linear-gradient(90deg, #fff1c6 0%, #f4c358 ${pct}%, rgba(240, 228, 212, 0.34) ${featherEnd}%, rgba(240, 228, 212, 0.34) 100%)`,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
              WebkitTextFillColor: 'transparent',
              filter: 'drop-shadow(0 0 10px rgba(244, 198, 92, 0.35))',
            }}
          >
            {seg.text}
          </span>
        );
      })}
    </span>
  );
};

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
  const coverUrl = resolveAssetUrl(currentTrack?.coverPath);
  const manualScrollUntilRef = useRef(0);
  const [smoothTime, setSmoothTime] = useState(currentTime);

  // Sync smoothTime immediately on seek / pause / track change
  useEffect(() => {
    setSmoothTime(currentTime);
  }, [currentTime, currentTrack?.id]);

  // 60fps smooth clock solely while full-screen lyric stage is visible and playing
  useEffect(() => {
    if (!isOpen || !isPlaying || !parsedLyrics.synced) return;
    let rafId = 0;
    const tick = () => {
      if (audioRef.current) {
        setSmoothTime(audioRef.current.currentTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, parsedLyrics.synced, audioRef]);

  // Auto-scroll active lyric into center unless user recently scrolled manually
  useEffect(() => {
    if (!isOpen || !parsedLyrics.synced || activeLyricIdx < 0) return;
    if (Date.now() < manualScrollUntilRef.current) return;
    const el = document.getElementById(`lyric-line-${activeLyricIdx}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLyricIdx, isOpen, parsedLyrics.synced]);

  const pauseAutoScroll = () => {
    manualScrollUntilRef.current = Date.now() + 3500;
  };

  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#0b0806] transition-all duration-500 ease-out transform ${
        isOpen
          ? 'translate-y-0 opacity-100'
          : 'translate-y-full opacity-0 pointer-events-none'
      }`}
    >
      {/* 氛围背景 */}
      <div
        className="absolute inset-0 opacity-35 blur-[110px] scale-125 transition-all duration-1000"
        style={{
          background: coverUrl
            ? `url(${coverUrl}) center/cover no-repeat`
            : 'radial-gradient(circle at 30% 35%, #5b3b15, #12281a 60%, #0b0806 100%)',
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#0b0806]/75 via-[#100b08]/72 to-[#090705]/92" />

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
              <div
                className={`absolute -inset-4 rounded-[36px] bg-gradient-to-tr from-[#d49b38]/30 via-[#f4d382]/14 to-[#1b4a2c]/25 blur-2xl transition-opacity duration-700 ${
                  isPlaying ? 'nanmu-aura-playing' : 'opacity-15'
                }`}
              />
              <div
                className={`relative w-full h-full rounded-[28px] overflow-hidden ring-1 ring-[#f4d382]/28 shadow-[0_28px_70px_rgba(0,0,0,0.75)] transition-all duration-700 ${
                  isPlaying ? 'scale-100' : 'scale-[0.94] opacity-80'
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

          {/* 右侧：交互式逐字扫色双语歌词 */}
          <div
            onWheel={pauseAutoScroll}
            onTouchMove={pauseAutoScroll}
            className="flex-1 w-full h-full overflow-y-auto px-2 md:px-6 custom-scrollbar-lyrics mask-linear-fade"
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
              <div className="py-[26vh] space-y-6">
                {!parsedLyrics.synced && (
                  <div className="text-center mb-6">
                    <span className="inline-block px-3 py-1 rounded-full text-[11px] bg-[#d49b38]/12 text-[#d8b36b] border border-[#d49b38]/20">
                      纯文本歌词 · 无时间轴
                    </span>
                  </div>
                )}

                {parsedLyrics.lines.map((line, idx) => {
                  const isActive = parsedLyrics.synced && activeLyricIdx === idx;
                  return (
                    <button
                      key={`${line.time}-${idx}`}
                      id={`lyric-line-${idx}`}
                      type="button"
                      disabled={!parsedLyrics.synced}
                      onClick={() => {
                        if (!parsedLyrics.synced) return;
                        manualScrollUntilRef.current = 0;
                        setSmoothTime(line.time);
                        onSeekLyric(line.time);
                      }}
                      className={`group w-full text-center md:text-left px-4 py-2 rounded-2xl transition-all duration-300 block ${
                        parsedLyrics.synced ? 'cursor-pointer hover:bg-[#d49b38]/8' : 'cursor-default'
                      }`}
                    >
                      <div className="flex items-baseline justify-center md:justify-start gap-3">
                        {parsedLyrics.synced && showLyricTimestamps && (
                          <span
                            className={`hidden md:inline-block w-11 text-[11px] font-mono tabular-nums shrink-0 transition-opacity ${
                              isActive
                                ? 'text-[#f4d382]/90 opacity-100'
                                : 'text-[#8c7b66] opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {formatTime(line.time)}
                          </span>
                        )}
                        <div className="flex-1">
                          <p
                            className={`font-display font-bold leading-snug transition-all duration-300 ${
                              isActive
                                ? 'text-2xl lg:text-[34px] origin-left'
                                : parsedLyrics.synced
                                  ? 'text-lg lg:text-2xl text-[#d6c7b4]/35 group-hover:text-[#f5efe6]/75'
                                  : 'text-lg lg:text-2xl text-[#ece1d2]/80'
                            }`}
                          >
                            {isActive ? (
                              <KaraokeLine
                                line={line}
                                currentTime={smoothTime}
                                trackDuration={duration}
                              />
                            ) : (
                              line.text
                            )}
                          </p>
                          {line.translation && (
                            <p
                              className={`mt-1.5 text-sm md:text-base transition-colors ${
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
                  );
                })}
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
