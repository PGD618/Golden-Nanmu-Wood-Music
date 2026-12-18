import React from 'react';
import {
  Disc3,
  FolderSync,
  Heart,
  ListMusic,
  Mic2,
  RefreshCw,
  Settings,
} from 'lucide-react';
import logo from '../assets/logo.png';
import type { NavView } from '../types/music';

interface SidebarProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  totalTracks: number;
  favoriteCount: number;
  artistCount: number;
  albumCount: number;
  folderCount: number;
  isScanning: boolean;
  onRescan: () => void;
  onOpenSettings: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  totalTracks,
  favoriteCount,
  artistCount,
  albumCount,
  folderCount,
  isScanning,
  onRescan,
  onOpenSettings,
}) => {
  const navItems: Array<{
    id: NavView;
    label: string;
    icon: React.ReactNode;
    count: number;
  }> = [
    { id: 'all', label: '全部音乐', icon: <ListMusic size={17} />, count: totalTracks },
    { id: 'favorites', label: '我喜欢的', icon: <Heart size={17} />, count: favoriteCount },
    { id: 'artists', label: '歌手列表', icon: <Mic2 size={17} />, count: artistCount },
    { id: 'albums', label: '专辑典藏', icon: <Disc3 size={17} />, count: albumCount },
  ];

  return (
    <aside className="w-60 shrink-0 h-full flex flex-col border-r border-[#d49b38]/12 bg-[#110c09]/80 backdrop-blur-2xl px-4 py-6">
      {/* 品牌徽标 */}
      <div className="flex items-center gap-3 px-2 mb-8 group cursor-default">
        <div className="w-11 h-11 rounded-2xl overflow-hidden ring-1 ring-[#f4d382]/35 shadow-[0_8px_24px_rgba(212,155,56,0.22)] transition-transform duration-300 group-hover:scale-105 bg-[#152e1d]">
          <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-lg font-bold tracking-[0.08em] bg-gradient-to-r from-[#fae4a5] via-[#e2ab49] to-[#c4872b] bg-clip-text text-transparent">
            金丝楠音乐
          </h1>
          <p className="text-[10px] tracking-[0.22em] text-[#8d7c66] uppercase">
            Golden Nanmu
          </p>
        </div>
      </div>

      {/* 导航栏 */}
      <div className="px-2 mb-2 text-[10px] font-semibold tracking-[0.2em] text-[#756757] uppercase">
        曲库浏览
      </div>
      <nav className="flex-1 space-y-1.5">
        {navItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectView(item.id)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-[#d49b38]/22 via-[#d49b38]/10 to-transparent text-[#fae4a5] border border-[#d49b38]/30 shadow-[inset_0_1px_0_rgba(244,211,130,0.14)] font-medium'
                  : 'text-[#b8a894]/80 hover:text-[#f5efe6] hover:bg-[#d49b38]/8 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3">
                <span className={active ? 'text-[#f4d382]' : 'text-[#8c7b66]'}>{item.icon}</span>
                <span>{item.label}</span>
              </span>
              <span
                className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full ${
                  active
                    ? 'bg-[#d49b38]/25 text-[#fae4a5]'
                    : 'bg-white/5 text-[#756757]'
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </nav>

      {/* 底部曲库状态与设置 */}
      <div className="pt-4 mt-4 border-t border-[#d49b38]/12 space-y-2">
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1a140e]/80 border border-[#d49b38]/10">
          <div className="flex items-center gap-2 text-xs text-[#a99883]">
            <FolderSync size={14} className="text-[#d49b38]" />
            <span>已关联 {folderCount} 个目录</span>
          </div>
          <button
            onClick={onRescan}
            disabled={isScanning}
            title="重新扫描本地曲库"
            className="p-1.5 rounded-lg text-[#b8a894] hover:text-[#f4d382] hover:bg-[#d49b38]/12 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={13} className={isScanning ? 'animate-spin text-[#f4d382]' : ''} />
          </button>
        </div>

        <button
          onClick={onOpenSettings}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm text-[#b8a894] hover:text-[#fae4a5] hover:bg-[#d49b38]/10 border border-transparent hover:border-[#d49b38]/20 transition-all group cursor-pointer"
        >
          <Settings
            size={17}
            className="text-[#9e8970] group-hover:text-[#f4d382] group-hover:rotate-45 transition-all duration-500"
          />
          <span>软件设置</span>
        </button>
      </div>
    </aside>
  );
};
