import React from 'react';
import {
  Disc3,
  FolderSync,
  Info,
  ListMusic,
  Mic2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Settings,
} from 'lucide-react';
import logo from '../assets/logo.png';
import type { NavView } from '../types/music';

interface SidebarProps {
  activeView: NavView;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectView: (view: NavView) => void;
  totalTracks: number;
  artistCount: number;
  albumCount: number;
  folderCount: number;
  isScanning: boolean;
  onRescan: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  collapsed,
  onToggleCollapse,
  onSelectView,
  totalTracks,
  artistCount,
  albumCount,
  folderCount,
  isScanning,
  onRescan,
}) => {
  const libraryItems: Array<{
    id: NavView;
    label: string;
    icon: React.ReactNode;
    count: number;
  }> = [
    { id: 'all', label: '全部音乐', icon: <ListMusic size={17} />, count: totalTracks },
    { id: 'artists', label: '歌手列表', icon: <Mic2 size={17} />, count: artistCount },
    { id: 'albums', label: '专辑典藏', icon: <Disc3 size={17} />, count: albumCount },
  ];

  const systemItems: Array<{
    id: NavView;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'settings', label: '软件设置', icon: <Settings size={17} /> },
    { id: 'about', label: '关于', icon: <Info size={17} /> },
  ];

  return (
    <aside
      className={`${
        collapsed ? 'w-[74px] px-2.5' : 'w-[240px] px-3.5'
      } shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] py-5`}
    >
      {/* 品牌徽标 + 折叠切换 */}
      <div
        className={`flex items-center mb-7 ${
          collapsed ? 'flex-col gap-2.5 justify-center' : 'justify-between gap-2 px-1.5'
        }`}
      >
        <div
          onClick={() => onSelectView('all')}
          title="金丝楠音乐"
          className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
        >
          <div className="w-10 h-10 rounded-2xl overflow-hidden shrink-0 ring-1 ring-[var(--border-strong)] shadow-[0_6px_18px_rgba(212,155,56,0.2)] bg-[#152e1d]">
            <img src={logo} alt="金丝楠音乐" className="w-full h-full object-cover" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <h1 className="font-display text-[17px] font-bold tracking-[0.08em] nanmu-brand-text truncate">
                金丝楠音乐
              </h1>
              <p className="text-[10px] tracking-[0.14em] text-[var(--text-faint)] uppercase truncate">
                Golden Nanmu
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? '展开侧边栏' : '收起侧边栏'}
          aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
          className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--accent-bright)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer shrink-0"
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      {/* 曲库导航 */}
      {!collapsed && (
        <div className="px-2.5 mb-2 text-[10px] font-semibold tracking-[0.2em] text-[var(--text-faint)] uppercase">
          本地曲库
        </div>
      )}
      <nav className="flex-1 space-y-1">
        {libraryItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              title={collapsed ? `${item.label} (${item.count})` : undefined}
              className={`w-full flex items-center ${
                collapsed ? 'justify-center px-0 py-2.5' : 'justify-between px-3 py-2.5'
              } rounded-xl text-sm transition-colors cursor-pointer border ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-bright)] border-[var(--border-medium)] font-medium'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle-hover)] border-transparent'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className={active ? 'text-[var(--accent-light)]' : 'text-[var(--text-muted)]'}>
                  {item.icon}
                </span>
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && (
                <span
                  className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full ${
                    active
                      ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-faint)]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 底部曲库同步状态与系统页导航 */}
      <div className="pt-3 mt-3 border-t border-[var(--border-subtle)] space-y-1.5">
        {collapsed ? (
          <button
            type="button"
            onClick={onRescan}
            disabled={isScanning}
            title={`已关联 ${folderCount} 个目录 · 点击重新扫描`}
            className="w-full flex items-center justify-center py-2.5 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent-light)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={15} className={isScanning ? 'animate-spin' : ''} />
          </button>
        ) : (
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] mb-2">
            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] min-w-0">
              <FolderSync size={14} className="text-[var(--accent)] shrink-0" />
              <span className="truncate">已关联 {folderCount} 个目录</span>
            </div>
            <button
              type="button"
              onClick={onRescan}
              disabled={isScanning}
              title="重新扫描本地曲库"
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-bright)] hover:bg-[var(--accent-soft)] transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw size={13} className={isScanning ? 'animate-spin text-[var(--accent-light)]' : ''} />
            </button>
          </div>
        )}

        {systemItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center ${
                collapsed ? 'justify-center px-0 py-2.5' : 'gap-3 px-3 py-2.5'
              } rounded-xl text-sm transition-colors cursor-pointer border ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-bright)] border-[var(--border-medium)] font-medium'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle-hover)] border-transparent'
              }`}
            >
              <span className={active ? 'text-[var(--accent-light)]' : 'text-[var(--text-muted)]'}>
                {item.icon}
              </span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </div>
    </aside>
  );
};
