import React from 'react';
import {
  ChevronUp,
  Heart,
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
import logo from '../assets/logo.png';
import { resolveAssetUrl } from '../services/tauriBridge';
import type { PlayMode, Track } from '../types/music';
import { formatTime } from '../utils/format';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  playMode: PlayMode;
  currentTime: number;
  duration: number;
  progressPercent: number;
  volume: number;
  muted: boolean;
  isFavorite: boolean;
  queueCount: number;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onCyclePlayMode: () => void;
  onSeekStart: () => void;
  onSeekChange: (seconds: number) => void;
  onSeekEnd: () => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleFavorite: () => void;
  onOpenDetail: () => void;
  onOpenQueue: () => void;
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
  isFavorite,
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
  onToggleFavorite,
  onOpenDetail,
  onOpenQueue,
}) => {
  const coverUrl = resolveAssetUrl(currentTrack?.coverPath);
  const effectiveVolume = muted ? 0 : volume;
  const VolumeIcon =
    effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  return (
    <footer className="px-6 pb-5 pt-2 shrink-0 z-30">
      <div className="h-[88px] nanmu-dock backdrop-blur-2xl rounded-[24px] px-5 flex items-center gap-4">
        {/* 左侧：曲目信息与喜欢 */}
        <div className="flex items-center gap-3 w-[26%] min-w-[200px]">
          <button
            onClick={onOpenDetail}
            title="展开全屏歌词"
            className="group relative w-14 h-14 rounded-2xl overflow-hidden shrink-0 ring-1 ring-[#d49b38]/30 bg-[#1a140e] cursor-pointer shadow-lg"
          >
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={currentTrack?.name || '金丝楠音乐'}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-[#15291b]/70">
                <img src={logo} alt="" className="w-9 h-9 object-contain opacity-65" />
              </div>
            )}
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <ChevronUp size={20} className="text-[#f4d382]" />
            </div>
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <button
                onClick={onOpenDetail}
                className="font-display text-sm font-bold text-[#f5efe6] hover:text-[#fae4a5] truncate transition-colors cursor-pointer text-left"
              >
                {currentTrack?.name || '金丝楠音乐'}
              </button>
              {currentTrack?.format && (
                <span className="shrink-0 text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#d49b38]/18 text-[#f4d382] border border-[#d49b38]/25">
                  {currentTrack.format}
                </span>
              )}
            </div>
            <p className="text-xs text-[#9c8b76] truncate mt-0.5">
              {currentTrack ? `${currentTrack.artist} · ${currentTrack.album}` : '温润木韵 · 静候佳音'}
            </p>
          </div>

          {currentTrack && (
            <button
              onClick={onToggleFavorite}
              title={isFavorite ? '取消喜欢' : '加入我喜欢的'}
              className={`p-2 rounded-xl transition-all cursor-pointer shrink-0 ${
                isFavorite
                  ? 'text-rose-400 bg-rose-500/12'
                  : 'text-[#8c7b66] hover:text-rose-300 hover:bg-white/5'
              }`}
            >
              <Heart size={16} fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>

        {/* 中部：播控与进度条 */}
        <div className="flex-1 flex flex-col items-center gap-2 min-w-[240px]">
          <div className="flex items-center gap-3.5 lg:gap-5">
            <button
              onClick={onCyclePlayMode}
              title={MODE_META[playMode].label}
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                playMode === 'sequence'
                  ? 'text-[#8c7b66] hover:text-[#f5efe6]'
                  : 'text-[#f4d382] bg-[#d49b38]/12'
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
              onClick={onPrev}
              title="上一首"
              className="p-1.5 text-[#c7b7a2] hover:text-[#fae4a5] transition-colors cursor-pointer"
            >
              <SkipBack size={20} />
            </button>

            <button
              onClick={onTogglePlay}
              title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
              className="w-11 h-11 rounded-full nanmu-gold-btn flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
            </button>

            <button
              onClick={onNext}
              title="下一首"
              className="p-1.5 text-[#c7b7a2] hover:text-[#fae4a5] transition-colors cursor-pointer"
            >
              <SkipForward size={20} />
            </button>

            <button
              onClick={onOpenDetail}
              title="全屏歌词视图"
              className="px-2 py-1 rounded-lg text-[11px] font-medium text-[#9c8b76] hover:text-[#fae4a5] hover:bg-[#d49b38]/12 transition-colors cursor-pointer"
            >
              词
            </button>
          </div>

          <div className="w-full max-w-xl flex items-center gap-3">
            <span className="text-[11px] font-mono tabular-nums text-[#8f7e69] w-10 text-right">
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
              onPointerUp={onSeekEnd}
              onMouseUp={onSeekEnd}
              onChange={(e) => onSeekChange(parseFloat(e.target.value))}
              style={{
                background: `linear-gradient(to right, #e5b755 0%, #f4d382 ${progressPercent}%, rgba(244,211,130,0.14) ${progressPercent}%)`,
              }}
              className="flex-1 h-1.5 nanmu-slider disabled:opacity-40"
            />
            <span className="text-[11px] font-mono tabular-nums text-[#8f7e69] w-10">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* 右侧：音量与队列 */}
        <div className="w-[22%] min-w-[168px] flex items-center justify-end gap-2">
          <button
            onClick={onToggleMute}
            title={muted ? '取消静音' : '静音'}
            className="p-1.5 rounded-lg text-[#b8a894] hover:text-[#f4d382] transition-colors cursor-pointer"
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
              background: `linear-gradient(to right, #d49b38 ${effectiveVolume * 100}%, rgba(244,211,130,0.14) ${effectiveVolume * 100}%)`,
            }}
            className="w-24 h-1 nanmu-slider"
          />

          <button
            onClick={onOpenQueue}
            title="打开播放队列"
            className="ml-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-[#d49b38]/15 border border-[#d49b38]/14 text-xs text-[#c7b7a2] hover:text-[#fae4a5] transition-colors cursor-pointer"
          >
            <ListMusic size={15} />
            <span className="font-mono tabular-nums text-[11px]">{queueCount}</span>
          </button>
        </div>
      </div>
    </footer>
  );
};
