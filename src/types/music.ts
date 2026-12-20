export type PlayMode = 'sequence' | 'shuffle' | 'loop';

export type ShortcutAction = 'playPause' | 'next' | 'prev' | 'volUp' | 'volDown';

export type NavView = 'all' | 'artists' | 'albums' | 'settings' | 'about';

export type LayoutMode = 'grid' | 'list';

export type SortKey = 'default' | 'name' | 'artist' | 'album' | 'duration';

export type ThemeMode = 'dark' | 'light';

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
  sampleRate?: number | null;
  bitDepth?: number | null;
  bitrate?: number | null;
  channels?: number | null;
  fileSize?: number | null;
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
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  closeToTray: boolean;
  autoStart: boolean;
  showLyricTimestamps: boolean;
  /** Whether to display bilingual translation sub-lines when present */
  showLyricTranslation: boolean;
  /** Global lyric clock offset in milliseconds (+ advances lyrics earlier, - delays) */
  lyricOffsetMs: number;
  /** Audio fade-in / fade-out duration in ms (0 disables fade) */
  fadeDurationMs: number;
  shortcuts: ShortcutMap;
  /** Optional, disabled-by-default Now Playing status sync to user's my-web site */
  syncEnabled: boolean;
  syncEndpoint: string;
  syncToken: string;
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

export interface ReleaseUpdateInfo {
  latestVersion: string;
  hasUpdate: boolean;
  releaseUrl: string;
  publishedAt?: string;
}

export const APP_VERSION = '0.3.1';

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  playPause: 'Alt+P',
  next: 'Alt+Right',
  prev: 'Alt+Left',
  volUp: 'Alt+Up',
  volDown: 'Alt+Down',
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  sidebarCollapsed: false,
  closeToTray: true,
  autoStart: false,
  showLyricTimestamps: false,
  showLyricTranslation: true,
  lyricOffsetMs: 0,
  fadeDurationMs: 250,
  shortcuts: { ...DEFAULT_SHORTCUTS },
  syncEnabled: false,
  syncEndpoint: '',
  syncToken: '',
};
