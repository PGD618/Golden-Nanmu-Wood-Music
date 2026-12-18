import { useCallback, useEffect, useState, type MutableRefObject } from 'react';
import {
  registerShortcut,
  setCloseToTray,
  storeGet,
  storeSet,
  syncAutoStart,
  unregisterAllShortcuts,
} from '../services/tauriBridge';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  type AppSettings,
  type ShortcutAction,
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

  const rebindShortcuts = useCallback(
    async (target: AppSettings) => {
      await unregisterAllShortcuts();
      const errors: Partial<Record<ShortcutAction, string>> = {};

      const bindings: Array<[ShortcutAction, string, () => void]> = [
        ['playPause', target.shortcuts.playPause, () => actionsRef.current.togglePlay()],
        ['next', target.shortcuts.next, () => actionsRef.current.handleNext()],
        ['prev', target.shortcuts.prev, () => actionsRef.current.handlePrev()],
        ['volUp', target.shortcuts.volUp, () => actionsRef.current.stepVolume(0.1)],
        ['volDown', target.shortcuts.volDown, () => actionsRef.current.stepVolume(-0.1)],
      ];

      for (const [action, accelerator, handler] of bindings) {
        if (!accelerator) continue;
        const err = await registerShortcut(accelerator, handler);
        if (err) {
          errors[action] = err;
        }
      }

      setShortcutErrors(errors);
      return errors;
    },
    [actionsRef],
  );

  // Always hydrate AND bind shortcuts on initial mount (fixes Bug #1: first-run shortcuts not bound)
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      const saved = await storeGet<Partial<AppSettings>>(KEY_CONFIG);
      if (!mounted) return;

      const mergedShortcuts = {
        ...DEFAULT_SHORTCUTS,
        ...(saved?.shortcuts ?? {}),
      };
      (Object.keys(mergedShortcuts) as ShortcutAction[]).forEach((k) => {
        mergedShortcuts[k] = normalizeLegacyShortcut(mergedShortcuts[k]);
      });

      const effective: AppSettings = {
        closeToTray: saved?.closeToTray ?? DEFAULT_SETTINGS.closeToTray,
        autoStart: saved?.autoStart ?? DEFAULT_SETTINGS.autoStart,
        shortcuts: mergedShortcuts,
      };

      setSettings(effective);
      await setCloseToTray(effective.closeToTray);
      await rebindShortcuts(effective);
    };

    void init();
    return () => {
      mounted = false;
      void unregisterAllShortcuts();
    };
  }, [rebindShortcuts]);

  const applySettings = useCallback(
    async (next: AppSettings, options?: { syncStartup?: boolean; rebind?: boolean }) => {
      setSettings(next);
      await storeSet(KEY_CONFIG, next);
      await setCloseToTray(next.closeToTray);

      if (options?.syncStartup) {
        await syncAutoStart(next.autoStart);
      }

      if (options?.rebind) {
        const errors = await rebindShortcuts(next);
        const failedCount = Object.keys(errors).length;
        if (failedCount > 0) {
          notify(`有 ${failedCount} 个快捷键注册冲突，请更换按键组合`, 'warning');
        }
      }
    },
    [notify, rebindShortcuts],
  );

  const toggleCloseToTray = useCallback(async () => {
    const next = { ...settings, closeToTray: !settings.closeToTray };
    await applySettings(next);
  }, [applySettings, settings]);

  const toggleAutoStart = useCallback(async () => {
    const next = { ...settings, autoStart: !settings.autoStart };
    await applySettings(next, { syncStartup: true });
  }, [applySettings, settings]);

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

  return {
    settings,
    shortcutErrors,
    toggleCloseToTray,
    toggleAutoStart,
    updateShortcut,
    resetShortcuts,
  };
}
