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
  lyricOffsetMs?: number;
  fadeDurationMs?: number;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

export function useAudioPlayer({
  libraryTracks,
  hydrated,
  lyricOffsetMs = 0,
  fadeDurationMs = 250,
  notify,
}: UseAudioPlayerOptions) {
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
  const lastPersistTimeRef = useRef(0);
  const fadeTimerRef = useRef<number | null>(null);
  const fadeTokenRef = useRef(0);
  const activeFadeFlushRef = useRef<(() => void) | null>(null);
  const fadingOutToPauseRef = useRef(false);
  const fadingOutEndRef = useRef(false);
  const fadeDurationRef = useRef(fadeDurationMs);
  fadeDurationRef.current = fadeDurationMs;
  const targetVolumeRef = useRef(muted ? 0 : volume);
  targetVolumeRef.current = muted ? 0 : volume;

  const isWindowHidden = () =>
    typeof document !== 'undefined' &&
    (document.hidden || document.visibilityState === 'hidden');

  const cancelFade = useCallback(() => {
    fadeTokenRef.current += 1;
    fadingOutToPauseRef.current = false;
    activeFadeFlushRef.current = null;
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  /**
   * Drive smooth cosine volume ramps using wall-clock `setInterval` instead of
   * `requestAnimationFrame`. On Linux Wayland / tray-hidden WebKitGTK windows,
   * `rAF` is suspended completely when the surface is occluded or hidden, which
   * previously stalled background global pause callbacks and left next-track
   * fade-ins stuck at volume 0 until the window regained visibility.
   */
  const animateVolume = useCallback(
    (from: number, to: number, durationMs: number, onComplete?: () => void) => {
      cancelFade();
      const audio = audioRef.current;
      if (!audio) {
        onComplete?.();
        return;
      }
      const clampedFrom = Math.max(0, Math.min(1, from));
      const clampedTo = Math.max(0, Math.min(1, to));
      if (isWindowHidden() || durationMs <= 16 || Math.abs(clampedFrom - clampedTo) < 0.005) {
        audio.volume = clampedTo;
        onComplete?.();
        return;
      }

      const token = fadeTokenRef.current;
      const startTs = Date.now();
      audio.volume = clampedFrom;

      const finish = () => {
        if (token !== fadeTokenRef.current) return;
        if (fadeTimerRef.current !== null) {
          window.clearInterval(fadeTimerRef.current);
          fadeTimerRef.current = null;
        }
        activeFadeFlushRef.current = null;
        audio.volume = clampedTo;
        onComplete?.();
      };

      activeFadeFlushRef.current = finish;

      const tick = () => {
        if (token !== fadeTokenRef.current) return;
        const p = Math.min(1, (Date.now() - startTs) / durationMs);
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * p);
        audio.volume = clampedFrom + (clampedTo - clampedFrom) * eased;
        if (p >= 1 || isWindowHidden()) {
          finish();
        }
      };

      fadeTimerRef.current = window.setInterval(tick, 16);
    },
    [cancelFade],
  );

  // If the window gets hidden to tray / minimized mid-fade, flush immediately so
  // audio.volume never stalls at 0 and pending pause/switch callbacks complete right away.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (isWindowHidden() && activeFadeFlushRef.current) {
        activeFadeFlushRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cancelFade();
    };
  }, [cancelFade]);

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

  // Sync audio element volume immediately when user adjusts volume/mute
  useEffect(() => {
    cancelFade();
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted, cancelFade]);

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

    setLyricsLoading(true);
    fetchTrackLyrics(currentTrack.path)
      .then((text) => {
        if (cancelled) return;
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
    () =>
      parsedLyrics.synced
        ? findActiveLyricIndex(parsedLyrics.lines, currentTime + lyricOffsetMs / 1000)
        : -1,
    [parsedLyrics, currentTime, lyricOffsetMs],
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

      const src = track.previewAudioUrl || resolveAssetUrl(track.path);
      if (!src) {
        notify(`无法解析音频路径：${track.name}`, 'error');
        return;
      }

      const fadeMs = fadeDurationRef.current;
      const targetVol = targetVolumeRef.current;
      const shouldFadeOutPrev =
        fadeMs > 0 &&
        !isWindowHidden() &&
        !audio.paused &&
        audio.volume > 0.02 &&
        Boolean(audio.src);

      const startTrack = () => {
        fadingOutEndRef.current = false;
        fadingOutToPauseRef.current = false;
        pendingSeekRef.current = null;
        setCurrentTrackId(track.id);
        setCurrentTime(0);
        setDuration(track.duration || 0);

        audio.src = src;
        audio.load();
        const freshTarget = targetVolumeRef.current;
        const freshFadeMs = fadeDurationRef.current;
        const shouldFadeIn = freshFadeMs > 0 && freshTarget > 0 && !isWindowHidden();
        audio.volume = shouldFadeIn ? 0 : freshTarget;
        audio
          .play()
          .then(() => {
            if (shouldFadeIn && !isWindowHidden()) {
              animateVolume(0, freshTarget, freshFadeMs);
            } else {
              audio.volume = freshTarget;
            }
            persistSnapshot({ lastTrackId: track.id, lastTime: 0 });
          })
          .catch((err) => {
            console.error('播放音频失败:', err);
            audio.volume = freshTarget;
            setIsPlaying(false);
            notify(`无法播放《${track.name}》，请检查文件是否存在或格式是否受支持`, 'error');
          });
      };

      if (shouldFadeOutPrev && targetVol > 0) {
        const outMs = Math.min(Math.round(fadeMs * 0.45), 220);
        animateVolume(audio.volume, 0, outMs, startTrack);
      } else {
        cancelFade();
        startTrack();
      }
    },
    [animateVolume, cancelFade, currentTrackId, notify, persistSnapshot],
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

    const fadeMs = fadeDurationRef.current;
    const targetVol = targetVolumeRef.current;

    if (audio.paused || fadingOutToPauseRef.current) {
      if (!audio.src) {
        loadAndPlay(currentTrack, false);
        return;
      }
      const startVol = fadingOutToPauseRef.current ? audio.volume : 0;
      cancelFade();
      fadingOutEndRef.current = false;
      const inMs = Math.min(fadeMs, 320);
      const shouldFadeIn = inMs > 0 && targetVol > 0 && !isWindowHidden();
      audio.volume = shouldFadeIn ? startVol : targetVol;
      audio
        .play()
        .then(() => {
          if (shouldFadeIn && !isWindowHidden()) {
            animateVolume(startVol, targetVol, inMs);
          } else {
            audio.volume = targetVol;
          }
        })
        .catch((err) => {
          console.error('恢复播放失败:', err);
          audio.volume = targetVol;
          notify(`播放失败：${currentTrack.name}`, 'error');
        });
    } else {
      const outMs = Math.min(fadeMs, 240);
      if (outMs > 0 && !isWindowHidden() && audio.volume > 0.01) {
        fadingOutToPauseRef.current = true;
        animateVolume(audio.volume, 0, outMs, () => {
          fadingOutToPauseRef.current = false;
          audio.pause();
          audio.volume = targetVolumeRef.current;
          persistSnapshot();
        });
      } else {
        cancelFade();
        audio.pause();
        audio.volume = targetVolumeRef.current;
        persistSnapshot();
      }
    }
  }, [animateVolume, cancelFade, currentTrack, loadAndPlay, notify, persistSnapshot, queue]);

  const handleNext = useCallback(
    (autoAdvance = false) => {
      if (queue.length === 0) return;

      if (autoAdvance && playMode === 'loop' && currentTrack) {
        const audio = audioRef.current;
        if (audio) {
          fadingOutEndRef.current = false;
          const freshTarget = targetVolumeRef.current;
          const freshFadeMs = fadeDurationRef.current;
          const shouldFadeIn = freshFadeMs > 0 && freshTarget > 0 && !isWindowHidden();
          audio.currentTime = 0;
          audio.volume = shouldFadeIn ? 0 : freshTarget;
          audio
            .play()
            .then(() => {
              if (shouldFadeIn && !isWindowHidden()) {
                animateVolume(0, freshTarget, freshFadeMs);
              } else {
                audio.volume = freshTarget;
              }
            })
            .catch(() => setIsPlaying(false));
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
        fadingOutEndRef.current = false;
        if (!audio.paused && audio.volume < targetVolumeRef.current) {
          cancelFade();
          audio.volume = targetVolumeRef.current;
        }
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
      const fadeSec = fadeDurationRef.current / 1000;
      const remaining = audio.duration - t;
      if (
        fadeSec > 0 &&
        !isWindowHidden() &&
        audio.duration > 6 &&
        remaining > 0.05 &&
        remaining <= fadeSec &&
        !fadingOutEndRef.current &&
        !audio.paused &&
        targetVolumeRef.current > 0
      ) {
        fadingOutEndRef.current = true;
        animateVolume(audio.volume, 0, Math.max(120, remaining * 1000));
      } else if (remaining > fadeSec + 0.5 && fadingOutEndRef.current) {
        fadingOutEndRef.current = false;
      }
    }
    const now = Date.now();
    if (now - lastPersistTimeRef.current > 5000) {
      lastPersistTimeRef.current = now;
      persistSnapshot({ lastTime: t });
    }
  }, [animateVolume, isDragging, persistSnapshot]);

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
