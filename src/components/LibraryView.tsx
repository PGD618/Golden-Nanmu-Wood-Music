import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  ChevronDown,
  Disc3,
  FolderOpen,
  Heart,
  LayoutGrid,
  List,
  ListPlus,
  Mic2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import logo from '../assets/logo.png';
import { isTauriRuntime } from '../services/tauriBridge';
import type { LayoutMode, NavView, SortKey, Track } from '../types/music';
import { formatTime } from '../utils/format';
import { CoverImage } from './CoverImage';

interface LibraryViewProps {
  tracks: Track[];
  activeView: NavView;
  selectedGroup: string | null;
  onSelectGroup: (group: string | null) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  sortKey: SortKey;
  onSortChange: (key: SortKey) => void;
  layoutMode: LayoutMode;
  onLayoutChange: (mode: LayoutMode) => void;
  favoriteSet: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  isScanning: boolean;
  onPlayTrack: (track: Track, contextList: Track[]) => void;
  onEnqueueNext: (track: Track) => void;
  onToggleFavorite: (trackId: string) => void;
  onImportDirectory: () => void;
  onRescan: () => void;
  onLoadPreviewDemo: () => void;
}

const SORT_LABELS: Record<SortKey, string> = {
  default: '默认排序',
  name: '曲名 A-Z',
  artist: '按歌手',
  album: '按专辑',
  duration: '按时长',
  favorites: '收藏优先',
};

interface GroupSummary {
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
  onSearchChange,
  searchInputRef,
  sortKey,
  onSortChange,
  layoutMode,
  onLayoutChange,
  favoriteSet,
  currentTrackId,
  isPlaying,
  isScanning,
  onPlayTrack,
  onEnqueueNext,
  onToggleFavorite,
  onImportDirectory,
  onRescan,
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

  // Filtered tracks for current nav view + drilldown + search + sort
  const displayedTracks = useMemo(() => {
    let list = tracks;

    if (activeView === 'favorites') {
      list = list.filter((t) => favoriteSet.has(t.id));
    } else if (activeView === 'artists' && selectedGroup) {
      list = list.filter((t) => t.artist === selectedGroup);
    } else if (activeView === 'albums' && selectedGroup) {
      list = list.filter((t) => t.album === selectedGroup);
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
        case 'favorites': {
          const fa = favoriteSet.has(a.id) ? 0 : 1;
          const fb = favoriteSet.has(b.id) ? 0 : 1;
          return fa - fb || a.name.localeCompare(b.name, 'zh-Hans-CN');
        }
        default:
          return 0;
      }
    });
    return sorted;
  }, [tracks, activeView, selectedGroup, normalizedQuery, sortKey, favoriteSet]);

  // Grouped view data when on Artists or Albums root
  const groups = useMemo<GroupSummary[]>(() => {
    if ((activeView !== 'artists' && activeView !== 'albums') || selectedGroup) {
      return [];
    }
    const map = new Map<string, Track[]>();
    for (const track of tracks) {
      const key = activeView === 'artists' ? track.artist : track.album;
      const bucket = map.get(key);
      if (bucket) {
        bucket.push(track);
      } else {
        map.set(key, [track]);
      }
    }

    const result: GroupSummary[] = [];
    map.forEach((groupTracks, name) => {
      if (
        normalizedQuery &&
        !name.toLowerCase().includes(normalizedQuery) &&
        !groupTracks.some(
          (t) =>
            t.name.toLowerCase().includes(normalizedQuery) ||
            t.artist.toLowerCase().includes(normalizedQuery),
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

      result.push({ name, subtitle, tracks: groupTracks, coverPath, totalDuration });
    });

    result.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
    return result;
  }, [tracks, activeView, selectedGroup, normalizedQuery]);

  const isGroupOverview =
    (activeView === 'artists' || activeView === 'albums') && !selectedGroup;

  const viewTitle = useMemo(() => {
    if (selectedGroup) return selectedGroup;
    switch (activeView) {
      case 'favorites':
        return '我喜欢的音乐';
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
      {/* 顶部标题与工具条 */}
      <header className="px-7 pt-6 pb-4 flex flex-wrap items-center justify-between gap-4 shrink-0 border-b border-[#d49b38]/10">
        <div className="flex items-center gap-3 min-w-0">
          {selectedGroup && (
            <button
              onClick={() => onSelectGroup(null)}
              className="p-2 rounded-xl bg-white/5 hover:bg-[#d49b38]/15 border border-[#d49b38]/15 text-[#d4c4b0] hover:text-[#fae4a5] transition-colors cursor-pointer"
              title="返回上一级"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <h2 className="font-display text-2xl font-bold text-[#f5efe6] tracking-wide truncate">
                {viewTitle}
              </h2>
              <span className="text-xs font-mono text-[#8e7d68]">
                {isGroupOverview
                  ? `${groups.length} 项`
                  : `${displayedTracks.length} 首`}
              </span>
            </div>
          </div>
          {!isGroupOverview && displayedTracks.length > 0 && selectedGroup && (
            <button
              onClick={() => onPlayTrack(displayedTracks[0], displayedTracks)}
              className="ml-2 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full nanmu-gold-btn text-xs font-bold cursor-pointer active:scale-95 transition-transform"
            >
              <Play size={12} fill="currentColor" />
              播放全部
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* 搜索框 */}
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8c7b66] pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜索曲名、歌手、专辑..."
              className="w-52 md:w-64 pl-9 pr-8 py-2 rounded-full text-xs bg-[#17110c]/95 border border-[#d49b38]/18 text-[#f5efe6] placeholder:text-[#756757] focus:outline-none focus:border-[#d49b38]/55 focus:ring-2 focus:ring-[#d49b38]/15 transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[#8c7b66] hover:text-[#f5efe6] cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* 排序与视图切换（非分组总览时显示） */}
          {!isGroupOverview && (
            <>
              <div ref={sortMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={isSortMenuOpen}
                  onClick={() => setIsSortMenuOpen((prev) => !prev)}
                  className={`flex items-center gap-2 pl-3.5 pr-3 py-2 rounded-full text-xs bg-[#17110c]/95 border transition-colors cursor-pointer ${
                    isSortMenuOpen
                      ? 'border-[#d49b38]/60 text-[#fae4a5] ring-2 ring-[#d49b38]/15'
                      : 'border-[#d49b38]/18 text-[#d8cab8] hover:border-[#d49b38]/40 hover:text-[#fae4a5]'
                  }`}
                >
                  <ArrowUpDown size={13} className="text-[#d49b38]" />
                  <span>{SORT_LABELS[sortKey]}</span>
                  <ChevronDown
                    size={13}
                    className={`text-[#8c7b66] transition-transform duration-200 ${
                      isSortMenuOpen ? 'rotate-180 text-[#f4d382]' : ''
                    }`}
                  />
                </button>

                {isSortMenuOpen && (
                  <div
                    role="listbox"
                    className="absolute right-0 mt-2 w-40 p-1.5 rounded-2xl nanmu-panel z-50 border border-[#d49b38]/28 shadow-[0_18px_42px_rgba(0,0,0,0.8)]"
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
                              ? 'bg-[#d49b38]/20 text-[#fae4a5] font-semibold'
                              : 'text-[#cbbca9] hover:bg-[#d49b38]/10 hover:text-[#f5efe6]'
                          }`}
                        >
                          <span>{SORT_LABELS[key]}</span>
                          {selected && <Check size={13} className="text-[#f4d382]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center p-1 rounded-full bg-[#17110c]/90 border border-[#d49b38]/16">
                <button
                  onClick={() => onLayoutChange('grid')}
                  title="封面网格视图"
                  className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                    layoutMode === 'grid'
                      ? 'bg-[#d49b38]/25 text-[#fae4a5]'
                      : 'text-[#8c7b66] hover:text-[#f5efe6]'
                  }`}
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  onClick={() => onLayoutChange('list')}
                  title="精致列表视图"
                  className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                    layoutMode === 'list'
                      ? 'bg-[#d49b38]/25 text-[#fae4a5]'
                      : 'text-[#8c7b66] hover:text-[#f5efe6]'
                  }`}
                >
                  <List size={14} />
                </button>
              </div>
            </>
          )}

          {/* 刷新扫描 */}
          {tracks.length > 0 && isTauriRuntime() && (
            <button
              onClick={onRescan}
              disabled={isScanning}
              title="重新扫描已关联目录"
              className="p-2 rounded-full bg-[#17110c]/90 border border-[#d49b38]/18 text-[#c7b7a2] hover:text-[#fae4a5] hover:border-[#d49b38]/40 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw size={14} className={isScanning ? 'animate-spin text-[#f4d382]' : ''} />
            </button>
          )}

          {/* 导入目录按钮 */}
          <button
            onClick={onImportDirectory}
            className="flex items-center gap-2 px-4 py-2 rounded-full nanmu-gold-btn text-xs font-bold active:scale-95 transition-transform cursor-pointer"
          >
            <FolderOpen size={14} />
            <span>导入文件夹</span>
          </button>
        </div>
      </header>

      {/* 主内容区域 */}
      <div className="flex-1 overflow-y-auto px-7 py-6 custom-scrollbar">
        {tracks.length === 0 ? (
          /* 空状态：金丝楠礼遇引导页 */
          <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center px-6">
            <div className="relative mb-6">
              <div
                className="absolute -inset-8 rounded-full pointer-events-none"
                style={{
                  background: 'radial-gradient(circle, rgba(212,155,56,0.2) 0%, transparent 70%)',
                }}
              />
              <div className="relative w-24 h-24 rounded-3xl overflow-hidden ring-1 ring-[#f4d382]/35 shadow-2xl bg-[#152e1d]">
                <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
              </div>
            </div>
            <h3 className="font-display text-2xl font-bold text-[#fae4a5] tracking-wider mb-2">
              静享本地无损木韵
            </h3>
            <p className="text-sm text-[#a69682] max-w-md leading-relaxed mb-7">
              支持递归扫描嵌套目录，自动提取本地封面缓存并匹配同目录{' '}
              <code className="text-[#f4d382] font-mono text-xs">.lrc</code> 同步歌词。
              支持 FLAC、WAV、MP3、M4A、OGG、OPUS。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={onImportDirectory}
                className="flex items-center gap-2 px-6 py-3 rounded-full nanmu-gold-btn text-sm font-bold active:scale-95 transition-all cursor-pointer"
              >
                <FolderOpen size={16} />
                导入本地音乐文件夹
              </button>
              {!isTauriRuntime() && (
                <button
                  onClick={onLoadPreviewDemo}
                  className="flex items-center gap-2 px-5 py-3 rounded-full bg-[#1a140e] hover:bg-[#241b13] border border-[#d49b38]/30 text-sm font-medium text-[#fae4a5] transition-all cursor-pointer"
                >
                  <Sparkles size={15} className="text-[#f4d382]" />
                  加载预览示例曲库
                </button>
              )}
            </div>
          </div>
        ) : isGroupOverview ? (
          /* 歌手 / 专辑分组视图 */
          groups.length === 0 ? (
            <div className="py-24 text-center text-[#756757] text-sm">
              没有匹配「{searchQuery}」的{activeView === 'artists' ? '歌手' : '专辑'}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5 pb-6">
              {groups.map((group) => (
                  <div
                    key={group.name}
                    onClick={() => onSelectGroup(group.name)}
                    className="group p-3.5 rounded-2xl bg-[#16110c]/75 hover:bg-[#1e1710] border border-[#d49b38]/12 hover:border-[#d49b38]/32 transition-colors cursor-pointer nanmu-card-opt"
                  >
                    <div
                      className={`relative aspect-square overflow-hidden mb-3 bg-[#100c09] ring-1 ring-[#d49b38]/18 ${
                        activeView === 'artists' ? 'rounded-full' : 'rounded-xl'
                      }`}
                    >
                      <CoverImage
                        coverPath={group.coverPath}
                        alt={group.name}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        fallbackClassName="w-full h-full flex items-center justify-center text-[#d49b38]/35 bg-gradient-to-br from-[#1f170f] to-[#0f0b08]"
                        fallbackIcon={activeView === 'artists' ? <Mic2 size={36} /> : <Disc3 size={36} />}
                      />
                      <button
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
                    <h3 className="font-display text-sm font-bold text-[#f5efe6] truncate group-hover:text-[#fae4a5] transition-colors">
                      {group.name}
                    </h3>
                    <p className="text-xs text-[#8f7e69] truncate mt-0.5">{group.subtitle}</p>
                  </div>
                ))}
            </div>
          )
        ) : displayedTracks.length === 0 ? (
          /* 筛选后为空 */
          <div className="py-24 text-center text-[#8c7b66] text-sm">
            {activeView === 'favorites' && !searchQuery
              ? '还没有收藏的曲目，点击曲目旁的爱心即可加入「我喜欢的」'
              : `没有找到匹配「${searchQuery}」的曲目`}
          </div>
        ) : layoutMode === 'grid' ? (
          /* 封面网格视图 */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-5 pb-6">
            {displayedTracks.map((track) => {
              const active = track.id === currentTrackId;
              const fav = favoriteSet.has(track.id);
              const isLossless = track.format === 'FLAC' || track.format === 'WAV';

              return (
                <div
                  key={track.id}
                  onClick={() => onPlayTrack(track, displayedTracks)}
                  className={`group rounded-2xl p-2.5 transition-colors cursor-pointer border nanmu-card-opt ${
                    active
                      ? 'bg-[#d49b38]/12 border-[#d49b38]/40 shadow-[0_12px_32px_rgba(212,155,56,0.12)]'
                      : 'bg-[#16110c]/55 hover:bg-[#1e1710]/90 border-[#d49b38]/10 hover:border-[#d49b38]/28'
                  }`}
                >
                  <div className="relative aspect-square rounded-xl overflow-hidden mb-3 bg-[#100c09] ring-1 ring-white/5">
                    <CoverImage
                      coverPath={track.coverPath}
                      alt={track.name}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />

                    {/* 左上无损格式徽标 */}
                    {isLossless && (
                      <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md text-[9px] font-mono font-bold tracking-wider bg-[#0d0906]/85 text-[#f4d382] border border-[#d49b38]/35">
                        {track.format}
                      </span>
                    )}

                    {/* 悬停 / 正在播放遮罩 */}
                    <div
                      className={`absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex items-center justify-center transition-opacity ${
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

                      {/* 快捷操作按钮 */}
                      <div className="absolute top-2 right-2 flex flex-col gap-1.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(track.id);
                          }}
                          title={fav ? '取消喜欢' : '加入我喜欢的'}
                          className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                            fav
                              ? 'bg-[#2a1216]/90 text-rose-400'
                              : 'bg-[#0e0a07]/80 text-white/80 hover:text-rose-300'
                          }`}
                        >
                          <Heart size={13} fill={fav ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onEnqueueNext(track);
                          }}
                          title="下一首播放"
                          className="p-1.5 rounded-full bg-[#0e0a07]/80 text-white/80 hover:text-[#f4d382] transition-colors cursor-pointer"
                        >
                          <ListPlus size={13} />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="px-0.5">
                    <h3
                      className={`text-sm font-medium truncate ${
                        active ? 'text-[#fae4a5]' : 'text-[#f5efe6]'
                      }`}
                    >
                      {track.name}
                    </h3>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p className="text-xs text-[#8f7e69] truncate">{track.artist}</p>
                      <span className="text-[10px] font-mono tabular-nums text-[#6d5f4f] shrink-0">
                        {formatTime(track.duration)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* 精致列表视图 */
          <div className="rounded-2xl overflow-hidden border border-[#d49b38]/12 bg-[#140f0b]/60 pb-2">
            <div className="grid grid-cols-[44px_minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_72px_84px] gap-3 px-4 py-3 text-[11px] font-semibold tracking-wider text-[#7a6b59] uppercase border-b border-[#d49b38]/10">
              <span className="text-center">#</span>
              <span>曲目</span>
              <span>歌手</span>
              <span>专辑</span>
              <span className="text-right">时长</span>
              <span className="text-right">操作</span>
            </div>

            <div className="divide-y divide-[#d49b38]/6">
              {displayedTracks.map((track, idx) => {
                const active = track.id === currentTrackId;
                const fav = favoriteSet.has(track.id);

                return (
                  <div
                    key={track.id}
                    onClick={() => onPlayTrack(track, displayedTracks)}
                    className={`group grid grid-cols-[44px_minmax(0,2.2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_72px_84px] gap-3 items-center px-4 py-2.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#d49b38]/14'
                        : 'hover:bg-[#d49b38]/6'
                    }`}
                  >
                    <div className="flex items-center justify-center text-xs font-mono tabular-nums text-[#756757]">
                      {active && isPlaying ? (
                        <div className="flex items-end gap-0.5 h-3.5">
                          <span className="w-0.5 h-full bg-[#f4d382] rounded-full eq-bar" />
                          <span className="w-0.5 h-full bg-[#f4d382] rounded-full eq-bar eq-bar-delay-1" />
                          <span className="w-0.5 h-full bg-[#f4d382] rounded-full eq-bar eq-bar-delay-2" />
                        </div>
                      ) : (
                        <>
                          <span className="group-hover:hidden">{idx + 1}</span>
                          <Play
                            size={13}
                            fill="currentColor"
                            className="hidden group-hover:block text-[#f4d382]"
                          />
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-[#1a140e] ring-1 ring-[#d49b38]/15">
                        <CoverImage
                          coverPath={track.coverPath}
                          alt={track.name}
                          fallbackClassName="w-full h-full flex items-center justify-center opacity-35"
                          logoClassName="w-6 h-6 object-contain"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-sm font-medium truncate ${
                              active ? 'text-[#fae4a5]' : 'text-[#f5efe6]'
                            }`}
                          >
                            {track.name}
                          </span>
                          <span className="shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#d49b38]/14 text-[#d4a550]">
                            {track.format}
                          </span>
                          {track.hasLyrics && (
                            <span className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-emerald-500/12 text-emerald-300/80">
                              词
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <span className="text-xs text-[#b8a894] truncate">{track.artist}</span>
                    <span className="text-xs text-[#8c7b66] truncate">{track.album}</span>
                    <span className="text-xs font-mono tabular-nums text-[#8c7b66] text-right">
                      {formatTime(track.duration)}
                    </span>

                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(track.id);
                        }}
                        title={fav ? '取消喜欢' : '加入我喜欢的'}
                        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                          fav
                            ? 'text-rose-400'
                            : 'text-[#756757] opacity-60 group-hover:opacity-100 hover:text-rose-300'
                        }`}
                      >
                        <Heart size={14} fill={fav ? 'currentColor' : 'none'} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onEnqueueNext(track);
                        }}
                        title="下一首播放"
                        className="p-1.5 rounded-lg text-[#756757] opacity-60 group-hover:opacity-100 hover:text-[#f4d382] transition-colors cursor-pointer"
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
