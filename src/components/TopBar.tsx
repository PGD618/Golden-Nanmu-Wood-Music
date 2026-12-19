import React from 'react';
import { FolderOpen, Moon, RefreshCw, Search, Sun, X } from 'lucide-react';
import { isTauriRuntime } from '../services/tauriBridge';
import type { ThemeMode } from '../types/music';

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  theme: ThemeMode;
  onToggleTheme: () => void;
  hasTracks: boolean;
  isScanning: boolean;
  onRescan: () => void;
  onImportDirectory: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  searchQuery,
  onSearchChange,
  searchInputRef,
  theme,
  onToggleTheme,
  hasTracks,
  isScanning,
  onRescan,
  onImportDirectory,
}) => {
  return (
    <header className="h-[60px] px-6 border-b border-[var(--border-subtle)] bg-[var(--bg-topbar)] flex items-center justify-between gap-4 shrink-0">
      {/* 全局搜索框 */}
      <div className="relative flex-1 max-w-md">
        <Search
          size={14}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
        />
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="搜索歌曲、歌手、专辑或格式 (Ctrl+F)..."
          className="w-full pl-9 pr-8 py-2 rounded-full text-xs bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            title="清空搜索"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {/* 右侧快捷操作 + 主题切换 */}
      <div className="flex items-center gap-2 shrink-0">
        {hasTracks && isTauriRuntime() && (
          <button
            type="button"
            onClick={onRescan}
            disabled={isScanning}
            title="重新扫描本地曲库"
            className="p-2 rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-bright)] hover:border-[var(--border-medium)] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw size={14} className={isScanning ? 'animate-spin text-[var(--accent-light)]' : ''} />
          </button>
        )}

        <button
          type="button"
          onClick={onImportDirectory}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-full nanmu-gold-btn text-xs font-bold active:scale-95 transition-transform cursor-pointer"
        >
          <FolderOpen size={13} />
          <span>导入文件夹</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? '切换至宣纸暖木（浅色）' : '切换至深檀黑金（深色）'}
          aria-label={theme === 'dark' ? '切换至浅色主题' : '切换至深色主题'}
          className="p-2 rounded-full bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-bright)] hover:border-[var(--border-medium)] transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
};
