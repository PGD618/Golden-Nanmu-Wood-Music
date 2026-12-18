import { useCallback, useEffect, useMemo, useState } from 'react';
import { createDemoTracks } from '../services/demoData';
import {
  clearCoverCache,
  getCoverCacheStats,
  initMediaServer,
  isTauriRuntime,
  pickMusicDirectory,
  registerMediaPaths,
  scanMusicDirectories,
  storeGet,
  storeSet,
} from '../services/tauriBridge';
import type { CacheStats, ToastMessage, Track } from '../types/music';

const KEY_LIBRARY_DIRS = 'library_dirs';
const KEY_TRACKS_CACHE = 'tracks_cache_v2';
const KEY_FAVORITES = 'favorites_v1';

interface UseLibraryOptions {
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

export function useLibrary({ notify }: UseLibraryOptions) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [libraryDirs, setLibraryDirs] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats>({ fileCount: 0, totalBytes: 0 });

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const refreshCacheStats = useCallback(async () => {
    try {
      const stats = await getCoverCacheStats();
      setCacheStats(stats);
    } catch {
      // ignore in non-tauri mode
    }
  }, []);

  const runScan = useCallback(
    async (dirs: string[], silent = false) => {
      if (!isTauriRuntime()) return;
      if (dirs.length === 0) {
        setTracks([]);
        await storeSet(KEY_TRACKS_CACHE, []);
        return;
      }

      setIsScanning(true);
      try {
        const result = await scanMusicDirectories(dirs);
        setTracks(result.tracks);
        await storeSet(KEY_TRACKS_CACHE, result.tracks);
        await refreshCacheStats();

        if (!silent) {
          if (result.missingDirs.length > 0) {
            notify(
              `已扫描 ${result.tracks.length} 首曲目（${result.missingDirs.length} 个目录不可访问）`,
              'warning',
            );
          } else {
            notify(`已同步本地曲库，共 ${result.tracks.length} 首曲目`, 'success');
          }
        }
      } catch (err) {
        console.error('扫描音乐目录失败:', err);
        if (!silent) {
          notify(`扫描音乐目录失败：${err instanceof Error ? err.message : String(err)}`, 'error');
        }
      } finally {
        setIsScanning(false);
      }
    },
    [notify, refreshCacheStats],
  );

  // Hydrate persisted library state on launch
  useEffect(() => {
    let active = true;
    const init = async () => {
      // Ensure local HTTP media server info is ready BEFORE first render of covers/tracks
      await initMediaServer();

      const [savedDirs, savedTracks, savedFavs] = await Promise.all([
        storeGet<string[]>(KEY_LIBRARY_DIRS),
        storeGet<Track[]>(KEY_TRACKS_CACHE),
        storeGet<string[]>(KEY_FAVORITES),
      ]);
      if (!active) return;

      const dirs = Array.isArray(savedDirs) ? savedDirs : [];
      const cachedTracks = Array.isArray(savedTracks) ? savedTracks : [];
      const favs = Array.isArray(savedFavs) ? savedFavs : [];

      if (isTauriRuntime() && (dirs.length > 0 || cachedTracks.length > 0)) {
        const cachedFiles: string[] = [];
        for (const t of cachedTracks) {
          if (t.path) cachedFiles.push(t.path);
          if (t.coverPath) cachedFiles.push(t.coverPath);
        }
        await registerMediaPaths(dirs, cachedFiles);
      }
      if (!active) return;

      setLibraryDirs(dirs);
      setTracks(cachedTracks);
      setFavorites(favs);
      setHydrated(true);

      await refreshCacheStats();

      if (isTauriRuntime() && dirs.length > 0) {
        await runScan(dirs, true);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [refreshCacheStats, runScan]);

  const importDirectory = useCallback(async () => {
    if (!isTauriRuntime()) {
      notify('当前为浏览器预览模式，请点击「加载预览示例曲库」或使用 Tauri 客户端导入本地目录', 'info');
      return;
    }
    try {
      const selected = await pickMusicDirectory();
      if (!selected) return;

      const nextDirs = libraryDirs.includes(selected)
        ? libraryDirs
        : [...libraryDirs, selected];

      setLibraryDirs(nextDirs);
      await storeSet(KEY_LIBRARY_DIRS, nextDirs);
      await runScan(nextDirs, false);
    } catch (err) {
      console.error('打开目录选择器失败:', err);
      notify('无法打开目录选择器', 'error');
    }
  }, [libraryDirs, notify, runScan]);

  const removeDirectory = useCallback(
    async (dirPath: string) => {
      const nextDirs = libraryDirs.filter((d) => d !== dirPath);
      setLibraryDirs(nextDirs);
      await storeSet(KEY_LIBRARY_DIRS, nextDirs);
      if (isTauriRuntime()) {
        await runScan(nextDirs, false);
      }
    },
    [libraryDirs, runScan],
  );

  const rescanLibrary = useCallback(async () => {
    if (!isTauriRuntime()) {
      notify('浏览器预览模式不支持扫描本地文件系统', 'info');
      return;
    }
    if (libraryDirs.length === 0) {
      notify('请先导入至少一个音乐文件夹', 'warning');
      return;
    }
    await runScan(libraryDirs, false);
  }, [libraryDirs, notify, runScan]);

  const toggleFavorite = useCallback((trackId: string) => {
    setFavorites((prev) => {
      const exists = prev.includes(trackId);
      const next = exists ? prev.filter((id) => id !== trackId) : [...prev, trackId];
      void storeSet(KEY_FAVORITES, next);
      return next;
    });
  }, []);

  const handleClearCoverCache = useCallback(async () => {
    try {
      const removed = await clearCoverCache();
      await refreshCacheStats();
      notify(`已清理 ${removed} 个封面缓存文件（下次扫描将按需重建）`, 'success');
    } catch (err) {
      notify(`清理封面缓存失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }, [notify, refreshCacheStats]);

  const loadPreviewDemo = useCallback(() => {
    const demo = createDemoTracks();
    setTracks(demo);
    setFavorites([demo[0].id, demo[1].id]);
    notify('已载入 6 首金丝楠预览示例曲目（含双语同步歌词）', 'success');
  }, [notify]);

  return {
    tracks,
    libraryDirs,
    favorites,
    favoriteSet,
    isScanning,
    hydrated,
    cacheStats,
    importDirectory,
    removeDirectory,
    rescanLibrary,
    toggleFavorite,
    refreshCacheStats,
    handleClearCoverCache,
    loadPreviewDemo,
  };
}
