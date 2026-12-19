export type PlayMode = 'sequence' | 'shuffle' | 'loop';

export type ShortcutAction = 'playPause' | 'next' | 'prev' | 'volUp' | 'volDown';

export type NavView = 'all' | 'favorites' | 'artists' | 'albums';

export type LayoutMode = 'grid' | 'list';

export type SortKey = 'default' | 'name' | 'artist' | 'album' | 'duration' | 'favorites';

export interface Track {
  id: string;
  name: string;
  path: string;
  artist: string;
  album: string;
  duration: number;
  coverPath?: string | null;
  hasLyrics: boolean;
  format: string;
  /** Optional inline audio data URL or demo lyrics used only in browser preview mode */
  previewAudioUrl?: string;
  previewLyrics?: string;
}

export interface ScanResult {
  tracks: Track[];
  scannedDirs: string[];
  missingDirs: string[];
}

export interface CacheStats {
  fileCount: number;
  totalBytes: number;
}

export interface ShortcutMap {
  playPause: string;
  next: string;
  prev: string;
  volUp: string;
  volDown: string;
}

export interface ShortcutEnvInfo {
  platform: string;
  isWayland: boolean;
  portalAvailable: boolean;
  portalBound: boolean;
  boundTriggers: Record<string, string>;
}

export interface AppSettings {
  closeToTray: boolean;
  autoStart: boolean;
  showLyricTimestamps: boolean;
  /** Whether to display bilingual translation sub-lines when present */
  showLyricTranslation: boolean;
  /** Global lyric clock offset in milliseconds (+ advances lyrics earlier, - delays) */
  lyricOffsetMs: number;
  shortcuts: ShortcutMap;
}

export interface PlaybackSnapshot {
  volume: number;
  muted: boolean;
  playMode: PlayMode;
  lastTrackId: string | null;
  lastTime: number;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
}

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  playPause: 'Alt+P',
  next: 'Alt+Right',
  prev: 'Alt+Left',
  volUp: 'Alt+Up',
  volDown: 'Alt+Down',
};

export const DEFAULT_SETTINGS: AppSettings = {
  closeToTray: true,
  autoStart: false,
  showLyricTimestamps: false,
  showLyricTranslation: true,
  lyricOffsetMs: 0,
  shortcuts: { ...DEFAULT_SHORTCUTS },
};
