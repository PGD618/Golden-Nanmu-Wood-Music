import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AboutView } from './components/AboutView';
import { CoverRevisionContext } from './components/CoverImage';
import { getAlbumGroupKey, LibraryView } from './components/LibraryView';
import { LyricDetailView } from './components/LyricDetailView';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { Toast } from './components/Toast';
import { TopBar } from './components/TopBar';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useLibrary } from './hooks/useLibrary';
import { useSettings } from './hooks/useSettings';
import { createMyWebSyncClient } from './services/myWebSync';
import type { LayoutMode, NavView, ShortcutAction, SortKey, ToastMessage } from './types/music';
import { keyboardEventToShortcut } from './utils/shortcuts';

const App: React.FC = () => {
  const [activeView, setActiveView] = useState<NavView>('all');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('default');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid');
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    setToast({ id: Date.now(), text, tone });
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  const library = useLibrary({ notify });
  const playerActionsProxy = useRef({
    togglePlay: () => {},
    handleNext: () => {},
    handlePrev: () => {},
    stepVolume: (_delta: number) => {},
  });
  const settingsMgr = useSettings({
    actionsRef: playerActionsProxy,
    notify,
  });
  const player = useAudioPlayer({
    libraryTracks: library.tracks,
    hydrated: library.hydrated,
    lyricOffsetMs: settingsMgr.settings.lyricOffsetMs,
    fadeDurationMs: settingsMgr.settings.fadeDurationMs,
    notify,
  });

  useEffect(() => {
    playerActionsProxy.current = player.actionsRef.current;
  }, [player.actionsRef, player.togglePlay, player.handleNext, player.handlePrev, player.stepVolume]);

  // Opt-in, throttled, privacy-sanitized Now Playing sync to user's my-web site
  const syncClientRef = useRef(createMyWebSyncClient());
  useEffect(() => {
    const client = syncClientRef.current;
    return () => client.dispose();
  }, []);

  useEffect(() => {
    syncClientRef.current.push(
      {
        enabled: settingsMgr.settings.syncEnabled,
        endpoint: settingsMgr.settings.syncEndpoint,
        token: settingsMgr.settings.syncToken,
      },
      player.currentTrack,
      player.isPlaying,
    );
  }, [
    settingsMgr.settings.syncEnabled,
    settingsMgr.settings.syncEndpoint,
    settingsMgr.settings.syncToken,
    player.currentTrack,
    player.isPlaying,
  ]);

  const artistCount = useMemo(
    () => new Set(library.tracks.map((t) => t.artist)).size,
    [library.tracks],
  );
  const albumCount = useMemo(
    () => new Set(library.tracks.map((t) => getAlbumGroupKey(t))).size,
    [library.tracks],
  );

  const handleSelectView = useCallback(
    (view: NavView) => {
      setActiveView(view);
      setSelectedGroup(null);
      if (view === 'settings' || view === 'about') {
        void library.refreshCacheStats();
      }
    },
    [library.refreshCacheStats],
  );

  const handleGlobalSearchChange = useCallback(
    (q: string) => {
      setSearchQuery(q);
      if (q.trim() && (activeView === 'settings' || activeView === 'about')) {
        setActiveView('all');
        setSelectedGroup(null);
      }
    },
    [activeView],
  );

  // Release sticky focus on mouse-clicked buttons / range sliders so subsequent Space or
  // shortcut keypresses never trigger WebKitGTK's lingering focus ring on toolbar controls.
  useEffect(() => {
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const target = e.target as HTMLElement | null;
      const control = target?.closest('button, [role="button"], [role="switch"], input[type="range"]') as
        | HTMLElement
        | null;
      if (control) {
        window.requestAnimationFrame(() => control.blur());
      }
    };
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    return () => window.removeEventListener('pointerup', onPointerUp);
  }, []);

  // Keep latest state in a ref so the window keydown listener registers ONCE without thrashing on timeupdate
  const keydownCtxRef = useRef({
    isDetailOpen,
    isQueueOpen,
    isRecordingShortcut,
    shortcuts: settingsMgr.settings.shortcuts,
    togglePlay: player.togglePlay,
    triggerAction: settingsMgr.triggerAction,
  });
  keydownCtxRef.current = {
    isDetailOpen,
    isQueueOpen,
    isRecordingShortcut,
    shortcuts: settingsMgr.settings.shortcuts,
    togglePlay: player.togglePlay,
    triggerAction: settingsMgr.triggerAction,
  };

  // Local window keyboard convenience: Space play/pause, Ctrl+F focus search, Esc close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const ctx = keydownCtxRef.current;
      if (ctx.isRecordingShortcut) return;

      if (e.key === 'Escape') {
        if (ctx.isQueueOpen) {
          setIsQueueOpen(false);
        } else if (ctx.isDetailOpen) {
          setIsDetailOpen(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (ctx.isDetailOpen) setIsDetailOpen(false);
        searchInputRef.current?.focus();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isEditable) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement !== document.body
        ) {
          document.activeElement.blur();
        }
        ctx.togglePlay();
        return;
      }

      const recorded = keyboardEventToShortcut(e);
      if (recorded?.accelerator) {
        const matched = (
          Object.entries(ctx.shortcuts) as Array<[ShortcutAction, string]>
        ).find(([, accel]) => accel.toLowerCase() === recorded.accelerator!.toLowerCase());
        if (matched) {
          e.preventDefault();
          ctx.triggerAction(matched[0]);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <CoverRevisionContext.Provider value={library.coverRevision}>
      <div className="h-screen w-screen nanmu-canvas text-[var(--text-primary)] overflow-hidden flex relative">
        <audio
          ref={player.audioRef}
          onPlay={player.audioHandlers.onPlay}
          onPause={player.audioHandlers.onPause}
          onEnded={player.audioHandlers.onEnded}
          onLoadedMetadata={player.audioHandlers.onLoadedMetadata}
          onTimeUpdate={player.audioHandlers.onTimeUpdate}
          onError={player.audioHandlers.onError}
        />

        {/* 左侧可折叠导航栏 */}
        <Sidebar
          activeView={activeView}
          collapsed={settingsMgr.settings.sidebarCollapsed}
          onToggleCollapse={() => void settingsMgr.toggleSidebarCollapsed()}
          onSelectView={handleSelectView}
          totalTracks={library.tracks.length}
          artistCount={artistCount}
          albumCount={albumCount}
          folderCount={library.libraryDirs.length}
          isScanning={library.isScanning}
          onRescan={() => void library.rescanLibrary()}
        />

        {/* 右侧：全局顶栏 + 主页面视图 + 底部播控坞 */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 relative">
          <TopBar
            searchQuery={searchQuery}
            onSearchChange={handleGlobalSearchChange}
            searchInputRef={searchInputRef}
            theme={settingsMgr.settings.theme}
            onToggleTheme={() => void settingsMgr.toggleTheme()}
            hasTracks={library.tracks.length > 0}
            isScanning={library.isScanning}
            onRescan={() => void library.rescanLibrary()}
            onImportDirectory={() => void library.importDirectory()}
          />

          {activeView === 'settings' ? (
            <SettingsView
              settings={settingsMgr.settings}
              shortcutEnv={settingsMgr.shortcutEnv}
              shortcutErrors={settingsMgr.shortcutErrors}
              libraryDirs={library.libraryDirs}
              isScanning={library.isScanning}
              cacheStats={library.cacheStats}
              onSelectTheme={(t) => void settingsMgr.setTheme(t)}
              onToggleSidebarCollapsed={() => void settingsMgr.toggleSidebarCollapsed()}
              onToggleCloseToTray={() => void settingsMgr.toggleCloseToTray()}
              onToggleAutoStart={() => void settingsMgr.toggleAutoStart()}
              onChangeFadeDurationMs={(ms) => void settingsMgr.setFadeDurationMs(ms)}
              onToggleShowLyricTimestamps={() => void settingsMgr.toggleShowLyricTimestamps()}
              onToggleShowLyricTranslation={() => void settingsMgr.toggleShowLyricTranslation()}
              onChangeLyricOffsetMs={(ms) => void settingsMgr.setLyricOffsetMs(ms)}
              onToggleSyncEnabled={() => void settingsMgr.toggleSyncEnabled()}
              onChangeSyncEndpoint={(endpoint) => void settingsMgr.setSyncEndpoint(endpoint)}
              onChangeSyncToken={(token) => void settingsMgr.setSyncToken(token)}
              onUpdateShortcut={settingsMgr.updateShortcut}
              onResetShortcuts={settingsMgr.resetShortcuts}
              onOpenWaylandShortcutConfig={settingsMgr.openWaylandShortcutConfig}
              onImportDirectory={() => void library.importDirectory()}
              onRemoveDirectory={(dir) => void library.removeDirectory(dir)}
              onRescanLibrary={() => void library.rescanLibrary()}
              onClearCoverCache={() => void library.handleClearCoverCache()}
              onRecordingChange={setIsRecordingShortcut}
            />
          ) : activeView === 'about' ? (
            <AboutView
              trackCount={library.tracks.length}
              folderCount={library.libraryDirs.length}
              cacheStats={library.cacheStats}
            />
          ) : (
            <LibraryView
              tracks={library.tracks}
              activeView={activeView}
              selectedGroup={selectedGroup}
              onSelectGroup={setSelectedGroup}
              searchQuery={searchQuery}
              sortKey={sortKey}
              onSortChange={setSortKey}
              layoutMode={layoutMode}
              onLayoutChange={setLayoutMode}
              currentTrackId={player.currentTrackId}
              isPlaying={player.isPlaying}
              onPlayTrack={player.playTrack}
              onEnqueueNext={player.enqueueNext}
              onImportDirectory={() => void library.importDirectory()}
              onLoadPreviewDemo={library.loadPreviewDemo}
            />
          )}

          <PlayerBar
            currentTrack={player.currentTrack}
            isPlaying={player.isPlaying}
            playMode={player.playMode}
            currentTime={player.currentTime}
            duration={player.duration}
            progressPercent={player.progressPercent}
            volume={player.volume}
            muted={player.muted}
            queueCount={player.queue.length}
            onTogglePlay={player.togglePlay}
            onPrev={player.handlePrev}
            onNext={() => player.handleNext(false)}
            onCyclePlayMode={player.cyclePlayMode}
            onSeekStart={player.beginSeek}
            onSeekChange={player.previewSeek}
            onSeekEnd={player.commitSeek}
            onVolumeChange={player.updateVolume}
            onToggleMute={player.toggleMute}
            onOpenDetail={() => setIsDetailOpen(true)}
            onOpenQueue={() => setIsQueueOpen(true)}
            onNotify={notify}
          />
        </main>

        {/* 全屏歌词详情页 */}
        <LyricDetailView
          isOpen={isDetailOpen}
          onClose={() => setIsDetailOpen(false)}
          audioRef={player.audioRef}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          playMode={player.playMode}
          currentTime={player.currentTime}
          duration={player.duration}
          progressPercent={player.progressPercent}
          theme={settingsMgr.settings.theme}
          showLyricTimestamps={settingsMgr.settings.showLyricTimestamps}
          showLyricTranslation={settingsMgr.settings.showLyricTranslation}
          onToggleLyricTranslation={() => void settingsMgr.toggleShowLyricTranslation()}
          lyricOffsetMs={settingsMgr.settings.lyricOffsetMs}
          onChangeLyricOffsetMs={(ms) => void settingsMgr.setLyricOffsetMs(ms)}
          parsedLyrics={player.parsedLyrics}
          activeLyricIdx={player.activeLyricIdx}
          lyricsLoading={player.lyricsLoading}
          onTogglePlay={player.togglePlay}
          onPrev={player.handlePrev}
          onNext={() => player.handleNext(false)}
          onCyclePlayMode={player.cyclePlayMode}
          onSeekStart={player.beginSeek}
          onSeekChange={player.previewSeek}
          onSeekEnd={player.commitSeek}
          onSeekLyric={(sec) => {
            player.seekTo(sec);
            if (!player.isPlaying) {
              player.togglePlay();
            }
          }}
          onOpenQueue={() => setIsQueueOpen(true)}
        />

        {/* 播放队列抽屉 */}
        <QueueDrawer
          isOpen={isQueueOpen}
          onClose={() => setIsQueueOpen(false)}
          queue={player.queue}
          currentTrackId={player.currentTrackId}
          isPlaying={player.isPlaying}
          onPlayTrack={(track) => player.playTrack(track)}
          onRemoveTrack={player.removeFromQueue}
          onResetQueue={player.resetQueueToLibrary}
        />

        {/* 轻提示 */}
        <Toast toast={toast} />
      </div>
    </CoverRevisionContext.Provider>
  );
};

export default App;
