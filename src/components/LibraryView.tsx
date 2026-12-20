import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  Disc3,
  FolderOpen,
  LayoutGrid,
  List,
  ListPlus,
  Mic2,
  Play,
  Sparkles,
} from 'lucide-react';
import logo from '../assets/logo.png';
import { isTauriRuntime } from '../services/tauriBridge';
import type { LayoutMode, NavView, SortKey, Track } from '../types/music';
import { formatAudioBadge, formatTime } from '../utils/format';
import { CoverImage } from './CoverImage';

interface LibraryViewProps {
  tracks: Track[];
  activeView: NavView;
  selectedGroup: string | null;
  onSelectGroup: (group: string | null) => void;
  searchQuery: string;
  sortKey: SortKey;
  onSortChange: (key: SortKey) => void;
  layoutMode: LayoutMode;
  onLayoutChange: (mode: LayoutMode) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextList: Track[]) => void;
  onEnqueueNext: (track: Track) => void;
  onImportDirectory: () => void;
  onLoadPreviewDemo: () => void;
}

const SORT_LABELS: Record<SortKey, string> = {
  default: '默认排序',
  name: '曲名 A-Z',
  artist: '按歌手',
  album: '按专辑',
  duration: '按时长',
};

const ALBUM_GROUP_SEP = '\u0000';

export function getAlbumGroupKey(track: Pick<Track, 'artist' | 'album'>): string {
  return `${track.artist}${ALBUM_GROUP_SEP}${track.album}`;
}

interface GroupSummary {
  key: string;
  name: string;
  subtitle: string;
  tracks: Track[];
  coverPath?: string | null;
  totalDuration: number;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  tracks,
  activeView,
  selectedGroup,
  onSelectGroup,
  searchQuery,
  sortKey,
  onSortChange,
  layoutMode,
  onLayoutChange,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onEnqueueNext,
  onImportDirectory,
  onLoadPreviewDemo,
}) => {
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSortMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setIsSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSortMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSortMenuOpen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const displayedTracks = useMemo(() => {
    let list = tracks;

    if (activeView === 'artists' && selectedGroup) {
      list = list.filter((t) => t.artist === selectedGroup);
    } else if (activeView === 'albums' && selectedGroup) {
      list = list.filter((t) => getAlbumGroupKey(t) === selectedGroup);
    }

    if (normalizedQuery) {
      list = list.filter(
        (t) =>
          t.name.toLowerCase().includes(normalizedQuery) ||
          t.artist.toLowerCase().includes(normalizedQuery) ||
          t.album.toLowerCase().includes(normalizedQuery) ||
          t.format.toLowerCase().includes(normalizedQuery),
      );
    }

    if (sortKey === 'default') return list;

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return a.name.localeCompare(b.name, 'zh-Hans-CN');
        case 'artist':
          return (
            a.artist.localeCompare(b.artist, 'zh-Hans-CN') ||
            a.name.localeCompare(b.name, 'zh-Hans-CN')
          );
        case 'album':
          return (
            a.album.localeCompare(b.album, 'zh-Hans-CN') ||
            a.name.localeCompare(b.name, 'zh-Hans-CN')
          );
        case 'duration':
          return b.duration - a.duration;
        default:
          return 0;
      }
    });
    return sorted;
  }, [tracks, activeView, selectedGroup, normalizedQuery, sortKey]);

  const groups = useMemo<GroupSummary[]>(() => {
    if ((activeView !== 'artists' && activeView !== 'albums') || selectedGroup) {
      return [];
    }
    const map = new Map<string, Track[]>();
    for (const track of tracks) {
      const key = activeView === 'artists' ? track.artist : getAlbumGroupKey(track);
      const bucket = map.get(key);
      if (bucket) {
        bucket.push(track);
      } else {
        map.set(key, [track]);
      }
    }

    const result: GroupSummary[] = [];
    map.forEach((groupTracks, key) => {
      const name =
        activeView === 'artists' ? key : groupTracks[0]?.album || key;
      if (
        normalizedQuery &&
        !name.toLowerCase().includes(normalizedQuery) &&
        !groupTracks.some(
          (t) =>
            t.name.toLowerCase().includes(normalizedQuery) ||
            t.artist.toLowerCase().includes(normalizedQuery) ||
            t.album.toLowerCase().includes(normalizedQuery),
        )
      ) {
        return;
      }
      const coverPath = groupTracks.find((t) => t.coverPath)?.coverPath ?? null;
      const totalDuration = groupTracks.reduce((sum, t) => sum + (t.duration || 0), 0);
      const uniqueAlbums = new Set(groupTracks.map((t) => t.album)).size;
      const subtitle =
        activeView === 'artists'
          ? `${uniqueAlbums} 张专辑 · ${groupTracks.length} 首曲目`
          : `${groupTracks[0]?.artist || '未知歌手'} · ${groupTracks.length} 首曲目`;

      result.push({ key, name, subtitle, tracks: groupTracks, coverPath, totalDuration });
    });

    result.sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'zh-Hans-CN') ||
        a.subtitle.localeCompare(b.subtitle, 'zh-Hans-CN'),
    );
    return result;
  }, [tracks, activeView, selectedGroup, normalizedQuery]);

  const isGroupOverview =
    (activeView === 'artists' || activeView === 'albums') && !selectedGroup;

  const viewTitle = useMemo(() => {
    if (selectedGroup) {
      if (activeView === 'albums') {
        const sepIdx = selectedGroup.indexOf(ALBUM_GROUP_SEP);
        if (sepIdx >= 0) {
          const artist = selectedGroup.slice(0, sepIdx);
          const album = selectedGroup.slice(sepIdx + 1);
          return `${album} · ${artist}`;
        }
      }
      return selectedGroup;
    }
    switch (activeView) {
      case 'artists':
        return '歌手列表';
      case 'albums':
        return '专辑典藏';
      default:
        return '全部音乐';
    }
  }, [activeView, selectedGroup]);

  return (
    <section className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* 视图标题与排序/布局工具条 */}
      <div className="px-7 pt-5 pb-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {selectedGroup && (
            <button
              type="button"
              onClick={() => onSelectGroup(null)}
              className="p-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
              title="返回上一级"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-wide truncate">
              {viewTitle}
            </h2>
            <span className="text-xs font-mono text-[var(--text-muted)] shrink-0">
              {isGroupOverview ? `${groups.length} 项` : `${displayedTracks.length} 首`}
            </span>
          </div>
          {!isGroupOverview && displayedTracks.length > 0 && selectedGroup && (
            <button
              type="button"
              onClick={() => onPlayTrack(displayedTracks[0], displayedTracks)}
              className="ml-1 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full nanmu-gold-btn text-xs font-bold cursor-pointer active:scale-95 transition-transform"
            >
              <Play size={12} fill="currentColor" />
              播放全部
            </button>
          )}
        </div>

        {!isGroupOverview && tracks.length > 0 && (
          <div className="flex items-center gap-2.5">
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isSortMenuOpen}
                onClick={() => setIsSortMenuOpen((prev) => !prev)}
                className={`flex items-center gap-2 pl-3.5 pr-3 py-1.5 rounded-full text-xs bg-[var(--bg-input)] border transition-colors cursor-pointer ${
                  isSortMenuOpen
                    ? 'border-[var(--border-strong)] text-[var(--accent-bright)] ring-2 ring-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-medium)] hover:text-[var(--accent-bright)]'
                }`}
              >
                <ArrowUpDown size={13} className="text-[var(--accent)]" />
                <span>{SORT_LABELS[sortKey]}</span>
                <ChevronDown
                  size={13}
                  className={`text-[var(--text-muted)] transition-transform duration-200 ${
                    isSortMenuOpen ? 'rotate-180 text-[var(--accent-light)]' : ''
                  }`}
                />
              </button>

              {isSortMenuOpen && (
                <div
                  role="listbox"
                  className="absolute right-0 mt-2 w-40 p-1.5 rounded-2xl nanmu-panel z-50"
                >
                  {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => {
                    const selected = sortKey === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          onSortChange(key);
                          setIsSortMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-bright)] font-semibold'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span>{SORT_LABELS[key]}</span>
                        {selected && <Check size={13} className="text-[var(--accent-light)]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center p-1 rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => onLayoutChange('grid')}
                title="封面网格视图"
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  layoutMode === 'grid'
                    ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                onClick={() => onLayoutChange('list')}
                title="精致列表视图"
                className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                  layoutMode === 'list'
                    ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <List size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 主内容区域 */}
      <div className="flex-1 overflow-y-auto px-7 pb-6 pt-1 custom-scrollbar">
        {tracks.length === 0 ? (
          <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center px-6">
            <div className="relative mb-6">
              <div
                className="absolute -inset-8 rounded-full pointer-events-none"
                style={{
                  background: 'radial-gradient(circle, rgba(212,155,56,0.2) 0%, transparent 70%)',
                }}
              />
              <div className="relative w-24 h-24 rounded-3xl overflow-hidden ring-1 ring-[var(--border-strong)] shadow-2xl bg-[#152e1d]">
                <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
              </div>
            </div>
            <h3 className="font-display text-2xl font-bold text-[var(--accent-bright)] tracking-wider mb-2">
              静享本地无损木韵
            </h3>
            <p className="text-sm text-[var(--text-muted)] max-w-md leading-relaxed mb-7">
              支持递归扫描嵌套目录，自动提取本地封面缓存与无损音频规格，并匹配同目录{' '}
              <code className="text-[var(--accent-light)] font-mono text-xs">.lrc</code> 逐字歌词。
              支持 FLAC、WAV、MP3、M4A、OGG、OPUS。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onImportDirectory}
                className="flex items-center gap-2 px-6 py-3 rounded-full nanmu-gold-btn text-sm font-bold active:scale-95 transition-transform cursor-pointer"
              >
                <FolderOpen size={16} />
                导入本地音乐文件夹
              </button>
              {!isTauriRuntime() && (
                <button
                  type="button"
                  onClick={onLoadPreviewDemo}
                  className="flex items-center gap-2 px-5 py-3 rounded-full bg-[var(--bg-card)] hover:bg-[var(--bg-card-hover)] border border-[var(--border-medium)] text-sm font-medium text-[var(--accent-bright)] transition-colors cursor-pointer"
                >
                  <Sparkles size={15} className="text-[var(--accent-light)]" />
                  加载预览示例曲库
                </button>
              )}
            </div>
          </div>
        ) : isGroupOverview ? (
          groups.length === 0 ? (
            <div className="py-24 text-center text-[var(--text-muted)] text-sm">
              没有匹配「{searchQuery}」的{activeView === 'artists' ? '歌手' : '专辑'}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5 pb-4">
              {groups.map((group) => (
                <div
                  key={group.key}
                  onClick={() => onSelectGroup(group.key)}
                  className="group p-3.5 rounded-2xl bg-[var(--bg-card)] hover:bg-[var(--bg-card-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-medium)] transition-colors cursor-pointer nanmu-card-opt"
                >
                  <div
                    className={`relative aspect-square overflow-hidden mb-3 bg-[var(--bg-media)] ring-1 ring-[var(--border-subtle)] ${
                      activeView === 'artists' ? 'rounded-full' : 'rounded-xl'
                    }`}
                  >
                    <CoverImage
                      coverPath={group.coverPath}
                      alt={group.name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      fallbackClassName="w-full h-full flex items-center justify-center text-[var(--accent)]/40 bg-[var(--bg-media)]"
                      fallbackIcon={activeView === 'artists' ? <Mic2 size={36} /> : <Disc3 size={36} />}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (group.tracks.length > 0) {
                          onPlayTrack(group.tracks[0], group.tracks);
                        }
                      }}
                      title="播放全部"
                      className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full nanmu-gold-btn flex items-center justify-center opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-[opacity,transform] cursor-pointer"
                    >
                      <Play size={16} fill="currentColor" className="ml-0.5" />
                    </button>
                  </div>
                  <h3 className="font-display text-sm font-bold text-[var(--text-primary)] truncate group-hover:text-[var(--accent-bright)] transition-colors">
                    {group.name}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">{group.subtitle}</p>
                </div>
              ))}
            </div>
          )
        ) : displayedTracks.length === 0 ? (
          <div className="py-24 text-center text-[var(--text-muted)] text-sm">
            没有找到匹配「{searchQuery}」的曲目
          </div>
        ) : layoutMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-5 pb-4">
            {displayedTracks.map((track) => {
              const active = track.id === currentTrackId;
              const badge = formatAudioBadge(track);

              return (
                <div
                  key={track.id}
                  onClick={() => onPlayTrack(track, displayedTracks)}
                  className={`group rounded-2xl p-2.5 transition-colors cursor-pointer border nanmu-card-opt ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--border-strong)] shadow-[0_10px_28px_rgba(212,155,56,0.12)]'
                      : 'bg-[var(--bg-card)] hover:bg-[var(--bg-card-hover)] border-[var(--border-subtle)] hover:border-[var(--border-medium)]'
                  }`}
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-3 bg-[var(--bg-media)] ring-1 ring-black/5">
                    <CoverImage
                      coverPath={track.coverPath}
                      alt={track.name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />

                    {/* 左上无损 / Hi-Res 徽标 */}
                    {badge.isLossless && (
                      <span
                        className={`absolute top-2 left-2 px-1.5 py-0.5 rounded-md text-[9px] font-mono font-bold tracking-wider border ${
                          badge.isHiRes
                            ? 'bg-[#2a1c07]/90 text-[#ffe28a] border-[#f4c95d]/55'
                            : 'bg-[var(--bg-badge-dark)] text-[#f4d382] border-[#d49b38]/35'
                        }`}
                      >
                        {badge.primary}
                      </span>
                    )}

                    {/* 悬停 / 正在播放遮罩 */}
                    <div
                      className={`absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent flex items-center justify-center transition-opacity ${
                        active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {active && isPlaying ? (
                        <div className="flex items-end gap-1 h-6">
                          <span className="w-1 h-full bg-[#f4d382] rounded-full eq-bar" />
                          <span className="w-1 h-full bg-[#f4d382] rounded-full eq-bar eq-bar-delay-1" />
                          <span className="w-1 h-full bg-[#f4d382] rounded-full eq-bar eq-bar-delay-2" />
                        </div>
                      ) : (
                        <div className="w-11 h-11 rounded-full nanmu-gold-btn flex items-center justify-center shadow-xl">
                          <Play size={18} fill="currentColor" className="ml-0.5" />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnqueueNext(track);
                        }}
                        title="下一首播放"
                        className="absolute top-2 right-2 p-1.5 rounded-full bg-black/75 text-white/85 hover:text-[#f4d382] transition-colors cursor-pointer"
                      >
                        <ListPlus size={13} />
                      </button>
                    </div>
                  </div>

                  <div className="px-0.5">
                    <h3
                      className={`text-sm font-medium truncate ${
                        active ? 'text-[var(--accent-bright)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {track.name}
                    </h3>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[var(--text-muted)] truncate">{track.artist}</p>
                      <span className="text-[10px] font-mono tabular-nums text-[var(--text-faint)] shrink-0">
                        {formatTime(track.duration)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-card)] pb-1">
            <div className="grid grid-cols-[44px_minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_136px_60px_48px] gap-3 px-4 py-3 text-[11px] font-semibold tracking-wider text-[var(--text-faint)] uppercase border-b border-[var(--border-subtle)]">
              <span className="text-center">#</span>
              <span>曲目</span>
              <span>歌手</span>
              <span>专辑</span>
              <span className="text-right">音频规格</span>
              <span className="text-right">时长</span>
              <span className="text-right">队列</span>
            </div>

            <div className="divide-y divide-[var(--border-subtle)]/60">
              {displayedTracks.map((track, idx) => {
                const active = track.id === currentTrackId;
                const badge = formatAudioBadge(track);

                return (
                  <div
                    key={track.id}
                    onClick={() => onPlayTrack(track, displayedTracks)}
                    className={`group grid grid-cols-[44px_minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.1fr)_136px_60px_48px] gap-3 items-center px-4 py-2.5 transition-colors cursor-pointer ${
                      active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-center text-xs font-mono tabular-nums text-[var(--text-faint)]">
                      {active && isPlaying ? (
                        <div className="flex items-end gap-0.5 h-3.5">
                          <span className="w-0.5 h-full bg-[var(--accent-light)] rounded-full eq-bar" />
                          <span className="w-0.5 h-full bg-[var(--accent-light)] rounded-full eq-bar eq-bar-delay-1" />
                          <span className="w-0.5 h-full bg-[var(--accent-light)] rounded-full eq-bar eq-bar-delay-2" />
                        </div>
                      ) : (
                        <>
                          <span className="group-hover:hidden">{idx + 1}</span>
                          <Play
                            size={13}
                            fill="currentColor"
                            className="hidden group-hover:block text-[var(--accent-light)]"
                          />
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[var(--bg-media)] ring-1 ring-[var(--border-subtle)]">
                        <CoverImage
                          coverPath={track.coverPath}
                          alt={track.name}
                          fallbackClassName="w-full h-full flex items-center justify-center opacity-35"
                          logoClassName="w-6 h-6 object-contain"
                        />
                      </div>
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className={`text-sm font-medium truncate ${
                            active ? 'text-[var(--accent-bright)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {track.name}
                        </span>
                        {track.hasLyrics && (
                          <span className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-300/90 font-medium">
                            词
                          </span>
                        )}
                      </div>
                    </div>

                    <span className="text-xs text-[var(--text-secondary)] truncate">{track.artist}</span>
                    <span className="text-xs text-[var(--text-muted)] truncate">{track.album}</span>

                    <div className="flex items-center justify-end gap-1">
                      <span
                        className={`text-[10px] font-mono whitespace-nowrap px-2 py-0.5 rounded border ${
                          badge.isHiRes
                            ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)] border-[var(--border-strong)] font-semibold'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {badge.specText ? `${track.format} ${badge.specText}` : track.format}
                      </span>
                    </div>

                    <span className="text-xs font-mono tabular-nums text-[var(--text-muted)] text-right">
                      {formatTime(track.duration)}
                    </span>

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnqueueNext(track);
                        }}
                        title="下一首播放"
                        className="p-1.5 rounded-lg text-[var(--text-faint)] opacity-60 group-hover:opacity-100 hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
                      >
                        <ListPlus size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
