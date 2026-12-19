import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LibraryView } from './components/LibraryView';
import { LyricDetailView } from './components/LyricDetailView';
import { PlayerBar } from './components/PlayerBar';
import { QueueDrawer } from './components/QueueDrawer';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { Toast } from './components/Toast';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useLibrary } from './hooks/useLibrary';
import { useSettings } from './hooks/useSettings';
import type { LayoutMode, NavView, ShortcutAction, SortKey, ToastMessage } from './types/music';
import { findActiveLyricIndex } from './utils/lrc';
import { keyboardEventToShortcut } from './utils/shortcuts';

const App: React.FC = () => {
  const [activeView, setActiveView] = useState<NavView>('all');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('default');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid');
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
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
  const player = useAudioPlayer({
    libraryTracks: library.tracks,
    hydrated: library.hydrated,
    notify,
  });
  const settingsMgr = useSettings({
    actionsRef: player.actionsRef,
    notify,
  });

  const artistCount = useMemo(
    () => new Set(library.tracks.map((t) => t.artist)).size,
    [library.tracks],
  );
  const albumCount = useMemo(
    () => new Set(library.tracks.map((t) => t.album)).size,
    [library.tracks],
  );
  const activeLyricIdx = useMemo(
    () =>
      player.parsedLyrics.synced
        ? findActiveLyricIndex(
            player.parsedLyrics.lines,
            player.currentTime + settingsMgr.settings.lyricOffsetMs / 1000,
          )
        : -1,
    [player.parsedLyrics, player.currentTime, settingsMgr.settings.lyricOffsetMs],
  );

  const handleSelectView = useCallback((view: NavView) => {
    setActiveView(view);
    setSelectedGroup(null);
  }, []);

  // Local window keyboard convenience: Space play/pause, Ctrl+F focus search, Esc close overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isRecordingShortcut) return;

      if (e.key === 'Escape') {
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
        } else if (isQueueOpen) {
          setIsQueueOpen(false);
        } else if (isDetailOpen) {
          setIsDetailOpen(false);
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (isDetailOpen) setIsDetailOpen(false);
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
        player.togglePlay();
        return;
      }

      // Match configured shortcuts when window is focused (works immediately on all OSes
      // including Wayland before Portal authorization, deduplicated with OS global shortcuts)
      const recorded = keyboardEventToShortcut(e);
      if (recorded?.accelerator) {
        const matched = (
          Object.entries(settingsMgr.settings.shortcuts) as Array<[ShortcutAction, string]>
        ).find(([, accel]) => accel.toLowerCase() === recorded.accelerator!.toLowerCase());
        if (matched) {
          e.preventDefault();
          settingsMgr.triggerAction(matched[0]);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDetailOpen, isQueueOpen, isRecordingShortcut, isSettingsOpen, player, settingsMgr]);

  const isCurrentFavorite = Boolean(
    player.currentTrack && library.favoriteSet.has(player.currentTrack.id),
  );

  return (
    <div className="h-screen w-screen nanmu-canvas text-[#f5efe6] overflow-hidden flex relative">
      <audio
        ref={player.audioRef}
        onPlay={player.audioHandlers.onPlay}
        onPause={player.audioHandlers.onPause}
        onEnded={player.audioHandlers.onEnded}
        onLoadedMetadata={player.audioHandlers.onLoadedMetadata}
        onTimeUpdate={player.audioHandlers.onTimeUpdate}
      />

      {/* 左侧边栏 */}
      <Sidebar
        activeView={activeView}
        onSelectView={handleSelectView}
        totalTracks={library.tracks.length}
        favoriteCount={library.favorites.length}
        artistCount={artistCount}
        albumCount={albumCount}
        folderCount={library.libraryDirs.length}
        isScanning={library.isScanning}
        onRescan={() => void library.rescanLibrary()}
        onOpenSettings={() => {
          void library.refreshCacheStats();
          setIsSettingsOpen(true);
        }}
      />

      {/* 右侧主区 + 底部黑金播控坞 */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        <LibraryView
          tracks={library.tracks}
          activeView={activeView}
          selectedGroup={selectedGroup}
          onSelectGroup={setSelectedGroup}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchInputRef={searchInputRef}
          sortKey={sortKey}
          onSortChange={setSortKey}
          layoutMode={layoutMode}
          onLayoutChange={setLayoutMode}
          favoriteSet={library.favoriteSet}
          currentTrackId={player.currentTrackId}
          isPlaying={player.isPlaying}
          isScanning={library.isScanning}
          onPlayTrack={player.playTrack}
          onEnqueueNext={player.enqueueNext}
          onToggleFavorite={library.toggleFavorite}
          onImportDirectory={() => void library.importDirectory()}
          onRescan={() => void library.rescanLibrary()}
          onLoadPreviewDemo={library.loadPreviewDemo}
        />

        <PlayerBar
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          playMode={player.playMode}
          currentTime={player.currentTime}
          duration={player.duration}
          progressPercent={player.progressPercent}
          volume={player.volume}
          muted={player.muted}
          isFavorite={isCurrentFavorite}
          queueCount={player.queue.length}
          onTogglePlay={player.togglePlay}
          onPrev={player.handlePrev}
          onNext={() => player.handleNext(false)}
          onCyclePlayMode={player.cyclePlayMode}
          onSeekStart={() => player.setIsDragging(true)}
          onSeekChange={(sec) => {
            player.setCurrentTime(sec);
            player.seekTo(sec);
          }}
          onSeekEnd={() => player.setIsDragging(false)}
          onVolumeChange={player.updateVolume}
          onToggleMute={player.toggleMute}
          onToggleFavorite={() => {
            if (player.currentTrack) {
              library.toggleFavorite(player.currentTrack.id);
            }
          }}
          onOpenDetail={() => setIsDetailOpen(true)}
          onOpenQueue={() => setIsQueueOpen(true)}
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
        isFavorite={isCurrentFavorite}
        showLyricTimestamps={settingsMgr.settings.showLyricTimestamps}
        showLyricTranslation={settingsMgr.settings.showLyricTranslation}
        onToggleLyricTranslation={() => void settingsMgr.toggleShowLyricTranslation()}
        lyricOffsetMs={settingsMgr.settings.lyricOffsetMs}
        onChangeLyricOffsetMs={(ms) => void settingsMgr.setLyricOffsetMs(ms)}
        parsedLyrics={player.parsedLyrics}
        activeLyricIdx={activeLyricIdx}
        lyricsLoading={player.lyricsLoading}
        onTogglePlay={player.togglePlay}
        onPrev={player.handlePrev}
        onNext={() => player.handleNext(false)}
        onCyclePlayMode={player.cyclePlayMode}
        onSeekStart={() => player.setIsDragging(true)}
        onSeekChange={(sec) => {
          player.setCurrentTime(sec);
          player.seekTo(sec);
        }}
        onSeekEnd={() => player.setIsDragging(false)}
        onSeekLyric={(sec) => {
          player.seekTo(sec);
          if (!player.isPlaying) {
            player.togglePlay();
          }
        }}
        onToggleFavorite={() => {
          if (player.currentTrack) {
            library.toggleFavorite(player.currentTrack.id);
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

      {/* 设置弹窗 */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settingsMgr.settings}
        shortcutEnv={settingsMgr.shortcutEnv}
        shortcutErrors={settingsMgr.shortcutErrors}
        libraryDirs={library.libraryDirs}
        isScanning={library.isScanning}
        cacheStats={library.cacheStats}
        onToggleCloseToTray={() => void settingsMgr.toggleCloseToTray()}
        onToggleAutoStart={() => void settingsMgr.toggleAutoStart()}
        onToggleShowLyricTimestamps={() => void settingsMgr.toggleShowLyricTimestamps()}
        onToggleShowLyricTranslation={() => void settingsMgr.toggleShowLyricTranslation()}
        onChangeLyricOffsetMs={(ms) => void settingsMgr.setLyricOffsetMs(ms)}
        onUpdateShortcut={settingsMgr.updateShortcut}
        onResetShortcuts={settingsMgr.resetShortcuts}
        onOpenWaylandShortcutConfig={settingsMgr.openWaylandShortcutConfig}
        onImportDirectory={() => void library.importDirectory()}
        onRemoveDirectory={(dir) => void library.removeDirectory(dir)}
        onRescanLibrary={() => void library.rescanLibrary()}
        onClearCoverCache={() => void library.handleClearCoverCache()}
        onRecordingChange={setIsRecordingShortcut}
      />

      {/* 轻提示 */}
      <Toast toast={toast} />
    </div>
  );
};

export default App;
