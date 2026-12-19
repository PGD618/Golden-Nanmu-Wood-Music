import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import {
  getShortcutEnvironment,
  listenGlobalShortcutAction,
  listenWaylandShortcutsUpdated,
  registerShortcut,
  setCloseToTray,
  setWindowTheme,
  storeGet,
  storeSet,
  syncAutoStart,
  syncWaylandShortcuts,
  unregisterAllShortcuts,
} from '../services/tauriBridge';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  type AppSettings,
  type ShortcutAction,
  type ShortcutEnvInfo,
  type ThemeMode,
  type ToastMessage,
} from '../types/music';
import { normalizeLegacyShortcut } from '../utils/shortcuts';
import type { PlayerControlActions } from './useAudioPlayer';

const KEY_CONFIG = 'config';

interface UseSettingsOptions {
  actionsRef: MutableRefObject<PlayerControlActions>;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

export function useSettings({ actionsRef, notify }: UseSettingsOptions) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [shortcutErrors, setShortcutErrors] = useState<Partial<Record<ShortcutAction, string>>>({});
  const [shortcutEnv, setShortcutEnv] = useState<ShortcutEnvInfo>({
    platform: 'unknown',
    isWayland: false,
    portalAvailable: false,
    portalBound: false,
    boundTriggers: {},
  });

  // Deduplicate rapid double-triggers (e.g. OS global shortcut + window keydown arriving together)
  const lastFiredRef = useRef<Partial<Record<ShortcutAction, number>>>({});

  const triggerAction = useCallback(
    (action: ShortcutAction) => {
      const now = Date.now();
      const prev = lastFiredRef.current[action] ?? 0;
      if (now - prev < 160) return;
      lastFiredRef.current[action] = now;

      switch (action) {
        case 'playPause':
          actionsRef.current.togglePlay();
          break;
        case 'next':
          actionsRef.current.handleNext();
          break;
        case 'prev':
          actionsRef.current.handlePrev();
          break;
        case 'volUp':
          actionsRef.current.stepVolume(0.1);
          break;
        case 'volDown':
          actionsRef.current.stepVolume(-0.1);
          break;
      }
    },
    [actionsRef],
  );

  const rebindShortcuts = useCallback(
    async (target: AppSettings, isWayland: boolean) => {
      if (isWayland) {
        // On Linux Wayland, global-hotkey X11 cannot grab keys across Wayland apps;
        // use XDG Desktop Portal GlobalShortcuts instead.
        setShortcutErrors({});
        try {
          const info = await syncWaylandShortcuts(target.shortcuts, false);
          if (info) setShortcutEnv(info);
        } catch (err) {
          console.warn('Wayland GlobalShortcuts 同步失败:', err);
        }
        return {};
      }

      await unregisterAllShortcuts();
      const errors: Partial<Record<ShortcutAction, string>> = {};

      const bindings: Array<[ShortcutAction, string]> = [
        ['playPause', target.shortcuts.playPause],
        ['next', target.shortcuts.next],
        ['prev', target.shortcuts.prev],
        ['volUp', target.shortcuts.volUp],
        ['volDown', target.shortcuts.volDown],
      ];

      for (const [action, accelerator] of bindings) {
        if (!accelerator) continue;
        const err = await registerShortcut(accelerator, () => triggerAction(action));
        if (err) {
          errors[action] = err;
        }
      }

      setShortcutErrors(errors);
      return errors;
    },
    [triggerAction],
  );

  // Listen for Wayland Portal global shortcut activation & trigger change events
  useEffect(() => {
    let disposed = false;
    let unlistenAction: (() => void) | null = null;
    let unlistenUpdated: (() => void) | null = null;

    const setupListeners = async () => {
      const actionUnlisten = await listenGlobalShortcutAction((actionId) => {
        if (
          actionId === 'playPause' ||
          actionId === 'next' ||
          actionId === 'prev' ||
          actionId === 'volUp' ||
          actionId === 'volDown'
        ) {
          triggerAction(actionId);
        }
      });
      if (disposed) {
        actionUnlisten?.();
        return;
      }
      unlistenAction = actionUnlisten;

      const updatedUnlisten = await listenWaylandShortcutsUpdated((triggers) => {
        setShortcutEnv((prev) => ({
          ...prev,
          portalBound: Object.keys(triggers).length > 0,
          boundTriggers: triggers,
        }));
      });
      if (disposed) {
        updatedUnlisten?.();
        return;
      }
      unlistenUpdated = updatedUnlisten;
    };

    void setupListeners();
    return () => {
      disposed = true;
      unlistenAction?.();
      unlistenUpdated?.();
    };
  }, [triggerAction]);

  // Always hydrate AND bind shortcuts on initial mount
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const [saved, env] = await Promise.all([
        storeGet<Partial<AppSettings>>(KEY_CONFIG),
        getShortcutEnvironment(),
      ]);
      if (!mounted) return;

      setShortcutEnv(env);

      const mergedShortcuts = {
        ...DEFAULT_SHORTCUTS,
        ...(saved?.shortcuts ?? {}),
      };
      (Object.keys(mergedShortcuts) as ShortcutAction[]).forEach((k) => {
        mergedShortcuts[k] = normalizeLegacyShortcut(mergedShortcuts[k]);
      });

      const effective: AppSettings = {
        theme: saved?.theme === 'light' ? 'light' : DEFAULT_SETTINGS.theme,
        sidebarCollapsed: saved?.sidebarCollapsed ?? DEFAULT_SETTINGS.sidebarCollapsed,
        closeToTray: saved?.closeToTray ?? DEFAULT_SETTINGS.closeToTray,
        autoStart: saved?.autoStart ?? DEFAULT_SETTINGS.autoStart,
        showLyricTimestamps: saved?.showLyricTimestamps ?? DEFAULT_SETTINGS.showLyricTimestamps,
        showLyricTranslation: saved?.showLyricTranslation ?? DEFAULT_SETTINGS.showLyricTranslation,
        lyricOffsetMs:
          typeof saved?.lyricOffsetMs === 'number' && Number.isFinite(saved.lyricOffsetMs)
            ? Math.max(-2000, Math.min(2000, Math.round(saved.lyricOffsetMs)))
            : DEFAULT_SETTINGS.lyricOffsetMs,
        fadeDurationMs:
          typeof saved?.fadeDurationMs === 'number' && Number.isFinite(saved.fadeDurationMs)
            ? Math.max(0, Math.min(2000, Math.round(saved.fadeDurationMs)))
            : DEFAULT_SETTINGS.fadeDurationMs,
        shortcuts: mergedShortcuts,
      };

      document.documentElement.dataset.theme = effective.theme;
      setSettings(effective);
      await setWindowTheme(effective.theme);
      await setCloseToTray(effective.closeToTray);
      await rebindShortcuts(effective, env.isWayland);
    };

    void init();
    return () => {
      mounted = false;
      void unregisterAllShortcuts();
    };
  }, [rebindShortcuts]);

  const applySettings = useCallback(
    async (next: AppSettings, options?: { syncStartup?: boolean; rebind?: boolean; syncTheme?: boolean }) => {
      if (options?.syncTheme) {
        document.documentElement.dataset.theme = next.theme;
      }
      setSettings(next);
      await storeSet(KEY_CONFIG, next);
      await setCloseToTray(next.closeToTray);

      if (options?.syncTheme) {
        await setWindowTheme(next.theme);
      }

      if (options?.syncStartup) {
        await syncAutoStart(next.autoStart);
      }

      if (options?.rebind) {
        const errors = await rebindShortcuts(next, shortcutEnv.isWayland);
        const failedCount = Object.keys(errors).length;
        if (failedCount > 0) {
          notify(`有 ${failedCount} 个快捷键注册冲突，请更换按键组合`, 'warning');
        }
      }
    },
    [notify, rebindShortcuts, shortcutEnv.isWayland],
  );

  const setTheme = useCallback(
    async (theme: ThemeMode) => {
      await applySettings({ ...settings, theme }, { syncTheme: true });
    },
    [applySettings, settings],
  );

  const toggleTheme = useCallback(async () => {
    const nextTheme: ThemeMode = settings.theme === 'dark' ? 'light' : 'dark';
    await applySettings({ ...settings, theme: nextTheme }, { syncTheme: true });
  }, [applySettings, settings]);

  const toggleSidebarCollapsed = useCallback(async () => {
    await applySettings({ ...settings, sidebarCollapsed: !settings.sidebarCollapsed });
  }, [applySettings, settings]);

  const setFadeDurationMs = useCallback(
    async (nextMs: number) => {
      const clamped = Math.max(0, Math.min(2000, Math.round(nextMs)));
      await applySettings({ ...settings, fadeDurationMs: clamped });
    },
    [applySettings, settings],
  );

  const toggleCloseToTray = useCallback(async () => {
    await applySettings({ ...settings, closeToTray: !settings.closeToTray });
  }, [applySettings, settings]);

  const toggleAutoStart = useCallback(async () => {
    await applySettings({ ...settings, autoStart: !settings.autoStart }, { syncStartup: true });
  }, [applySettings, settings]);

  const toggleShowLyricTimestamps = useCallback(async () => {
    await applySettings({ ...settings, showLyricTimestamps: !settings.showLyricTimestamps });
  }, [applySettings, settings]);

  const toggleShowLyricTranslation = useCallback(async () => {
    await applySettings({ ...settings, showLyricTranslation: !settings.showLyricTranslation });
  }, [applySettings, settings]);

  const setLyricOffsetMs = useCallback(
    async (nextMs: number) => {
      const clamped = Math.max(-2000, Math.min(2000, Math.round(nextMs)));
      await applySettings({ ...settings, lyricOffsetMs: clamped });
    },
    [applySettings, settings],
  );

  const updateShortcut = useCallback(
    async (action: ShortcutAction, accelerator: string) => {
      const duplicate = (Object.entries(settings.shortcuts) as Array<[ShortcutAction, string]>).find(
        ([k, v]) => k !== action && v.toLowerCase() === accelerator.toLowerCase(),
      );
      if (duplicate) {
        notify(`快捷键 ${accelerator} 已被占用，请使用其他组合`, 'warning');
        return false;
      }

      const next: AppSettings = {
        ...settings,
        shortcuts: {
          ...settings.shortcuts,
          [action]: accelerator,
        },
      };
      await applySettings(next, { rebind: true });
      notify(`已将快捷键更新为 ${accelerator}`, 'success');
      return true;
    },
    [applySettings, notify, settings],
  );

  const resetShortcuts = useCallback(async () => {
    const next: AppSettings = {
      ...settings,
      shortcuts: { ...DEFAULT_SHORTCUTS },
    };
    await applySettings(next, { rebind: true });
    notify('已恢复默认全局快捷键', 'success');
  }, [applySettings, notify, settings]);

  const openWaylandShortcutConfig = useCallback(async () => {
    try {
      const info = await syncWaylandShortcuts(settings.shortcuts, true);
      if (info) {
        setShortcutEnv(info);
        if (info.portalBound) {
          notify('已同步 Wayland 系统全局快捷键', 'success');
        } else {
          notify('请在弹出的系统窗口中允许并配置全局快捷键', 'info');
        }
      }
    } catch (err) {
      notify(
        `无法打开 Wayland 系统快捷键配置：${err instanceof Error ? err.message : String(err)}`,
        'error',
      );
    }
  }, [notify, settings.shortcuts]);

  return {
    settings,
    shortcutEnv,
    shortcutErrors,
    triggerAction,
    setTheme,
    toggleTheme,
    toggleSidebarCollapsed,
    setFadeDurationMs,
    toggleCloseToTray,
    toggleAutoStart,
    toggleShowLyricTimestamps,
    toggleShowLyricTranslation,
    setLyricOffsetMs,
    updateShortcut,
    resetShortcuts,
    openWaylandShortcutConfig,
  };
}
