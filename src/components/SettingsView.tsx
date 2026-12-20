import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Keyboard,
  Moon,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings,
  Sun,
  Trash2,
} from 'lucide-react';
import { isValidSyncEndpoint } from '../services/myWebSync';
import { exitApplication, isTauriRuntime } from '../services/tauriBridge';
import type {
  AppSettings,
  CacheStats,
  ShortcutAction,
  ShortcutEnvInfo,
  ThemeMode,
} from '../types/music';
import { folderDisplayName, formatBytes } from '../utils/format';
import { keyboardEventToShortcut, SHORTCUT_LABELS } from '../utils/shortcuts';

interface SettingsViewProps {
  settings: AppSettings;
  shortcutEnv: ShortcutEnvInfo;
  shortcutErrors: Partial<Record<ShortcutAction, string>>;
  libraryDirs: string[];
  isScanning: boolean;
  cacheStats: CacheStats;
  onSelectTheme: (theme: ThemeMode) => void;
  onToggleSidebarCollapsed: () => void;
  onToggleCloseToTray: () => void;
  onToggleAutoStart: () => void;
  onChangeFadeDurationMs: (ms: number) => void;
  onToggleShowLyricTimestamps: () => void;
  onToggleShowLyricTranslation: () => void;
  onChangeLyricOffsetMs: (nextMs: number) => void;
  onToggleSyncEnabled: () => void;
  onChangeSyncEndpoint: (endpoint: string) => void;
  onChangeSyncToken: (token: string) => void;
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

const FADE_PRESETS: Array<{ ms: number; label: string }> = [
  { ms: 0, label: '关闭' },
  { ms: 250, label: '轻柔 250ms' },
  { ms: 500, label: '舒适 500ms' },
  { ms: 900, label: '悠长 900ms' },
];

const ToggleSwitch: React.FC<{ checked: boolean; onToggle: () => void; label: string }> = ({
  checked,
  onToggle,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    onClick={onToggle}
    className={`w-12 h-6 rounded-full relative transition-colors cursor-pointer shrink-0 ${
      checked ? 'bg-[var(--accent)]' : 'bg-[var(--bg-switch-off)]'
    }`}
  >
    <span
      className={`absolute top-1 w-4 h-4 rounded-full bg-[#fdf6e7] shadow transition-[left] duration-200 ${
        checked ? 'left-7' : 'left-1'
      }`}
    />
  </button>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  shortcutEnv,
  shortcutErrors,
  libraryDirs,
  isScanning,
  cacheStats,
  onSelectTheme,
  onToggleSidebarCollapsed,
  onToggleCloseToTray,
  onToggleAutoStart,
  onChangeFadeDurationMs,
  onToggleShowLyricTimestamps,
  onToggleShowLyricTranslation,
  onChangeLyricOffsetMs,
  onToggleSyncEnabled,
  onChangeSyncEndpoint,
  onChangeSyncToken,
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
  const [endpointDraft, setEndpointDraft] = useState(settings.syncEndpoint);
  const [tokenDraft, setTokenDraft] = useState(settings.syncToken);

  useEffect(() => {
    setEndpointDraft(settings.syncEndpoint);
  }, [settings.syncEndpoint]);

  useEffect(() => {
    setTokenDraft(settings.syncToken);
  }, [settings.syncToken]);

  const trimmedEndpoint = endpointDraft.trim();
  const endpointValid = !trimmedEndpoint || isValidSyncEndpoint(trimmedEndpoint);

  useEffect(() => {
    onRecordingChange?.(recordingAction !== null);
    return () => {
      onRecordingChange?.(false);
    };
  }, [recordingAction, onRecordingChange]);

  useEffect(() => {
    if (!recordingAction) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const parsed = keyboardEventToShortcut(e);
      if (!parsed) return;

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
  }, [recordingAction, onUpdateShortcut]);

  return (
    <section className="flex-1 overflow-y-auto custom-scrollbar">
      <div className="max-w-4xl mx-auto px-7 py-6 pb-10 space-y-8">
        {/* 页头 */}
        <header className="flex items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-light)] border border-[var(--border-subtle)]">
              <Settings size={20} />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-wide">
                软件设置
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                外观主题、音频淡入淡出、歌词校准、本地曲库与全局快捷键
              </p>
            </div>
          </div>

          {isTauriRuntime() && (
            <button
              type="button"
              onClick={() => void exitApplication()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/25 text-xs font-medium text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Power size={13} />
              彻底退出
            </button>
          )}
        </header>

        {/* 1. 外观与系统行为 */}
        <section className="space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--text-faint)]">
            外观与系统行为
          </h3>
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">界面主题</p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  在沉稳的「深檀黑金」与温润的「宣纸暖木」之间自由切换
                </p>
              </div>
              <div className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectTheme('dark')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    settings.theme === 'dark'
                      ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Moon size={13} />
                  深檀黑金
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTheme('light')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    settings.theme === 'light'
                      ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Sun size={13} />
                  宣纸暖木
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">默认收起侧边栏</p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    以图标模式精简左侧导航，留出更大曲库视野
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.sidebarCollapsed}
                  onToggle={onToggleSidebarCollapsed}
                  label="默认收起侧边栏"
                />
              </div>

              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">关闭窗口时隐藏到系统托盘</p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    关闭窗口后保持后台播放，可从托盘随时唤起
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.closeToTray}
                  onToggle={onToggleCloseToTray}
                  label="关闭窗口时隐藏到系统托盘"
                />
              </div>

              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] md:col-span-2">
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">开机自动启动</p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    随操作系统登录自动启动金丝楠音乐
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.autoStart}
                  onToggle={onToggleAutoStart}
                  label="开机自动启动"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 2. 播放与淡入淡出 */}
        <section className="space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--text-faint)]">
            播放与听感
          </h3>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">柔和淡入淡出</p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                播放、暂停、切歌与自然结束时平滑过渡音量，消除硬起停突兀感
              </p>
            </div>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0">
              {FADE_PRESETS.map((preset) => {
                const active = settings.fadeDurationMs === preset.ms;
                return (
                  <button
                    key={preset.ms}
                    type="button"
                    onClick={() => onChangeFadeDurationMs(preset.ms)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft-strong)] text-[var(--accent-bright)] font-semibold'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. 歌词与同步 */}
        <section className="space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--text-faint)]">
            歌词显示与校准
          </h3>
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">全屏歌词显示左侧时间点</p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    默认关闭保持画面纯净；开启后在歌词左侧展示时间戳
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.showLyricTimestamps}
                  onToggle={onToggleShowLyricTimestamps}
                  label="全屏歌词显示左侧时间点"
                />
              </div>

              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">显示双语歌词翻译</p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    播放外语双语歌词时展示译文副行（全屏页右上角也可一键切换）
                  </p>
                </div>
                <ToggleSwitch
                  checked={settings.showLyricTranslation}
                  onToggle={onToggleShowLyricTranslation}
                  label="显示双语歌词翻译"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">全局歌词时钟偏移校准</p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  补偿蓝牙耳机、外置 DAC 或 Linux PipeWire 缓冲延迟（正值提前、负值延后）
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeLyricOffsetMs(settings.lyricOffsetMs - 200)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-mono text-[var(--text-secondary)] cursor-pointer"
                >
                  -200
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLyricOffsetMs(settings.lyricOffsetMs - 50)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-mono text-[var(--text-secondary)] cursor-pointer"
                >
                  -50
                </button>
                <span className="w-16 text-center text-xs font-mono tabular-nums font-semibold text-[var(--accent-bright)]">
                  {settings.lyricOffsetMs > 0
                    ? `+${settings.lyricOffsetMs}ms`
                    : `${settings.lyricOffsetMs}ms`}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeLyricOffsetMs(settings.lyricOffsetMs + 50)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-mono text-[var(--text-secondary)] cursor-pointer"
                >
                  +50
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLyricOffsetMs(settings.lyricOffsetMs + 200)}
                  className="px-2 py-1.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--accent-soft)] text-xs font-mono text-[var(--text-secondary)] cursor-pointer"
                >
                  +200
                </button>
                {settings.lyricOffsetMs !== 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeLyricOffsetMs(0)}
                    title="重置为 0ms"
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--accent-bright)] hover:bg-[var(--bg-subtle-hover)] cursor-pointer"
                  >
                    <RotateCcw size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 4. 本地曲库目录与封面缓存 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--text-faint)]">
              本地曲库目录与封面缓存
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRescanLibrary}
                disabled={isScanning || libraryDirs.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] hover:bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--accent-bright)] disabled:opacity-40 transition-colors cursor-pointer"
              >
                <RefreshCw size={12} className={isScanning ? 'animate-spin' : ''} />
                重新扫描
              </button>
              <button
                type="button"
                onClick={onImportDirectory}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl nanmu-gold-btn text-xs font-bold cursor-pointer"
              >
                <FolderOpen size={12} />
                添加目录
              </button>
            </div>
          </div>

          {libraryDirs.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-dashed border-[var(--border-medium)] text-xs text-[var(--text-muted)] text-center">
              尚未关联本地目录。添加目录后将持久化保存，并自动递归扫描子文件夹内的音频文件与真实音质参数。
            </div>
          ) : (
            <div className="space-y-2">
              {libraryDirs.map((dir) => (
                <div
                  key={dir}
                  className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {folderDisplayName(dir)}
                    </p>
                    <p className="text-[11px] font-mono text-[var(--text-faint)] truncate" title={dir}>
                      {dir}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveDirectory(dir)}
                    title="移除此目录"
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-light)]">
                <HardDrive size={16} />
              </div>
              <div>
                <p className="text-sm font-medium text-[var(--text-primary)]">本地封面磁盘缓存</p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  当前缓存 {cacheStats.fileCount} 张封面 · 占用 {formatBytes(cacheStats.totalBytes)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearCoverCache}
              disabled={cacheStats.fileCount === 0}
              className="px-3.5 py-2 rounded-xl bg-[var(--bg-subtle)] hover:bg-rose-500/12 border border-[var(--border-subtle)] hover:border-rose-400/35 text-xs text-[var(--text-secondary)] hover:text-rose-500 disabled:opacity-35 transition-colors cursor-pointer"
            >
              清理缓存
            </button>
          </div>
        </section>

        {/* 5. 全局快捷键 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--text-faint)]">
              全局快捷键
            </h3>
            <button
              type="button"
              onClick={() => void onResetShortcuts()}
              className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--accent-bright)] transition-colors cursor-pointer"
            >
              <RotateCcw size={12} />
              恢复默认
            </button>
          </div>

          {shortcutEnv.isWayland && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[var(--accent-soft)] border border-[var(--border-medium)]">
              <div className="flex items-start gap-2.5">
                <Keyboard size={16} className="text-[var(--accent-light)] shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-[var(--accent-bright)]">
                    {shortcutEnv.portalBound
                      ? '已启用 Linux Wayland 系统级全局快捷键'
                      : '检测到 Linux Wayland 桌面环境'}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    {shortcutEnv.portalBound
                      ? '最小化到托盘或切换其他窗口时均可生效；如需修改系统热键，可点击右侧打开桌面快捷键设置。'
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
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-700 dark:text-amber-200">
              <AlertTriangle size={14} className="shrink-0 text-amber-500" />
              <span>{recordHint}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {SHORTCUT_ORDER.map((action) => {
              const isRec = recordingAction === action;
              const err = shortcutErrors[action];
              return (
                <div
                  key={action}
                  className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {SHORTCUT_LABELS[action].label}
                    </span>
                    {err && (
                      <span
                        title={err}
                        className="text-[10px] text-amber-500 flex items-center gap-1"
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
                        ? 'bg-[var(--accent-soft-strong)] border-[var(--border-strong)] text-[var(--accent-bright)] ring-2 ring-[var(--accent-soft)]'
                        : err
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-600 dark:text-amber-300'
                          : 'bg-[var(--bg-input)] border-[var(--border-subtle)] text-[var(--accent-bright)] hover:border-[var(--border-medium)]'
                    }`}
                  >
                    <span className="truncate">
                      {isRec
                        ? '请按下组合键 (Esc 取消)...'
                        : shortcutEnv.isWayland && shortcutEnv.boundTriggers[action]
                          ? shortcutEnv.boundTriggers[action]
                          : settings.shortcuts[action]}
                    </span>
                    <span className="text-[10px] font-sans text-[var(--text-muted)] ml-2 shrink-0">
                      {isRec ? '录制中' : '修改'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* 6. 同步听歌状态到 my-web（默认关闭、隐私脱敏） */}
        <section className="space-y-3">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.2em] text-[var(--text-faint)]">
            扩展同步（可选）
          </h3>
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-light)] shrink-0 mt-0.5">
                  <Radio size={16} />
                </div>
                <div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    同步听歌状态到 my-web
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    默认关闭以保持纯粹离线体验。开启后仅在切歌或播控切换时节流推送脱敏元数据（曲名、歌手、专辑、音质徽标、时长与播放状态），绝不上传本地路径、封面路径或媒体服务令牌。
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.syncEnabled}
                onToggle={onToggleSyncEnabled}
                label="同步听歌状态到 my-web"
              />
            </div>

            {settings.syncEnabled && (
              <div className="pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="nanmu-sync-endpoint"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    同步接口地址 (HTTPS / 本地回环)
                  </label>
                  <input
                    id="nanmu-sync-endpoint"
                    type="url"
                    value={endpointDraft}
                    onChange={(e) => setEndpointDraft(e.target.value)}
                    onBlur={() => {
                      const next = endpointDraft.trim();
                      if (next !== settings.syncEndpoint) {
                        onChangeSyncEndpoint(next);
                      }
                    }}
                    placeholder="https://your-site.example/api/now-playing"
                    className={`w-full px-3 py-2 rounded-xl text-xs font-mono bg-[var(--bg-input)] border text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors ${
                      endpointValid
                        ? 'border-[var(--border-subtle)] focus:border-[var(--border-strong)]'
                        : 'border-amber-500/60 focus:border-amber-500'
                    }`}
                  />
                  {!endpointValid && (
                    <p className="text-[11px] text-amber-500">
                      请输入有效的 https:// 地址（或本地调试用 http://127.0.0.1 / http://localhost）
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="nanmu-sync-token"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    接口鉴权令牌 (Bearer Token，可选)
                  </label>
                  <input
                    id="nanmu-sync-token"
                    type="password"
                    autoComplete="off"
                    value={tokenDraft}
                    onChange={(e) => setTokenDraft(e.target.value)}
                    onBlur={() => {
                      const next = tokenDraft.trim();
                      if (next !== settings.syncToken) {
                        onChangeSyncToken(next);
                      }
                    }}
                    placeholder="留空则不附带 Authorization 头"
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-colors"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </section>
  );
};
