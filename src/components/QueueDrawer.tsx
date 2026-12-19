import React from 'react';
import { ListMusic, RotateCcw, Trash2, X } from 'lucide-react';
import type { Track } from '../types/music';
import { formatTime } from '../utils/format';
import { CoverImage } from './CoverImage';

interface QueueDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  queue: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track) => void;
  onRemoveTrack: (trackId: string) => void;
  onResetQueue: () => void;
}

export const QueueDrawer: React.FC<QueueDrawerProps> = ({
  isOpen,
  onClose,
  queue,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onRemoveTrack,
  onResetQueue,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] flex justify-end">
      <div
        className="absolute inset-0 bg-[var(--bg-overlay)]"
        onClick={onClose}
      />

      <aside className="relative w-full max-w-sm h-full nanmu-panel border-l border-[var(--border-medium)] flex flex-col shadow-2xl">
        <header className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <ListMusic size={18} className="text-[var(--accent-light)]" />
            <h3 className="font-display text-base font-bold text-[var(--text-primary)] tracking-wide">
              播放队列
            </h3>
            <span className="text-xs font-mono text-[var(--text-muted)] bg-[var(--bg-subtle)] px-2 py-0.5 rounded-full">
              {queue.length}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onResetQueue}
              title="重置为全部曲库"
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--accent-bright)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="关闭队列"
              className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle-hover)] transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1 custom-scrollbar">
          {queue.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-[var(--text-faint)] text-sm px-6">
              <ListMusic size={32} className="mb-3 opacity-35" />
              <p>播放队列为空</p>
            </div>
          ) : (
            queue.map((track) => {
              const active = track.id === currentTrackId;
              return (
                <div
                  key={track.id}
                  onClick={() => onPlayTrack(track)}
                  className={`group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border border-[var(--border-medium)]'
                      : 'hover:bg-[var(--bg-subtle-hover)] border border-transparent'
                  }`}
                >
                  <div className="relative w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[var(--bg-media)] ring-1 ring-[var(--border-subtle)]">
                    <CoverImage
                      coverPath={track.coverPath}
                      alt={track.name}
                      fallbackClassName="w-full h-full flex items-center justify-center opacity-35"
                      logoClassName="w-6 h-6 object-contain"
                    />
                    {active && isPlaying && (
                      <div className="absolute inset-0 bg-black/50 flex items-end justify-center gap-0.5 pb-2">
                        <span className="w-0.5 h-3.5 bg-[#f4d382] rounded-full eq-bar" />
                        <span className="w-0.5 h-3.5 bg-[#f4d382] rounded-full eq-bar eq-bar-delay-1" />
                        <span className="w-0.5 h-3.5 bg-[#f4d382] rounded-full eq-bar eq-bar-delay-2" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm truncate ${
                        active ? 'text-[var(--accent-bright)] font-semibold' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {track.name}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] truncate">{track.artist}</p>
                  </div>

                  <span className="text-[11px] font-mono tabular-nums text-[var(--text-faint)] group-hover:hidden">
                    {formatTime(track.duration)}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveTrack(track.id);
                    }}
                    title="从队列移除"
                    className="hidden group-hover:flex p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
