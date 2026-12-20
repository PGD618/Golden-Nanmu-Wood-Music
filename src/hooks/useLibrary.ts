import { useCallback, useEffect, useRef, useState } from 'react';
import { createDemoTracks } from '../services/demoData';
import {
  clearCoverCache,
  getCoverCacheStats,
  initMediaServer,
  isTauriRuntime,
  pickMusicDirectory,
  registerMediaPaths,
  scanMusicDirectories,
  setMediaScope,
  storeGet,
  storeSet,
} from '../services/tauriBridge';
import type { CacheStats, ToastMessage, Track } from '../types/music';

const KEY_LIBRARY_DIRS = 'library_dirs';
const KEY_TRACKS_CACHE = 'tracks_cache_v2';

interface UseLibraryOptions {
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

export function useLibrary({ notify }: UseLibraryOptions) {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [libraryDirs, setLibraryDirs] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [cacheStats, setCacheStats] = useState<CacheStats>({ fileCount: 0, totalBytes: 0 });
  const [coverRevision, setCoverRevision] = useState(0);

  const scanGenRef = useRef(0);
  const libraryDirsRef = useRef<string[]>([]);
  libraryDirsRef.current = libraryDirs;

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
      const gen = ++scanGenRef.current;

      if (dirs.length === 0) {
        await setMediaScope([], []);
        if (gen !== scanGenRef.current) return;
        setTracks([]);
        setIsScanning(false);
        await storeSet(KEY_TRACKS_CACHE, [], 'tracks');
        return;
      }

      setIsScanning(true);
      try {
        const result = await scanMusicDirectories(dirs);
        if (gen !== scanGenRef.current) return;

        setTracks(result.tracks);
        setCoverRevision((r) => r + 1);
        await storeSet(KEY_TRACKS_CACHE, result.tracks, 'tracks');
        if (gen !== scanGenRef.current) return;
        await refreshCacheStats();

        if (!silent && gen === scanGenRef.current) {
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
        if (gen !== scanGenRef.current) return;
        console.error('扫描音乐目录失败:', err);
        if (!silent) {
          notify(`扫描音乐目录失败：${err instanceof Error ? err.message : String(err)}`, 'error');
        }
      } finally {
        if (gen === scanGenRef.current) {
          setIsScanning(false);
        }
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

      const [savedDirs, savedTracks] = await Promise.all([
        storeGet<string[]>(KEY_LIBRARY_DIRS, 'settings'),
        storeGet<Track[]>(KEY_TRACKS_CACHE, 'tracks'),
      ]);
      if (!active) return;

      const dirs = Array.isArray(savedDirs) ? savedDirs : [];
      const cachedTracks = Array.isArray(savedTracks) ? savedTracks : [];

      if (isTauriRuntime() && (dirs.length > 0 || cachedTracks.length > 0)) {
        const cachedFiles: string[] = [];
        for (const t of cachedTracks) {
          if (t.path) cachedFiles.push(t.path);
          if (t.coverPath) cachedFiles.push(t.coverPath);
        }
        await registerMediaPaths(dirs, cachedFiles);
      }
      if (!active) return;

      libraryDirsRef.current = dirs;
      setLibraryDirs(dirs);
      setTracks(cachedTracks);
      setHydrated(true);

      await refreshCacheStats();

      if (isTauriRuntime() && dirs.length > 0) {
        await runScan(dirs, true);
      }
    };
    void init();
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

      const currentDirs = libraryDirsRef.current;
      const nextDirs = currentDirs.includes(selected)
        ? currentDirs
        : [...currentDirs, selected];

      libraryDirsRef.current = nextDirs;
      setLibraryDirs(nextDirs);
      await storeSet(KEY_LIBRARY_DIRS, nextDirs, 'settings');
      await runScan(nextDirs, false);
    } catch (err) {
      console.error('打开目录选择器失败:', err);
      notify('无法打开目录选择器', 'error');
    }
  }, [notify, runScan]);

  const removeDirectory = useCallback(
    async (dirPath: string) => {
      const nextDirs = libraryDirsRef.current.filter((d) => d !== dirPath);
      libraryDirsRef.current = nextDirs;
      setLibraryDirs(nextDirs);
      await storeSet(KEY_LIBRARY_DIRS, nextDirs, 'settings');
      if (isTauriRuntime()) {
        await setMediaScope(nextDirs, []);
        await runScan(nextDirs, false);
      }
    },
    [runScan],
  );

  const rescanLibrary = useCallback(async () => {
    if (!isTauriRuntime()) {
      notify('浏览器预览模式不支持扫描本地文件系统', 'info');
      return;
    }
    const currentDirs = libraryDirsRef.current;
    if (currentDirs.length === 0) {
      notify('请先导入至少一个音乐文件夹', 'warning');
      return;
    }
    await runScan(currentDirs, false);
  }, [notify, runScan]);

  const handleClearCoverCache = useCallback(async () => {
    try {
      const removed = await clearCoverCache();
      setCoverRevision((r) => r + 1);
      await refreshCacheStats();
      notify(`已清理 ${removed} 个封面缓存文件（下次扫描将按需重建）`, 'success');
    } catch (err) {
      notify(`清理封面缓存失败：${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }, [notify, refreshCacheStats]);

  const loadPreviewDemo = useCallback(() => {
    const demo = createDemoTracks();
    setTracks(demo);
    notify('已载入 6 首金丝楠预览示例曲目（含逐字双语歌词与无损规格）', 'success');
  }, [notify]);

  return {
    tracks,
    libraryDirs,
    isScanning,
    hydrated,
    cacheStats,
    coverRevision,
    importDirectory,
    removeDirectory,
    rescanLibrary,
    refreshCacheStats,
    handleClearCoverCache,
    loadPreviewDemo,
  };
}
