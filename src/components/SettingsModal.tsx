import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Keyboard,
  Power,
  RefreshCw,
  RotateCcw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { exitApplication, isTauriRuntime } from '../services/tauriBridge';
import type { AppSettings, CacheStats, ShortcutAction, ShortcutEnvInfo } from '../types/music';
import { folderDisplayName, formatBytes } from '../utils/format';
import { keyboardEventToShortcut, SHORTCUT_LABELS } from '../utils/shortcuts';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  shortcutEnv: ShortcutEnvInfo;
  shortcutErrors: Partial<Record<ShortcutAction, string>>;
  libraryDirs: string[];
  isScanning: boolean;
  cacheStats: CacheStats;
  onToggleCloseToTray: () => void;
  onToggleAutoStart: () => void;
  onToggleShowLyricTimestamps: () => void;
  onToggleShowLyricTranslation: () => void;
  onChangeLyricOffsetMs: (nextMs: number) => void;
  onUpdateShortcut: (action: ShortcutAction, accelerator: string) => Promise<boolean>;
  onResetShortcuts: () => Promise<void>;
  onOpenWaylandShortcutConfig: () => Promise<void>;
  onImportDirectory: () => void;
  onRemoveDirectory: (dirPath: string) => void;
  onRescanLibrary: () => void;
  onClearCoverCache: () => void;
  onRecordingChange?: (recording: boolean) => void;
}

const SHORTCUT_ORDER: ShortcutAction[] = ['playPause', 'next', 'prev', 'volUp', 'volDown'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  shortcutEnv,
  shortcutErrors,
  libraryDirs,
  isScanning,
  cacheStats,
  onToggleCloseToTray,
  onToggleAutoStart,
  onToggleShowLyricTimestamps,
  onToggleShowLyricTranslation,
  onChangeLyricOffsetMs,
  onUpdateShortcut,
  onResetShortcuts,
  onOpenWaylandShortcutConfig,
  onImportDirectory,
  onRemoveDirectory,
  onRescanLibrary,
  onClearCoverCache,
  onRecordingChange,
}) => {
  const [recordingAction, setRecordingAction] = useState<ShortcutAction | null>(null);
  const [recordHint, setRecordHint] = useState<string | null>(null);

  useEffect(() => {
    onRecordingChange?.(recordingAction !== null);
  }, [recordingAction, onRecordingChange]);

  // Reset recording state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setRecordingAction(null);
      setRecordHint(null);
    }
  }, [isOpen]);

  // Window-level capture guarantees shortcut recording works regardless of DOM focus!
  useEffect(() => {
    if (!isOpen || !recordingAction) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const parsed = keyboardEventToShortcut(e);
      if (!parsed) return; // modifier-only press

      if (parsed.cancelled) {
        setRecordingAction(null);
        setRecordHint(null);
        return;
      }

      if (parsed.error) {
        setRecordHint(parsed.error);
        return;
      }

      if (parsed.accelerator) {
        setRecordHint(null);
        const actionToSave = recordingAction;
        setRecordingAction(null);
        void onUpdateShortcut(actionToSave, parsed.accelerator);
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isOpen, recordingAction, onUpdateShortcut]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center px-4">
      <div
        className="absolute inset-0 bg-black/75"
        onClick={onClose}
      />

      <div className="relative w-full max-w-2xl nanmu-panel rounded-[28px] overflow-hidden flex flex-col max-h-[88vh]">
        {/* 头部 */}
        <header className="px-7 py-5 border-b border-[#d49b38]/14 flex items-center justify-between bg-[#1c150e]/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[#d49b38]/15 text-[#f4d382]">
              <Settings size={20} />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#f5efe6] tracking-wider">
                软件设置
              </h3>
              <p className="text-[11px] text-[#8f7e69]">曲库目录、系统行为与全局快捷键</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full text-[#a6947e] hover:text-[#f5efe6] hover:bg-white/8 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        {/* 主体内容 */}
        <div className="flex-1 overflow-y-auto px-7 py-6 space-y-8 custom-scrollbar">
          {/* 1. 常规设置 */}
          <section className="space-y-3.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#9e8970]">
              常规行为
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10">
                <div>
                  <p className="text-sm font-medium text-[#f5efe6]">关闭窗口时隐藏到系统托盘</p>
                  <p className="text-xs text-[#8c7b66] mt-0.5">
                    点击右上角关闭按钮后保持后台播放，可从托盘重新唤起
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.closeToTray}
                  onClick={onToggleCloseToTray}
                  className={`w-12 h-6 rounded-full relative transition-colors cursor-pointer shrink-0 ${
                    settings.closeToTray ? 'bg-[#d49b38]' : 'bg-white/12'
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 rounded-full bg-[#fdf6e7] shadow transition-all ${
                      settings.closeToTray ? 'left-7' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10">
                <div>
                  <p className="text-sm font-medium text-[#f5efe6]">开机自动启动</p>
                  <p className="text-xs text-[#8c7b66] mt-0.5">随操作系统登录自动启动金丝楠音乐</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoStart}
                  onClick={onToggleAutoStart}
                  className={`w-12 h-6 rounded-full relative transition-colors cursor-pointer shrink-0 ${
                    settings.autoStart ? 'bg-[#d49b38]' : 'bg-white/12'
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 rounded-full bg-[#fdf6e7] shadow transition-all ${
                      settings.autoStart ? 'left-7' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10">
                <div>
                  <p className="text-sm font-medium text-[#f5efe6]">全屏歌词显示左侧时间点</p>
                  <p className="text-xs text-[#8c7b66] mt-0.5">
                    默认关闭保持歌词界面纯净；开启后在歌词左侧展示对应时间戳
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.showLyricTimestamps}
                  onClick={onToggleShowLyricTimestamps}
                  className={`w-12 h-6 rounded-full relative transition-colors cursor-pointer shrink-0 ${
                    settings.showLyricTimestamps ? 'bg-[#d49b38]' : 'bg-white/12'
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 rounded-full bg-[#fdf6e7] shadow transition-all ${
                      settings.showLyricTimestamps ? 'left-7' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10">
                <div>
                  <p className="text-sm font-medium text-[#f5efe6]">显示双语歌词翻译</p>
                  <p className="text-xs text-[#8c7b66] mt-0.5">
                    播放英文等外语歌曲时展示中文译文副行（也可在全屏歌词页右上角「译」一键切换）
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.showLyricTranslation}
                  onClick={onToggleShowLyricTranslation}
                  className={`w-12 h-6 rounded-full relative transition-colors cursor-pointer shrink-0 ${
                    settings.showLyricTranslation ? 'bg-[#d49b38]' : 'bg-white/12'
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 rounded-full bg-[#fdf6e7] shadow transition-all ${
                      settings.showLyricTranslation ? 'left-7' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10">
                <div>
                  <p className="text-sm font-medium text-[#f5efe6]">全局歌词时钟偏移校准</p>
                  <p className="text-xs text-[#8c7b66] mt-0.5">
                    用于适配蓝牙耳机或 Linux PipeWire / DAC 输出缓冲延迟（正值提前、负值延后）
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onChangeLyricOffsetMs(settings.lyricOffsetMs - 50)}
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-[#d49b38]/18 text-xs font-mono text-[#d8cab8] cursor-pointer"
                  >
                    -50ms
                  </button>
                  <span className="w-16 text-center text-xs font-mono tabular-nums font-semibold text-[#f4d382]">
                    {settings.lyricOffsetMs > 0
                      ? `+${settings.lyricOffsetMs}ms`
                      : `${settings.lyricOffsetMs}ms`}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeLyricOffsetMs(settings.lyricOffsetMs + 50)}
                    className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-[#d49b38]/18 text-xs font-mono text-[#d8cab8] cursor-pointer"
                  >
                    +50ms
                  </button>
                  {settings.lyricOffsetMs !== 0 && (
                    <button
                      type="button"
                      onClick={() => onChangeLyricOffsetMs(0)}
                      title="重置为 0ms"
                      className="p-1.5 rounded-lg text-[#9e8d77] hover:text-[#fae4a5] hover:bg-white/8 cursor-pointer"
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 2. 本地音乐目录 */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#9e8970]">
                本地曲库目录（递归扫描）
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={onRescanLibrary}
                  disabled={isScanning || libraryDirs.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-[#d49b38]/15 border border-[#d49b38]/15 text-xs text-[#d4c4b0] hover:text-[#fae4a5] disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <RefreshCw size={12} className={isScanning ? 'animate-spin' : ''} />
                  重新扫描
                </button>
                <button
                  onClick={onImportDirectory}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl nanmu-gold-btn text-xs font-bold cursor-pointer"
                >
                  <FolderOpen size={12} />
                  添加目录
                </button>
              </div>
            </div>

            {libraryDirs.length === 0 ? (
              <div className="p-4 rounded-2xl bg-white/[0.02] border border-dashed border-[#d49b38]/20 text-xs text-[#8c7b66] text-center">
                尚未关联本地目录。添加目录后将持久化保存，并自动递归扫描子文件夹内的音频文件。
              </div>
            ) : (
              <div className="space-y-2">
                {libraryDirs.map((dir) => (
                  <div
                    key={dir}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#f5efe6] truncate">
                        {folderDisplayName(dir)}
                      </p>
                      <p className="text-[11px] font-mono text-[#7a6b59] truncate" title={dir}>
                        {dir}
                      </p>
                    </div>
                    <button
                      onClick={() => onRemoveDirectory(dir)}
                      title="移除此目录"
                      className="p-1.5 rounded-lg text-[#8c7b66] hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. 全局快捷键 */}
          <section className="space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#9e8970]">
                全局快捷键
              </div>
              <button
                onClick={() => void onResetShortcuts()}
                className="flex items-center gap-1.5 text-xs text-[#b8a894] hover:text-[#fae4a5] transition-colors cursor-pointer"
              >
                <RotateCcw size={12} />
                恢复默认
              </button>
            </div>

            {shortcutEnv.isWayland && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#d49b38]/10 border border-[#d49b38]/28">
                <div className="flex items-start gap-2.5">
                  <Keyboard size={16} className="text-[#f4d382] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-[#fae4a5]">
                      {shortcutEnv.portalBound
                        ? '已启用 Linux Wayland 系统级全局快捷键'
                        : '检测到 Linux Wayland 桌面环境'}
                    </p>
                    <p className="text-[11px] text-[#cbbca9] mt-0.5 leading-relaxed">
                      {shortcutEnv.portalBound
                        ? '最小化到托盘或切换其他窗口时均可生效；如需修改系统热键，请点击右侧打开桌面快捷键设置。'
                        : 'Wayland 下应用后台全局快捷键需通过桌面系统弹窗授权；窗口聚焦时下方快捷键已可直接生效。'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onOpenWaylandShortcutConfig()}
                  className="shrink-0 flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl nanmu-gold-btn text-xs font-bold cursor-pointer"
                >
                  <ExternalLink size={12} />
                  {shortcutEnv.portalBound ? '系统快捷键设置' : '授权后台快捷键'}
                </button>
              </div>
            )}

            {recordHint && (
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/12 border border-amber-400/30 text-xs text-amber-200">
                <AlertTriangle size={14} className="shrink-0 text-amber-400" />
                <span>{recordHint}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SHORTCUT_ORDER.map((action) => {
                const isRec = recordingAction === action;
                const err = shortcutErrors[action];
                return (
                  <div
                    key={action}
                    className="p-3.5 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#e4d7c7]">
                        {SHORTCUT_LABELS[action].label}
                      </span>
                      {err && (
                        <span
                          title={err}
                          className="text-[10px] text-amber-400 flex items-center gap-1"
                        >
                          <AlertTriangle size={11} /> 冲突
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRecordHint(null);
                        setRecordingAction(isRec ? null : action);
                      }}
                      className={`w-full px-3 py-2 rounded-xl text-xs font-mono flex items-center justify-between border transition-colors cursor-pointer ${
                        isRec
                          ? 'bg-[#d49b38]/18 border-[#f4d382] text-[#fae4a5] ring-2 ring-[#d49b38]/25'
                          : err
                            ? 'bg-amber-950/35 border-amber-500/40 text-amber-300'
                            : 'bg-black/40 border-[#d49b38]/20 text-[#f4d382] hover:border-[#d49b38]/45'
                      }`}
                    >
                      <span className="truncate">
                        {isRec
                          ? '请按下组合键 (Esc 取消)...'
                          : shortcutEnv.isWayland && shortcutEnv.boundTriggers[action]
                            ? shortcutEnv.boundTriggers[action]
                            : settings.shortcuts[action]}
                      </span>
                      <span className="text-[10px] font-sans text-[#8c7b66] ml-2 shrink-0">
                        {isRec ? '录制中' : '修改'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. 封面缓存管理 */}
          <section className="space-y-3.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#9e8970]">
              封面缓存与存储
            </div>
            <div className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.03] border border-[#d49b38]/10">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-[#d49b38]/12 text-[#f4d382]">
                  <HardDrive size={16} />
                </div>
                <div>
                  <p className="text-sm font-medium text-[#f5efe6]">本地封面磁盘缓存</p>
                  <p className="text-xs text-[#8c7b66] mt-0.5">
                    当前缓存 {cacheStats.fileCount} 张封面 · 占用 {formatBytes(cacheStats.totalBytes)}
                  </p>
                </div>
              </div>
              <button
                onClick={onClearCoverCache}
                disabled={cacheStats.fileCount === 0}
                className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-rose-500/15 border border-white/10 hover:border-rose-400/30 text-xs text-[#d6c7b4] hover:text-rose-300 disabled:opacity-35 transition-colors cursor-pointer"
              >
                清理缓存
              </button>
            </div>
          </section>

          {/* 版本与退出 */}
          <section className="pt-4 border-t border-[#d49b38]/10 flex items-center justify-between">
            <div className="text-[11px] font-mono text-[#756757]">
              GOLDEN NANMU MUSIC v0.2.4
            </div>
            {isTauriRuntime() && (
              <button
                onClick={() => void exitApplication()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-rose-400/80 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
              >
                <Power size={13} />
                彻底退出软件
              </button>
            )}
          </section>
        </div>

        {/* 底部 */}
        <footer className="px-7 py-4 border-t border-[#d49b38]/12 bg-[#16110c]/80 flex justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-7 py-2.5 rounded-full nanmu-gold-btn text-xs font-bold active:scale-95 transition-transform cursor-pointer"
          >
            完成
          </button>
        </footer>
      </div>
    </div>
  );
};
