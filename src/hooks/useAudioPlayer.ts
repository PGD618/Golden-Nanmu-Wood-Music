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
const PERSIST_DEBOUNCE_MS = 350;
const MEDIA_SESSION_ART_CACHE_MAX = 32;

const mediaSessionArtworkCache = new Map<string, string>();

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: string }).name === 'AbortError';
}

/**
 * Convert a local/authenticated cover URL into a compact token-free JPEG data URL
 * so `?token=<secret>` NEVER leaks to OS MediaSession / MPRIS / D-Bus consumers.
 */
function renderSafeArtworkDataUrl(coverPath: string, resolvedUrl: string): Promise<string | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  const cached = mediaSessionArtworkCache.get(coverPath);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#0b0806';
        ctx.fillRect(0, 0, size, size);
        const scale = Math.max(size / (img.naturalWidth || size), size / (img.naturalHeight || size));
        const drawW = (img.naturalWidth || size) * scale;
        const drawH = (img.naturalHeight || size) * scale;
        ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        if (mediaSessionArtworkCache.size >= MEDIA_SESSION_ART_CACHE_MAX) {
          const oldest = mediaSessionArtworkCache.keys().next().value;
          if (oldest) mediaSessionArtworkCache.delete(oldest);
        }
        mediaSessionArtworkCache.set(coverPath, dataUrl);
        resolve(dataUrl);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = resolvedUrl;
  });
}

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

type FadeMode = 'none' | 'in' | 'out';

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

  // Synchronized refs to avoid stale closures and listener churn
  const queueRef = useRef<Track[]>([]);
  queueRef.current = queue;
  const currentTrackIdRef = useRef<string | null>(null);
  currentTrackIdRef.current = currentTrackId;
  const playModeRef = useRef<PlayMode>(playMode);
  playModeRef.current = playMode;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const isDraggingRef = useRef(false);
  const dragTimeRef = useRef(0);

  const restoredRef = useRef(false);
  const userInteractedRef = useRef(false);
  const loadRequestIdRef = useRef(0);
  const errorNotifiedReqIdRef = useRef(-1);
  const pendingSeekRef = useRef<number | null>(null);
  const historyRef = useRef<string[]>([]);
  const lastPersistTimeRef = useRef(0);
  const persistTimerRef = useRef<number | null>(null);
  const pendingPersistOverridesRef = useRef<Partial<PlaybackSnapshot> | null>(null);

  const fadeTimerRef = useRef<number | null>(null);
  const fadeTokenRef = useRef(0);
  const fadeModeRef = useRef<FadeMode>('none');
  const fadeTargetRef = useRef(0);
  const activeFadeFlushRef = useRef<(() => void) | null>(null);
  const fadingOutToPauseRef = useRef(false);
  const fadingOutEndRef = useRef(false);
  const fadeDurationRef = useRef(fadeDurationMs);
  fadeDurationRef.current = fadeDurationMs;
  const targetVolumeRef = useRef(muted ? 0 : volume);

  const isWindowHidden = () =>
    typeof document !== 'undefined' &&
    (document.hidden || document.visibilityState === 'hidden');

  const buildSnapshot = useCallback((overrides?: Partial<PlaybackSnapshot>): PlaybackSnapshot => {
    const audio = audioRef.current;
    const rawTime =
      isDraggingRef.current
        ? dragTimeRef.current
        : audio && Number.isFinite(audio.currentTime)
          ? audio.currentTime
          : currentTimeRef.current;
    return {
      volume: volumeRef.current,
      muted: mutedRef.current,
      playMode: playModeRef.current,
      lastTrackId: currentTrackIdRef.current,
      lastTime: rawTime,
      ...overrides,
    };
  }, []);

  const persistSnapshotNow = useCallback(
    (overrides?: Partial<PlaybackSnapshot>) => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      const merged = {
        ...(pendingPersistOverridesRef.current ?? {}),
        ...(overrides ?? {}),
      };
      pendingPersistOverridesRef.current = null;
      const snapshot = buildSnapshot(merged);
      void storeSet(KEY_PLAYBACK, snapshot, 'playback');
    },
    [buildSnapshot],
  );

  const schedulePersistSnapshot = useCallback(
    (overrides?: Partial<PlaybackSnapshot>, delayMs = PERSIST_DEBOUNCE_MS) => {
      pendingPersistOverridesRef.current = {
        ...(pendingPersistOverridesRef.current ?? {}),
        ...(overrides ?? {}),
      };
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
      }
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = null;
        const merged = pendingPersistOverridesRef.current ?? undefined;
        pendingPersistOverridesRef.current = null;
        const snapshot = buildSnapshot(merged);
        void storeSet(KEY_PLAYBACK, snapshot, 'playback');
      }, delayMs);
    },
    [buildSnapshot],
  );

  const cancelFade = useCallback(() => {
    fadeTokenRef.current += 1;
    fadeModeRef.current = 'none';
    fadingOutToPauseRef.current = false;
    activeFadeFlushRef.current = null;
    if (fadeTimerRef.current !== null) {
      window.clearInterval(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  }, []);

  /**
   * Drive smooth cosine volume ramps using wall-clock `setInterval` instead of
   * `requestAnimationFrame` so Linux Wayland / tray-hidden WebKitGTK windows
   * never stall fade-out pause or fade-in track-switch callbacks.
   */
  const animateVolume = useCallback(
    (
      from: number,
      to: number,
      durationMs: number,
      onComplete?: () => void,
      mode: FadeMode = to >= from ? 'in' : 'out',
    ) => {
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
      fadeModeRef.current = mode;
      fadeTargetRef.current = clampedTo;
      audio.volume = clampedFrom;

      const finish = () => {
        if (token !== fadeTokenRef.current) return;
        if (fadeTimerRef.current !== null) {
          window.clearInterval(fadeTimerRef.current);
          fadeTimerRef.current = null;
        }
        fadeModeRef.current = 'none';
        activeFadeFlushRef.current = null;
        audio.volume = fadeTargetRef.current;
        onComplete?.();
      };

      activeFadeFlushRef.current = finish;

      const tick = () => {
        if (token !== fadeTokenRef.current) return;
        const p = Math.min(1, (Date.now() - startTs) / durationMs);
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * p);
        const target = fadeTargetRef.current;
        let nextVol = clampedFrom + (target - clampedFrom) * eased;
        if (fadeModeRef.current === 'out') {
          nextVol = Math.min(nextVol, targetVolumeRef.current);
        }
        audio.volume = Math.max(0, Math.min(1, nextVol));
        if (p >= 1 || isWindowHidden()) {
          finish();
        }
      };

      fadeTimerRef.current = window.setInterval(tick, 16);
    },
    [cancelFade],
  );

  const stopAndClearAudio = useCallback(() => {
    cancelFade();
    loadRequestIdRef.current += 1;
    fadingOutEndRef.current = false;
    pendingSeekRef.current = null;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    currentTrackIdRef.current = null;
    setCurrentTrackId(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [cancelFade]);

  // Flush pending fade on hide & flush pending debounced playback write on unmount/close
  useEffect(() => {
    const onVisibilityChange = () => {
      if (isWindowHidden() && activeFadeFlushRef.current) {
        activeFadeFlushRef.current();
      }
    };
    const onBeforeUnload = () => {
      if (pendingPersistOverridesRef.current || persistTimerRef.current !== null) {
        persistSnapshotNow();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
      cancelFade();
      if (persistTimerRef.current !== null) {
        persistSnapshotNow();
      }
    };
  }, [cancelFade, persistSnapshotNow]);

  const currentIdx = useMemo(
    () => (currentTrackId ? queue.findIndex((t) => t.id === currentTrackId) : -1),
    [queue, currentTrackId],
  );
  const currentTrack = currentIdx >= 0 ? queue[currentIdx] : null;

  // Race Fix #1: Keep queue & active audio element cleanly in sync when library updates/empties
  useEffect(() => {
    if (libraryTracks.length === 0) {
      stopAndClearAudio();
      queueRef.current = [];
      setQueue([]);
      return;
    }

    const mapById = new Map(libraryTracks.map((t) => [t.id, t]));
    if (currentTrackIdRef.current && !mapById.has(currentTrackIdRef.current)) {
      stopAndClearAudio();
    }

    setQueue((prev) => {
      if (prev.length === 0) {
        queueRef.current = libraryTracks;
        return libraryTracks;
      }
      const updated = prev
        .map((item) => mapById.get(item.id))
        .filter((item): item is Track => Boolean(item));
      const nextQueue = updated.length > 0 ? updated : libraryTracks;
      queueRef.current = nextQueue;
      return nextQueue;
    });
  }, [libraryTracks, stopAndClearAudio]);

  // Race Fix #5: Restore saved playback preferences once hydrated, guarded against user interaction
  useEffect(() => {
    if (!hydrated || restoredRef.current) return;
    restoredRef.current = true;
    let cancelled = false;

    const restore = async () => {
      const saved = await storeGet<PlaybackSnapshot>(KEY_PLAYBACK, 'playback');
      if (cancelled || !saved) return;
      // Do not clobber playback if user already clicked Play/selected a track/adjusted controls
      if (userInteractedRef.current || loadRequestIdRef.current > 0) return;

      const restoredVol =
        typeof saved.volume === 'number' && Number.isFinite(saved.volume)
          ? Math.max(0, Math.min(1, saved.volume))
          : 0.65;
      const restoredMuted = Boolean(saved.muted);
      const restoredMode: PlayMode =
        saved.playMode === 'shuffle' || saved.playMode === 'loop' ? saved.playMode : 'sequence';

      volumeRef.current = restoredVol;
      mutedRef.current = restoredMuted;
      playModeRef.current = restoredMode;
      targetVolumeRef.current = restoredMuted ? 0 : restoredVol;

      setVolume(restoredVol);
      setMuted(restoredMuted);
      setPlayMode(restoredMode);

      if (audioRef.current) {
        audioRef.current.volume = restoredMuted ? 0 : restoredVol;
      }

      if (saved.lastTrackId && libraryTracks.length > 0) {
        const match = libraryTracks.find((t) => t.id === saved.lastTrackId);
        if (match && audioRef.current && !userInteractedRef.current && loadRequestIdRef.current === 0) {
          currentTrackIdRef.current = match.id;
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

    return () => {
      cancelled = true;
    };
  }, [hydrated, libraryTracks]);

  // Race Fix #2: Update target volume without cancelling in-progress fade-out onComplete callbacks
  useEffect(() => {
    const nextTarget = muted ? 0 : volume;
    targetVolumeRef.current = nextTarget;
    const audio = audioRef.current;
    if (!audio) return;

    if (fadeModeRef.current === 'out') {
      // Preserve pending pause / track-switch onComplete callback!
      if (nextTarget <= 0.005) {
        activeFadeFlushRef.current?.();
      } else if (audio.volume > nextTarget) {
        audio.volume = nextTarget;
      }
      return;
    }

    if (fadeModeRef.current === 'in') {
      fadeTargetRef.current = nextTarget;
      if (nextTarget <= 0.005) {
        activeFadeFlushRef.current?.();
      }
      return;
    }

    audio.volume = nextTarget;
  }, [volume, muted]);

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

  // Race Fix #3: Monotonic loadRequestId + ignore AbortError on rapid track switching
  const loadAndPlay = useCallback(
    (track: Track, pushHistory = true) => {
      const audio = audioRef.current;
      if (!audio) return;
      userInteractedRef.current = true;

      if (pushHistory && currentTrackIdRef.current && currentTrackIdRef.current !== track.id) {
        historyRef.current.push(currentTrackIdRef.current);
        if (historyRef.current.length > 50) {
          historyRef.current.shift();
        }
      }

      const src = track.previewAudioUrl || resolveAssetUrl(track.path);
      if (!src) {
        notify(`无法解析音频路径：${track.name}`, 'error');
        return;
      }

      const reqId = ++loadRequestIdRef.current;
      const fadeMs = fadeDurationRef.current;
      const targetVol = targetVolumeRef.current;
      const shouldFadeOutPrev =
        fadeMs > 0 &&
        !isWindowHidden() &&
        !audio.paused &&
        audio.volume > 0.02 &&
        Boolean(audio.getAttribute('src'));

      const startTrack = () => {
        if (reqId !== loadRequestIdRef.current) return;
        fadingOutEndRef.current = false;
        fadingOutToPauseRef.current = false;
        pendingSeekRef.current = null;
        currentTrackIdRef.current = track.id;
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
            if (reqId !== loadRequestIdRef.current) return;
            if (shouldFadeIn && !isWindowHidden()) {
              animateVolume(0, freshTarget, freshFadeMs, undefined, 'in');
            } else {
              audio.volume = freshTarget;
            }
            schedulePersistSnapshot({ lastTrackId: track.id, lastTime: 0 }, 200);
          })
          .catch((err) => {
            if (reqId !== loadRequestIdRef.current || isAbortError(err)) return;
            console.error('播放音频失败:', err);
            audio.volume = targetVolumeRef.current;
            setIsPlaying(false);
            if (errorNotifiedReqIdRef.current !== reqId) {
              errorNotifiedReqIdRef.current = reqId;
              notify(`无法播放《${track.name}》，请检查文件是否存在或格式是否受支持`, 'error');
            }
          });
      };

      if (shouldFadeOutPrev && targetVol > 0) {
        const outMs = Math.min(Math.round(fadeMs * 0.45), 220);
        animateVolume(audio.volume, 0, outMs, startTrack, 'out');
      } else {
        cancelFade();
        startTrack();
      }
    },
    [animateVolume, cancelFade, notify, schedulePersistSnapshot],
  );

  const playTrack = useCallback(
    (track: Track, contextList?: Track[]) => {
      userInteractedRef.current = true;
      if (contextList && contextList.length > 0) {
        queueRef.current = contextList;
        setQueue(contextList);
      } else if (!queueRef.current.some((t) => t.id === track.id)) {
        const nextQueue = [...queueRef.current, track];
        queueRef.current = nextQueue;
        setQueue(nextQueue);
      }
      loadAndPlay(track, true);
    },
    [loadAndPlay],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    userInteractedRef.current = true;

    const activeQueue = queueRef.current;
    const activeTrack = currentTrackIdRef.current
      ? activeQueue.find((t) => t.id === currentTrackIdRef.current) ?? null
      : null;

    if (!activeTrack) {
      if (activeQueue.length > 0) {
        loadAndPlay(activeQueue[0], false);
      } else {
        notify('当前播放列表为空，请先导入音乐', 'info');
      }
      return;
    }

    const fadeMs = fadeDurationRef.current;
    const targetVol = targetVolumeRef.current;

    if (audio.paused || fadingOutToPauseRef.current) {
      if (!audio.getAttribute('src')) {
        loadAndPlay(activeTrack, false);
        return;
      }
      const reqId = ++loadRequestIdRef.current;
      const startVol = fadingOutToPauseRef.current ? audio.volume : 0;
      cancelFade();
      fadingOutEndRef.current = false;
      const inMs = Math.min(fadeMs, 320);
      const shouldFadeIn = inMs > 0 && targetVol > 0 && !isWindowHidden();
      audio.volume = shouldFadeIn ? startVol : targetVol;
      audio
        .play()
        .then(() => {
          if (reqId !== loadRequestIdRef.current) return;
          if (shouldFadeIn && !isWindowHidden()) {
            animateVolume(startVol, targetVolumeRef.current, inMs, undefined, 'in');
          } else {
            audio.volume = targetVolumeRef.current;
          }
        })
        .catch((err) => {
          if (reqId !== loadRequestIdRef.current || isAbortError(err)) return;
          console.error('恢复播放失败:', err);
          audio.volume = targetVolumeRef.current;
          setIsPlaying(false);
          if (errorNotifiedReqIdRef.current !== reqId) {
            errorNotifiedReqIdRef.current = reqId;
            notify(`播放失败：${activeTrack.name}`, 'error');
          }
        });
    } else {
      const outMs = Math.min(fadeMs, 240);
      if (outMs > 0 && !isWindowHidden() && audio.volume > 0.01) {
        fadingOutToPauseRef.current = true;
        animateVolume(
          audio.volume,
          0,
          outMs,
          () => {
            fadingOutToPauseRef.current = false;
            audio.pause();
            audio.volume = targetVolumeRef.current;
            persistSnapshotNow();
          },
          'out',
        );
      } else {
        cancelFade();
        audio.pause();
        audio.volume = targetVolumeRef.current;
        persistSnapshotNow();
      }
    }
  }, [animateVolume, cancelFade, loadAndPlay, notify, persistSnapshotNow]);

  const handleNext = useCallback(
    (autoAdvance = false) => {
      const activeQueue = queueRef.current;
      if (activeQueue.length === 0) return;

      const idx = currentTrackIdRef.current
        ? activeQueue.findIndex((t) => t.id === currentTrackIdRef.current)
        : -1;
      const activeTrack = idx >= 0 ? activeQueue[idx] : null;
      const mode = playModeRef.current;

      if (autoAdvance && mode === 'loop' && activeTrack) {
        const audio = audioRef.current;
        if (audio) {
          // Race Fix #5: cancel any lingering end-of-track fade-out before replaying in loop mode
          cancelFade();
          fadingOutEndRef.current = false;
          const reqId = ++loadRequestIdRef.current;
          const freshTarget = targetVolumeRef.current;
          const freshFadeMs = fadeDurationRef.current;
          const shouldFadeIn = freshFadeMs > 0 && freshTarget > 0 && !isWindowHidden();
          audio.currentTime = 0;
          setCurrentTime(0);
          audio.volume = shouldFadeIn ? 0 : freshTarget;
          audio
            .play()
            .then(() => {
              if (reqId !== loadRequestIdRef.current) return;
              if (shouldFadeIn && !isWindowHidden()) {
                animateVolume(0, targetVolumeRef.current, freshFadeMs, undefined, 'in');
              } else {
                audio.volume = targetVolumeRef.current;
              }
            })
            .catch((err) => {
              if (reqId !== loadRequestIdRef.current || isAbortError(err)) return;
              setIsPlaying(false);
            });
        }
        return;
      }

      if (mode === 'shuffle') {
        if (activeQueue.length === 1) {
          loadAndPlay(activeQueue[0], false);
          return;
        }
        let nextIdx = idx;
        let guard = 0;
        while (nextIdx === idx && guard < 8) {
          nextIdx = Math.floor(Math.random() * activeQueue.length);
          guard += 1;
        }
        loadAndPlay(activeQueue[nextIdx], true);
        return;
      }

      const nextIdx = idx >= 0 ? (idx + 1) % activeQueue.length : 0;
      loadAndPlay(activeQueue[nextIdx], true);
    },
    [animateVolume, cancelFade, loadAndPlay],
  );

  const handlePrev = useCallback(() => {
    const activeQueue = queueRef.current;
    if (activeQueue.length === 0) return;

    if (audioRef.current && audioRef.current.currentTime > 3) {
      fadingOutEndRef.current = false;
      if (!audioRef.current.paused && audioRef.current.volume < targetVolumeRef.current) {
        cancelFade();
        audioRef.current.volume = targetVolumeRef.current;
      }
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      schedulePersistSnapshot({ lastTime: 0 });
      return;
    }

    if (playModeRef.current === 'shuffle' && historyRef.current.length > 0) {
      while (historyRef.current.length > 0) {
        const prevId = historyRef.current.pop();
        const found = activeQueue.find((t) => t.id === prevId);
        if (found) {
          loadAndPlay(found, false);
          return;
        }
      }
    }

    const idx = currentTrackIdRef.current
      ? activeQueue.findIndex((t) => t.id === currentTrackIdRef.current)
      : -1;
    const prevIdx = idx > 0 ? idx - 1 : activeQueue.length - 1;
    loadAndPlay(activeQueue[prevIdx], false);
  }, [cancelFade, loadAndPlay, schedulePersistSnapshot]);

  const seekTo = useCallback(
    (seconds: number) => {
      userInteractedRef.current = true;
      const audio = audioRef.current;
      const maxDur = audio?.duration || durationRef.current;
      const clamped = Math.max(
        0,
        Math.min(seconds, Number.isFinite(maxDur) && maxDur > 0 ? maxDur : seconds),
      );
      dragTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (audio) {
        fadingOutEndRef.current = false;
        if (!audio.paused && audio.volume < targetVolumeRef.current) {
          cancelFade();
          audio.volume = targetVolumeRef.current;
        }
        audio.currentTime = clamped;
      }
      schedulePersistSnapshot({ lastTime: clamped });
    },
    [cancelFade, schedulePersistSnapshot],
  );

  const beginSeek = useCallback(() => {
    isDraggingRef.current = true;
    dragTimeRef.current = currentTimeRef.current;
    setIsDragging(true);
  }, []);

  const previewSeek = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      const maxDur = audio?.duration || durationRef.current;
      const clamped = Math.max(
        0,
        Math.min(seconds, Number.isFinite(maxDur) && maxDur > 0 ? maxDur : seconds),
      );
      dragTimeRef.current = clamped;
      setCurrentTime(clamped);
      // Support keyboard scrubbing on range input (when change fires without pointerdown)
      if (!isDraggingRef.current) {
        seekTo(clamped);
      }
    },
    [seekTo],
  );

  const commitSeek = useCallback(
    (seconds?: number) => {
      if (!isDraggingRef.current && seconds === undefined) return;
      const target = seconds !== undefined ? seconds : dragTimeRef.current;
      isDraggingRef.current = false;
      setIsDragging(false);
      seekTo(target);
    },
    [seekTo],
  );

  // Ensure slider dragging commits cleanly if pointer is released outside slider
  useEffect(() => {
    if (!isDragging) return;
    const stopDragging = () => {
      commitSeek();
    };
    window.addEventListener('pointerup', stopDragging);
    window.addEventListener('mouseup', stopDragging);
    return () => {
      window.removeEventListener('pointerup', stopDragging);
      window.removeEventListener('mouseup', stopDragging);
    };
  }, [isDragging, commitSeek]);

  const cyclePlayMode = useCallback(() => {
    userInteractedRef.current = true;
    const prev = playModeRef.current;
    const next: PlayMode =
      prev === 'sequence' ? 'shuffle' : prev === 'shuffle' ? 'loop' : 'sequence';
    playModeRef.current = next;
    setPlayMode(next);
    schedulePersistSnapshot({ playMode: next }, 200);
  }, [schedulePersistSnapshot]);

  const updateVolume = useCallback(
    (nextVol: number) => {
      userInteractedRef.current = true;
      const clamped = Math.max(0, Math.min(1, Number(nextVol.toFixed(2))));
      volumeRef.current = clamped;
      setVolume(clamped);
      if (clamped > 0 && mutedRef.current) {
        mutedRef.current = false;
        setMuted(false);
        schedulePersistSnapshot({ volume: clamped, muted: false });
      } else {
        schedulePersistSnapshot({ volume: clamped });
      }
    },
    [schedulePersistSnapshot],
  );

  const stepVolume = useCallback(
    (delta: number) => {
      const base = mutedRef.current ? 0 : volumeRef.current;
      updateVolume(base + delta);
    },
    [updateVolume],
  );

  const toggleMute = useCallback(() => {
    userInteractedRef.current = true;
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    schedulePersistSnapshot({ muted: next }, 200);
  }, [schedulePersistSnapshot]);

  const enqueueNext = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        const without = prev.filter((t) => t.id !== track.id);
        const curPos = currentTrackIdRef.current
          ? without.findIndex((t) => t.id === currentTrackIdRef.current)
          : -1;
        const insertAt = curPos >= 0 ? curPos + 1 : 0;
        const next = [...without];
        next.splice(insertAt, 0, track);
        queueRef.current = next;
        return next;
      });
      notify(`已将《${track.name}》添加到下一首播放`, 'info');
    },
    [notify],
  );

  // Race Fix #4: Compute queue update & execute audio side effects OUTSIDE setQueue updater
  const removeFromQueue = useCallback(
    (trackId: string) => {
      const prev = queueRef.current;
      const idx = prev.findIndex((t) => t.id === trackId);
      if (idx === -1) return;

      const next = prev.filter((t) => t.id !== trackId);
      queueRef.current = next;
      setQueue(next);

      if (trackId === currentTrackIdRef.current) {
        if (next.length === 0) {
          stopAndClearAudio();
        } else {
          const replacement = next[Math.min(idx, next.length - 1)];
          loadAndPlay(replacement, false);
        }
      }
    },
    [loadAndPlay, stopAndClearAudio],
  );

  const resetQueueToLibrary = useCallback(() => {
    queueRef.current = libraryTracks;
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
    if (!audio || isDraggingRef.current) return;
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
        animateVolume(audio.volume, 0, Math.max(120, remaining * 1000), undefined, 'out');
      } else if (remaining > fadeSec + 0.5 && fadingOutEndRef.current) {
        fadingOutEndRef.current = false;
      }
    }
    const now = Date.now();
    if (now - lastPersistTimeRef.current > 5000) {
      lastPersistTimeRef.current = now;
      schedulePersistSnapshot({ lastTime: t }, 250);
    }
  }, [animateVolume, schedulePersistSnapshot]);

  // Race Fix #5: Explicit <audio onError> handler
  const handleAudioError = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audio.getAttribute('src') || !currentTrackIdRef.current) {
      return;
    }
    const reqId = loadRequestIdRef.current;
    cancelFade();
    fadingOutEndRef.current = false;
    setIsPlaying(false);
    if (errorNotifiedReqIdRef.current !== reqId) {
      errorNotifiedReqIdRef.current = reqId;
      const track = queueRef.current.find((t) => t.id === currentTrackIdRef.current);
      notify(
        `音频读取或解码失败${track ? `：《${track.name}》` : ''}，请检查文件是否完整或受支持`,
        'error',
      );
    }
  }, [cancelFade, notify]);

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

  // Sync system MediaSession metadata WITHOUT leaking `?token=<secret>` to MPRIS/D-Bus
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    let cancelled = false;

    if (!currentTrack) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }

    const applyMetadata = (artwork: MediaImage[]) => {
      try {
        ms.metadata = new MediaMetadata({
          title: currentTrack.name,
          artist: currentTrack.artist,
          album: currentTrack.album,
          artwork,
        });
      } catch {
        // ignore unsupported metadata fields
      }
    };

    const rawCover = currentTrack.coverPath;
    if (!rawCover) {
      applyMetadata([]);
    } else if (rawCover.startsWith('data:')) {
      applyMetadata([{ src: rawCover }]);
    } else {
      const cachedDataUrl = mediaSessionArtworkCache.get(rawCover);
      if (cachedDataUrl) {
        applyMetadata([{ src: cachedDataUrl, sizes: '256x256', type: 'image/jpeg' }]);
      } else {
        // Never expose authenticated `http://127.0.0.1:<port>/media?token=...` to MPRIS!
        applyMetadata([]);
        const resolvedUrl = resolveAssetUrl(rawCover);
        if (resolvedUrl) {
          void renderSafeArtworkDataUrl(rawCover, resolvedUrl).then((dataUrl) => {
            if (cancelled || !dataUrl) return;
            applyMetadata([{ src: dataUrl, sizes: '256x256', type: 'image/jpeg' }]);
          });
        }
      }
    }

    ms.playbackState = isPlaying ? 'playing' : 'paused';

    return () => {
      cancelled = true;
    };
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
    beginSeek,
    previewSeek,
    commitSeek,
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
      onError: handleAudioError,
    },
  };
}
