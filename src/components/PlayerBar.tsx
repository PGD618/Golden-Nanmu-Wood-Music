import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  ChevronUp,
  FolderOpen,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isTauriRuntime, revealInFileManager } from '../services/tauriBridge';
import type { PlayMode, Track } from '../types/music';
import {
  formatAudioBadge,
  formatBytes,
  formatChannels,
  formatSampleRate,
  formatTime,
} from '../utils/format';
import { CoverImage } from './CoverImage';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  playMode: PlayMode;
  currentTime: number;
  duration: number;
  progressPercent: number;
  volume: number;
  muted: boolean;
  queueCount: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onCyclePlayMode: () => void;
  onSeekStart: () => void;
  onSeekChange: (seconds: number) => void;
  onSeekEnd: (seconds?: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onOpenDetail: () => void;
  onOpenQueue: () => void;
  onNotify: (text: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const MODE_META: Record<PlayMode, { label: string }> = {
  sequence: { label: '列表循环' },
  shuffle: { label: '随机播放' },
  loop: { label: '单曲循环' },
};

export const PlayerBar: React.FC<PlayerBarProps> = ({
  currentTrack,
  isPlaying,
  playMode,
  currentTime,
  duration,
  progressPercent,
  volume,
  muted,
  queueCount,
  onTogglePlay,
  onPrev,
  onNext,
  onCyclePlayMode,
  onSeekStart,
  onSeekChange,
  onSeekEnd,
  onVolumeChange,
  onToggleMute,
  onOpenDetail,
  onOpenQueue,
  onNotify,
}) => {
  const [isSpecOpen, setIsSpecOpen] = useState(false);
  const specRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIsSpecOpen(false);
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!isSpecOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (specRef.current && !specRef.current.contains(e.target as Node)) {
        setIsSpecOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSpecOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isSpecOpen]);

  const effectiveVolume = muted ? 0 : volume;
  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;
  const badge = currentTrack ? formatAudioBadge(currentTrack) : null;

  const handleRevealFile = async () => {
    if (!currentTrack) return;
    if (!isTauriRuntime()) {
      onNotify('浏览器预览模式不支持打开本地文件管理器', 'info');
      return;
    }
    try {
      await revealInFileManager(currentTrack.path);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : '无法在文件管理器中打开该文件',
        'error',
      );
    }
  };

  return (
    <footer className="px-6 pb-5 pt-2 shrink-0 z-30">
      <div className="h-[88px] nanmu-dock rounded-[24px] px-4 lg:px-5 flex items-center gap-3 lg:gap-4">
        {/* 左侧：封面与曲目信息 */}
        <div className="flex items-center gap-3 w-[24%] min-w-[148px] max-w-[260px]">
          <button
            type="button"
            onClick={onOpenDetail}
            title="展开全屏歌词"
            className="group relative w-14 h-14 rounded-2xl overflow-hidden shrink-0 ring-1 ring-[var(--border-medium)] bg-[var(--bg-media)] cursor-pointer shadow-md"
          >
            <CoverImage
              coverPath={currentTrack?.coverPath}
              alt={currentTrack?.name || '金丝楠音乐'}
              lazy={false}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              fallbackClassName="w-full h-full flex items-center justify-center bg-[#15291b]/70"
              logoClassName="w-9 h-9 object-contain opacity-65"
            />
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <ChevronUp size={20} className="text-[#f4d382]" />
            </div>
          </button>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpenDetail}
              className="font-display text-sm font-bold text-[var(--text-primary)] hover:text-[var(--accent-bright)] truncate transition-colors cursor-pointer text-left block max-w-full"
            >
              {currentTrack?.name || '金丝楠音乐'}
            </button>
            <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
              {currentTrack ? `${currentTrack.artist} · ${currentTrack.album}` : '温润木韵 · 静候佳音'}
            </p>
          </div>
        </div>

        {/* 中部：播控与进度条 */}
        <div className="flex-1 flex flex-col items-center gap-2 min-w-[180px]">
          <div className="flex items-center gap-3.5 lg:gap-5">
            <button
              type="button"
              onClick={onCyclePlayMode}
              title={MODE_META[playMode].label}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                playMode === 'sequence'
                  ? 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  : 'text-[var(--accent-bright)] bg-[var(--accent-soft)]'
              }`}
            >
              {playMode === 'shuffle' ? (
                <Shuffle size={16} />
              ) : playMode === 'loop' ? (
                <Repeat1 size={16} />
              ) : (
                <Repeat size={16} />
              )}
            </button>

            <button
              type="button"
              onClick={onPrev}
              title="上一首"
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <SkipBack size={20} />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
              className="w-11 h-11 rounded-full nanmu-gold-btn flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              {isPlaying ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" className="ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              title="下一首"
              className="p-1.5 text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <SkipForward size={20} />
            </button>

            <button
              type="button"
              onClick={onOpenDetail}
              title="全屏歌词视图"
              className="px-2 py-1 rounded-lg text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--accent-bright)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
            >
              词
            </button>
          </div>

          <div className="w-full max-w-xl flex items-center gap-3">
            <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] w-10 text-right">
              {formatTime(currentTime)}
            </span>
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
            <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] w-10">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* 右侧：真实音质规格徽章 + 音量 + 队列 */}
        <div className="shrink-0 flex items-center justify-end gap-1.5 lg:gap-2">
          {currentTrack && badge && (
            <div ref={specRef} className="relative">
              <button
                type="button"
                onClick={() => setIsSpecOpen((v) => !v)}
                title="查看本地音频真实规格"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[10px] font-mono whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  badge.isHiRes || isSpecOpen
                    ? 'bg-[var(--accent-soft)] border-[var(--border-strong)] text-[var(--accent-bright)] font-semibold'
                    : 'bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-bright)]'
                }`}
              >
                <AudioLines size={12} className="text-[var(--accent)] shrink-0" />
                <span>{badge.primary}</span>
                {badge.specText && (
                  <span className="hidden 2xl:inline opacity-80">{badge.specText}</span>
                )}
              </button>

              {isSpecOpen && (
                <div className="absolute right-0 bottom-full mb-3 w-80 p-4 rounded-2xl nanmu-panel z-50 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2 min-w-0">
                      <AudioLines size={15} className="text-[var(--accent)] shrink-0" />
                      <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        音频规格详情
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                        badge.isHiRes
                          ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)] border-[var(--border-strong)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                      }`}
                    >
                      {badge.isHiRes ? 'Hi-Res 无损' : badge.isLossless ? '无损音质' : currentTrack.format}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <p className="text-[10px] text-[var(--text-faint)]">编码格式</p>
                      <p className="font-mono font-semibold text-[var(--text-primary)] mt-0.5">
                        {currentTrack.format}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <p className="text-[10px] text-[var(--text-faint)]">采样率</p>
                      <p className="font-mono font-semibold text-[var(--text-primary)] mt-0.5">
                        {formatSampleRate(currentTrack.sampleRate) ?? '—'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <p className="text-[10px] text-[var(--text-faint)]">采样位深</p>
                      <p className="font-mono font-semibold text-[var(--text-primary)] mt-0.5">
                        {currentTrack.bitDepth ? `${currentTrack.bitDepth}-bit` : '—'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <p className="text-[10px] text-[var(--text-faint)]">音频码率</p>
                      <p className="font-mono font-semibold text-[var(--text-primary)] mt-0.5">
                        {currentTrack.bitrate ? `${currentTrack.bitrate} kbps` : '—'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <p className="text-[10px] text-[var(--text-faint)]">声道数</p>
                      <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                        {formatChannels(currentTrack.channels) ?? '—'}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <p className="text-[10px] text-[var(--text-faint)]">文件体积</p>
                      <p className="font-mono font-semibold text-[var(--text-primary)] mt-0.5">
                        {currentTrack.fileSize ? formatBytes(currentTrack.fileSize) : '—'}
                      </p>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                    <p
                      className="text-[10px] font-mono text-[var(--text-faint)] truncate"
                      title={currentTrack.path}
                    >
                      {currentTrack.path}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleRevealFile()}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] hover:border-[var(--border-medium)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
                    >
                      <FolderOpen size={13} />
                      在文件管理器中定位
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onToggleMute}
            title={muted ? '取消静音' : '静音'}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
          >
            <VolumeIcon size={17} />
          </button>

          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={effectiveVolume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            title={`音量 ${Math.round(effectiveVolume * 100)}%`}
            style={{
              background: `linear-gradient(to right, var(--accent) ${effectiveVolume * 100}%, var(--slider-track) ${effectiveVolume * 100}%)`,
            }}
            className="w-16 xl:w-24 h-1 nanmu-slider"
          />

          <button
            type="button"
            onClick={onOpenQueue}
            title="打开播放队列"
            className="ml-0.5 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
          >
            <ListMusic size={15} />
            <span className="font-mono tabular-nums text-[11px]">{queueCount}</span>
          </button>
        </div>
      </div>
    </footer>
  );
};
