import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';
import { open } from '@tauri-apps/plugin-dialog';
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut';
import { openUrl } from '@tauri-apps/plugin-opener';
import { LazyStore } from '@tauri-apps/plugin-store';
import type {
  CacheStats,
  ReleaseUpdateInfo,
  ScanResult,
  ShortcutEnvInfo,
  ShortcutMap,
  ThemeMode,
} from '../types/music';
import { compareSemver } from '../utils/format';

const STORAGE_PREFIX = 'nanmu_music_';
const LEGACY_STORE_FILE = '.settings.dat';

export type StoreBucket = 'settings' | 'playback' | 'tracks';

const STORE_FILES: Record<StoreBucket, string> = {
  settings: 'settings.json',
  playback: 'playback.json',
  tracks: 'tracks_cache.json',
};

const storeInstances: Partial<Record<StoreBucket, LazyStore>> = {};
let legacyStoreInstance: LazyStore | null = null;
const migratedLegacyKeys = new Set<string>();

export const TRUSTED_RELEASE_URL_PREFIX =
  'https://github.com/PGD618/Golden-Nanmu-Wood-Music/';
export const DEFAULT_RELEASES_URL =
  'https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest';

export function isTrustedReleaseUrl(url?: string | null): boolean {
  return typeof url === 'string' && url.startsWith(TRUSTED_RELEASE_URL_PREFIX);
}

export interface MediaServerInfo {
  baseUrl: string;
  token: string;
}

let mediaServerInfo: MediaServerInfo | null = null;
let mediaServerInitPromise: Promise<MediaServerInfo | null> | null = null;

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function initMediaServer(): Promise<MediaServerInfo | null> {
  if (!isTauriRuntime()) return null;
  if (mediaServerInfo) return mediaServerInfo;
  if (!mediaServerInitPromise) {
    mediaServerInitPromise = invoke<MediaServerInfo>('get_media_server_info')
      .then((info) => {
        mediaServerInfo = info;
        return info;
      })
      .catch((err) => {
        console.warn('获取本地媒体流服务信息失败，将回退至 asset 协议:', err);
        mediaServerInitPromise = null;
        return null;
      });
  }
  return mediaServerInitPromise;
}

export async function registerMediaPaths(
  dirPaths: string[],
  filePaths?: string[],
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('register_media_paths', { dirPaths, filePaths });
  } catch (err) {
    console.warn('注册媒体访问路径失败:', err);
  }
}

export async function setMediaScope(
  dirPaths: string[],
  filePaths?: string[],
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('set_media_scope', { dirPaths, filePaths });
  } catch (err) {
    console.warn('更新媒体访问范围失败:', err);
  }
}

function resolveStoreBucket(key: string, explicit?: StoreBucket): StoreBucket {
  if (explicit) return explicit;
  if (key === 'playback_state_v1') return 'playback';
  if (key === 'tracks_cache_v2') return 'tracks';
  return 'settings';
}

function getStore(bucket: StoreBucket): LazyStore | null {
  if (!isTauriRuntime()) return null;
  if (!storeInstances[bucket]) {
    storeInstances[bucket] = new LazyStore(STORE_FILES[bucket]);
  }
  return storeInstances[bucket]!;
}

function getLegacyStore(): LazyStore | null {
  if (!isTauriRuntime()) return null;
  if (!legacyStoreInstance) {
    legacyStoreInstance = new LazyStore(LEGACY_STORE_FILE);
  }
  return legacyStoreInstance;
}

export async function storeGet<T>(key: string, bucket?: StoreBucket): Promise<T | null> {
  const resolvedBucket = resolveStoreBucket(key, bucket);
  const store = getStore(resolvedBucket);
  if (store) {
    try {
      const val = await store.get<T>(key);
      if (val !== undefined && val !== null) {
        return val;
      }

      // One-time transparent migration from legacy monolithic `.settings.dat`
      if (!migratedLegacyKeys.has(key)) {
        migratedLegacyKeys.add(key);
        const legacy = getLegacyStore();
        if (legacy) {
          try {
            const legacyVal = await legacy.get<T>(key);
            if (legacyVal !== undefined && legacyVal !== null) {
              await store.set(key, legacyVal);
              await store.save();
              return legacyVal;
            }
          } catch {
            // ignore missing legacy store on fresh installs
          }
        }
      }
      return null;
    } catch (err) {
      console.error(`[storeGet:${resolvedBucket}:${key}]`, err);
      return null;
    }
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function storeSet<T>(
  key: string,
  value: T,
  bucket?: StoreBucket,
): Promise<void> {
  const resolvedBucket = resolveStoreBucket(key, bucket);
  const store = getStore(resolvedBucket);
  if (store) {
    try {
      migratedLegacyKeys.add(key);
      await store.set(key, value);
      await store.save();
    } catch (err) {
      console.error(`[storeSet:${resolvedBucket}:${key}]`, err);
    }
    return;
  }
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(value));
  } catch {
    // ignore browser quota errors
  }
}

export function resolveAssetUrl(
  pathOrUrl?: string | null,
  revision?: number,
): string | undefined {
  if (!pathOrUrl) return undefined;
  if (
    pathOrUrl.startsWith('data:') ||
    pathOrUrl.startsWith('blob:') ||
    pathOrUrl.startsWith('http://') ||
    pathOrUrl.startsWith('https://') ||
    pathOrUrl.startsWith('asset://')
  ) {
    return pathOrUrl;
  }
  if (!isTauriRuntime()) return pathOrUrl;
  if (mediaServerInfo) {
    const revSuffix = revision && revision > 0 ? `&rev=${revision}` : '';
    return `${mediaServerInfo.baseUrl}/media?token=${encodeURIComponent(
      mediaServerInfo.token,
    )}&path=${encodeURIComponent(pathOrUrl)}${revSuffix}`;
  }
  return convertFileSrc(pathOrUrl);
}

export async function pickMusicDirectory(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    directory: true,
    multiple: false,
    title: '选择本地音乐文件夹',
  });
  return typeof selected === 'string' ? selected : null;
}

export async function scanMusicDirectories(dirPaths: string[]): Promise<ScanResult> {
  if (!isTauriRuntime()) {
    return { tracks: [], scannedDirs: dirPaths, missingDirs: [] };
  }
  return invoke<ScanResult>('scan_music_directories', { dirPaths });
}

export async function fetchTrackLyrics(trackPath: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>('get_track_lyrics', { trackPath });
}

export async function getCoverCacheStats(): Promise<CacheStats> {
  if (!isTauriRuntime()) return { fileCount: 0, totalBytes: 0 };
  return invoke<CacheStats>('get_cover_cache_stats');
}

export async function clearCoverCache(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>('clear_cover_cache');
}

export async function setCloseToTray(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_close_to_tray', { enabled });
}

export async function exitApplication(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('exit_app');
}

export async function revealInFileManager(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reveal_in_file_manager', { path });
}

export async function setWindowTheme(theme: ThemeMode): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('set_window_theme', { theme });
  } catch (err) {
    console.warn('同步原生窗口主题失败:', err);
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export async function checkLatestRelease(currentVersion: string): Promise<ReleaseUpdateInfo> {
  const res = await fetch(
    'https://api.github.com/repos/PGD618/Golden-Nanmu-Wood-Music/releases/latest',
    { headers: { Accept: 'application/vnd.github+json' } },
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    tag_name?: string;
    html_url?: string;
    published_at?: string;
  };
  const latestTag = (data.tag_name || currentVersion).replace(/^v/i, '');
  const safeReleaseUrl = isTrustedReleaseUrl(data.html_url)
    ? data.html_url!
    : DEFAULT_RELEASES_URL;
  return {
    latestVersion: latestTag,
    hasUpdate: compareSemver(latestTag, currentVersion) > 0,
    releaseUrl: safeReleaseUrl,
    publishedAt: data.published_at,
  };
}

export async function syncAutoStart(enabled: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const currentlyEnabled = await isEnabled();
    if (enabled && !currentlyEnabled) {
      await enable();
    } else if (!enabled && currentlyEnabled) {
      await disable();
    }
  } catch (err) {
    console.warn('同步开机自启动状态失败:', err);
  }
}

export async function unregisterAllShortcuts(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await unregisterAll();
  } catch (err) {
    console.warn('注销快捷键失败:', err);
  }
}

export async function registerShortcut(
  accelerator: string,
  handler: () => void,
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    await register(accelerator, (event) => {
      if (event.state === 'Pressed') {
        handler();
      }
    });
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export async function getShortcutEnvironment(): Promise<ShortcutEnvInfo> {
  if (!isTauriRuntime()) {
    return {
      platform: 'web',
      isWayland: false,
      portalAvailable: false,
      portalBound: false,
      boundTriggers: {},
    };
  }
  try {
    return await invoke<ShortcutEnvInfo>('get_shortcut_environment');
  } catch {
    return {
      platform: 'unknown',
      isWayland: false,
      portalAvailable: false,
      portalBound: false,
      boundTriggers: {},
    };
  }
}

export async function syncWaylandShortcuts(
  shortcuts: ShortcutMap,
  interactive: boolean,
): Promise<ShortcutEnvInfo | null> {
  if (!isTauriRuntime()) return null;
  return invoke<ShortcutEnvInfo>('sync_wayland_shortcuts', {
    shortcuts,
    interactive,
  });
}

export async function listenGlobalShortcutAction(
  handler: (actionId: string) => void,
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<string>('global-shortcut-action', (event) => {
    handler(event.payload);
  });
}

export async function listenWaylandShortcutsUpdated(
  handler: (triggers: Record<string, string>) => void,
): Promise<UnlistenFn | null> {
  if (!isTauriRuntime()) return null;
  return listen<Record<string, string>>('wayland-shortcuts-updated', (event) => {
    handler(event.payload);
  });
}
