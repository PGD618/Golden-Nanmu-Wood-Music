import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchTrackLyrics,
  resolveAssetUrl,
  storeGet,
  storeSet,
} from '../services/tauriBridge';
import type { PlaybackSnapshot, PlayMode, ToastMessage, Track } from '../types/music';
import { findActiveLyricIndex, parseLyrics } from '../utils/lrc';

const KEY_PLAYBACK = 'playback_state_v1';

export interface PlayerControlActions {
  togglePlay: () => void;
  handleNext: () => void;
  handlePrev: () => void;
  stepVolume: (delta: number) => void;
}

interface UseAudioPlayerOptions {
  libraryTracks: Track[];
  hydrated: boolean;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

export function useAudioPlayer({ libraryTracks, hydrated, notify }: UseAudioPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playMode, setPlayMode] = useState<PlayMode>('sequence');
  const [volume, setVolume] = useState(0.65);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [lyricsRaw, setLyricsRaw] = useState<string | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  const restoredRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const historyRef = useRef<string[]>([]);
  const lyricsCacheRef = useRef<Map<string, string | null>>(new Map());
  const lastPersistTimeRef = useRef(0);

  const currentIdx = useMemo(
    () => (currentTrackId ? queue.findIndex((t) => t.id === currentTrackId) : -1),
    [queue, currentTrackId],
  );
  const currentTrack = currentIdx >= 0 ? queue[currentIdx] : null;

  // Keep queue in sync when library updates (initial populate or metadata refresh)
  useEffect(() => {
    if (libraryTracks.length === 0) {
      setQueue([]);
      setCurrentTrackId(null);
      setIsPlaying(false);
      return;
    }

    setQueue((prev) => {
      if (prev.length === 0) {
        return libraryTracks;
      }
      const mapById = new Map(libraryTracks.map((t) => [t.id, t]));
      const updated = prev
        .map((item) => mapById.get(item.id))
        .filter((item): item is Track => Boolean(item));
      return updated.length > 0 ? updated : libraryTracks;
    });
  }, [libraryTracks]);

  // Restore saved playback preferences & last track once library is hydrated
  useEffect(() => {
    if (!hydrated || restoredRef.current) return;
    restoredRef.current = true;

    const restore = async () => {
      const saved = await storeGet<PlaybackSnapshot>(KEY_PLAYBACK);
      if (!saved) return;

      const restoredVol =
        typeof saved.volume === 'number' && Number.isFinite(saved.volume)
          ? Math.max(0, Math.min(1, saved.volume))
          : 0.65;
      const restoredMuted = Boolean(saved.muted);
      const restoredMode: PlayMode =
        saved.playMode === 'shuffle' || saved.playMode === 'loop' ? saved.playMode : 'sequence';

      setVolume(restoredVol);
      setMuted(restoredMuted);
      setPlayMode(restoredMode);

      if (audioRef.current) {
        audioRef.current.volume = restoredMuted ? 0 : restoredVol;
      }

      if (saved.lastTrackId && libraryTracks.length > 0) {
        const match = libraryTracks.find((t) => t.id === saved.lastTrackId);
        if (match && audioRef.current) {
          setCurrentTrackId(match.id);
          const src = match.previewAudioUrl || resolveAssetUrl(match.path);
          if (src) {
            audioRef.current.src = src;
            audioRef.current.preload = 'metadata';
          }
          if (typeof saved.lastTime === 'number' && saved.lastTime > 0) {
            pendingSeekRef.current = saved.lastTime;
            setCurrentTime(saved.lastTime);
          }
          setDuration(match.duration || 0);
        }
      }
    };
    void restore();
  }, [hydrated, libraryTracks]);

  const persistSnapshot = useCallback(
    (overrides?: Partial<PlaybackSnapshot>) => {
      const snapshot: PlaybackSnapshot = {
        volume,
        muted,
        playMode,
        lastTrackId: currentTrackId,
        lastTime: audioRef.current?.currentTime ?? currentTime,
        ...overrides,
      };
      void storeSet(KEY_PLAYBACK, snapshot);
    },
    [volume, muted, playMode, currentTrackId, currentTime],
  );

  // Sync audio element volume when volume/muted state changes
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  // Ensure slider dragging never gets stuck if pointer is released outside slider
  useEffect(() => {
    if (!isDragging) return;
    const stopDragging = () => setIsDragging(false);
    window.addEventListener('pointerup', stopDragging);
    window.addEventListener('mouseup', stopDragging);
    return () => {
      window.removeEventListener('pointerup', stopDragging);
      window.removeEventListener('mouseup', stopDragging);
    };
  }, [isDragging]);

  // Lazy load lyrics whenever currentTrack changes
  useEffect(() => {
    let cancelled = false;
    if (!currentTrack) {
      setLyricsRaw(null);
      setLyricsLoading(false);
      return;
    }

    if (currentTrack.previewLyrics !== undefined) {
      setLyricsRaw(currentTrack.previewLyrics);
      setLyricsLoading(false);
      return;
    }

    if (lyricsCacheRef.current.has(currentTrack.path)) {
      setLyricsRaw(lyricsCacheRef.current.get(currentTrack.path) ?? null);
      setLyricsLoading(false);
      return;
    }

    setLyricsLoading(true);
    fetchTrackLyrics(currentTrack.path)
      .then((text) => {
        if (cancelled) return;
        lyricsCacheRef.current.set(currentTrack.path, text ?? null);
        setLyricsRaw(text ?? null);
      })
      .catch((err) => {
        console.warn('读取歌词失败:', err);
        if (!cancelled) setLyricsRaw(null);
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  const parsedLyrics = useMemo(() => parseLyrics(lyricsRaw), [lyricsRaw]);
  const activeLyricIdx = useMemo(
    () => (parsedLyrics.synced ? findActiveLyricIndex(parsedLyrics.lines, currentTime) : -1),
    [parsedLyrics, currentTime],
  );

  const loadAndPlay = useCallback(
    (track: Track, pushHistory = true) => {
      const audio = audioRef.current;
      if (!audio) return;

      if (pushHistory && currentTrackId && currentTrackId !== track.id) {
        historyRef.current.push(currentTrackId);
        if (historyRef.current.length > 50) {
          historyRef.current.shift();
        }
      }

      pendingSeekRef.current = null;
      setCurrentTrackId(track.id);
      setCurrentTime(0);
      setDuration(track.duration || 0);

      const src = track.previewAudioUrl || resolveAssetUrl(track.path);
      if (!src) {
        notify(`无法解析音频路径：${track.name}`, 'error');
        return;
      }

      audio.src = src;
      audio.load();
      audio.volume = muted ? 0 : volume;
      audio
        .play()
        .then(() => {
          persistSnapshot({ lastTrackId: track.id, lastTime: 0 });
        })
        .catch((err) => {
          console.error('播放音频失败:', err);
          setIsPlaying(false);
          notify(`无法播放《${track.name}》，请检查文件是否存在或格式是否受支持`, 'error');
        });
    },
    [currentTrackId, muted, notify, persistSnapshot, volume],
  );

  const playTrack = useCallback(
    (track: Track, contextList?: Track[]) => {
      if (contextList && contextList.length > 0) {
        setQueue(contextList);
      } else if (!queue.some((t) => t.id === track.id)) {
        setQueue((prev) => [...prev, track]);
      }
      loadAndPlay(track, true);
    },
    [loadAndPlay, queue],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentTrack) {
      if (queue.length > 0) {
        loadAndPlay(queue[0], false);
      } else {
        notify('当前播放列表为空，请先导入音乐', 'info');
      }
      return;
    }

    if (audio.paused) {
      if (!audio.src) {
        loadAndPlay(currentTrack, false);
        return;
      }
      audio.play().catch((err) => {
        console.error('恢复播放失败:', err);
        notify(`播放失败：${currentTrack.name}`, 'error');
      });
    } else {
      audio.pause();
      persistSnapshot();
    }
  }, [currentTrack, loadAndPlay, notify, persistSnapshot, queue]);

  const handleNext = useCallback(
    (autoAdvance = false) => {
      if (queue.length === 0) return;

      if (autoAdvance && playMode === 'loop' && currentTrack) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          audio.play().catch(() => setIsPlaying(false));
        }
        return;
      }

      if (playMode === 'shuffle') {
        if (queue.length === 1) {
          loadAndPlay(queue[0], false);
          return;
        }
        let nextIdx = currentIdx;
        let guard = 0;
        while (nextIdx === currentIdx && guard < 8) {
          nextIdx = Math.floor(Math.random() * queue.length);
          guard += 1;
        }
        loadAndPlay(queue[nextIdx], true);
        return;
      }

      const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % queue.length : 0;
      loadAndPlay(queue[nextIdx], true);
    },
    [currentIdx, currentTrack, loadAndPlay, playMode, queue],
  );

  const handlePrev = useCallback(() => {
    if (queue.length === 0) return;

    if (audioRef.current && audioRef.current.currentTime > 3) {
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    if (playMode === 'shuffle' && historyRef.current.length > 0) {
      while (historyRef.current.length > 0) {
        const prevId = historyRef.current.pop();
        const found = queue.find((t) => t.id === prevId);
        if (found) {
          loadAndPlay(found, false);
          return;
        }
      }
    }

    const prevIdx = currentIdx > 0 ? currentIdx - 1 : queue.length - 1;
    loadAndPlay(queue[prevIdx], false);
  }, [currentIdx, loadAndPlay, playMode, queue]);

  const seekTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      const maxDur = audio?.duration || duration;
      const clamped = Math.max(0, Math.min(seconds, Number.isFinite(maxDur) && maxDur > 0 ? maxDur : seconds));
      setCurrentTime(clamped);
      if (audio) {
        audio.currentTime = clamped;
      }
      persistSnapshot({ lastTime: clamped });
    },
    [duration, persistSnapshot],
  );

  const cyclePlayMode = useCallback(() => {
    setPlayMode((prev) => {
      const next: PlayMode =
        prev === 'sequence' ? 'shuffle' : prev === 'shuffle' ? 'loop' : 'sequence';
      persistSnapshot({ playMode: next });
      return next;
    });
  }, [persistSnapshot]);

  const updateVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, Number(nextVol.toFixed(2))));
      setVolume(clamped);
      if (clamped > 0 && muted) {
        setMuted(false);
        persistSnapshot({ volume: clamped, muted: false });
      } else {
        persistSnapshot({ volume: clamped });
      }
    },
    [muted, persistSnapshot],
  );

  const stepVolume = useCallback(
    (delta: number) => {
      const base = muted ? 0 : volume;
      updateVolume(base + delta);
    },
    [muted, updateVolume, volume],
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      persistSnapshot({ muted: next });
      return next;
    });
  }, [persistSnapshot]);

  const enqueueNext = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        const without = prev.filter((t) => t.id !== track.id);
        const curPos = currentTrackId ? without.findIndex((t) => t.id === currentTrackId) : -1;
        const insertAt = curPos >= 0 ? curPos + 1 : 0;
        const next = [...without];
        next.splice(insertAt, 0, track);
        return next;
      });
      notify(`已将《${track.name}》添加到下一首播放`, 'info');
    },
    [currentTrackId, notify],
  );

  const removeFromQueue = useCallback(
    (trackId: string) => {
      setQueue((prev) => {
        const idx = prev.findIndex((t) => t.id === trackId);
        if (idx === -1) return prev;
        const next = prev.filter((t) => t.id !== trackId);
        if (trackId === currentTrackId) {
          if (next.length === 0) {
            audioRef.current?.pause();
            setCurrentTrackId(null);
            setIsPlaying(false);
          } else {
            const replacement = next[Math.min(idx, next.length - 1)];
            setTimeout(() => loadAndPlay(replacement, false), 0);
          }
        }
        return next;
      });
    },
    [currentTrackId, loadAndPlay],
  );

  const resetQueueToLibrary = useCallback(() => {
    setQueue(libraryTracks);
    notify('播放队列已重置为全部曲库', 'info');
  }, [libraryTracks, notify]);

  // Audio event callbacks
  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
    if (pendingSeekRef.current !== null) {
      const target = Math.min(pendingSeekRef.current, audio.duration || pendingSeekRef.current);
      audio.currentTime = target;
      setCurrentTime(target);
      pendingSeekRef.current = null;
    }
  }, []);

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || isDragging) return;
    const t = audio.currentTime;
    setCurrentTime(t);
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      setDuration(audio.duration);
    }
    const now = Date.now();
    if (now - lastPersistTimeRef.current > 5000) {
      lastPersistTimeRef.current = now;
      persistSnapshot({ lastTime: t });
    }
  }, [isDragging, persistSnapshot]);

  // Fresh action ref for global shortcuts (zero stale closures!)
  const actionsRef = useRef<PlayerControlActions>({
    togglePlay,
    handleNext: () => handleNext(false),
    handlePrev,
    stepVolume,
  });
  useEffect(() => {
    actionsRef.current = {
      togglePlay,
      handleNext: () => handleNext(false),
      handlePrev,
      stepVolume,
    };
  }, [togglePlay, handleNext, handlePrev, stepVolume]);

  // Sync system MediaSession metadata & hardware media keys (GNOME / Windows / macOS)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (currentTrack) {
      const coverUrl = resolveAssetUrl(currentTrack.coverPath);
      try {
        ms.metadata = new MediaMetadata({
          title: currentTrack.name,
          artist: currentTrack.artist,
          album: currentTrack.album,
          artwork: coverUrl ? [{ src: coverUrl }] : [],
        });
      } catch {
        // ignore unsupported metadata fields
      }
    } else {
      ms.metadata = null;
    }
    ms.playbackState = isPlaying ? 'playing' : currentTrack ? 'paused' : 'none';
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeBind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // ignore unsupported action on older engines
      }
    };
    safeBind('play', () => {
      if (audioRef.current?.paused) actionsRef.current.togglePlay();
    });
    safeBind('pause', () => {
      if (audioRef.current && !audioRef.current.paused) actionsRef.current.togglePlay();
    });
    safeBind('nexttrack', () => actionsRef.current.handleNext());
    safeBind('previoustrack', () => actionsRef.current.handlePrev());
    safeBind('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seekTo(details.seekTime);
      }
    });
    return () => {
      safeBind('play', null);
      safeBind('pause', null);
      safeBind('nexttrack', null);
      safeBind('previoustrack', null);
      safeBind('seekto', null);
    };
  }, [seekTo]);

  const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return {
    audioRef,
    queue,
    currentIdx,
    currentTrack,
    currentTrackId,
    isPlaying,
    playMode,
    volume,
    muted,
    currentTime,
    duration,
    progressPercent,
    isDragging,
    setIsDragging,
    setCurrentTime,
    parsedLyrics,
    activeLyricIdx,
    lyricsLoading,
    actionsRef,
    playTrack,
    togglePlay,
    handleNext,
    handlePrev,
    seekTo,
    cyclePlayMode,
    updateVolume,
    stepVolume,
    toggleMute,
    enqueueNext,
    removeFromQueue,
    resetQueueToLibrary,
    audioHandlers: {
      onPlay: () => setIsPlaying(true),
      onPause: () => setIsPlaying(false),
      onEnded: () => handleNext(true),
      onLoadedMetadata: handleLoadedMetadata,
      onTimeUpdate: handleTimeUpdate,
    },
  };
}
