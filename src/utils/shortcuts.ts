import type { ShortcutAction } from '../types/music';

export const SHORTCUT_LABELS: Record<ShortcutAction, { label: string; desc: string }> = {
  playPause: { label: '播放 / 暂停', desc: '全局切换当前曲目播放状态' },
  next: { label: '下一首', desc: '按当前播放模式切换下一曲' },
  prev: { label: '上一首', desc: '返回上一曲或重播当前曲目' },
  volUp: { label: '增加音量', desc: '以 10% 步进调高音量' },
  volDown: { label: '减小音量', desc: '以 10% 步进降低音量' },
};

const MODIFIER_KEYS = new Set([
  'Control',
  'Alt',
  'Shift',
  'Meta',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

const SPECIAL_KEY_MAP: Record<string, string> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  Spacebar: 'Space',
  Enter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Tab: 'Tab',
  MediaPlayPause: 'MediaPlayPause',
  MediaTrackNext: 'MediaTrackNext',
  MediaTrackPrevious: 'MediaTrackPrevious',
  MediaStop: 'MediaStop',
  AudioVolumeUp: 'AudioVolumeUp',
  AudioVolumeDown: 'AudioVolumeDown',
  AudioVolumeMute: 'AudioVolumeMute',
};

const CODE_KEY_MAP: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Space: 'Space',
};

export interface RecordedShortcut {
  accelerator?: string;
  cancelled?: boolean;
  error?: string;
}

/**
 * Normalize a browser KeyboardEvent into a valid Tauri global-shortcut accelerator string.
 * Fixes `ArrowRight -> Right` (instead of `ARROWRIGHT`), AltGr / Shift-modified character codes,
 * and ensures global shortcuts use a modifier (unless it's a function or media key).
 */
export function keyboardEventToShortcut(e: KeyboardEvent): RecordedShortcut | null {
  if (e.key === 'Escape') {
    return { cancelled: true };
  }

  if (MODIFIER_KEYS.has(e.key)) {
    return null;
  }

  let mainKey: string | null = null;

  if (SPECIAL_KEY_MAP[e.key]) {
    mainKey = SPECIAL_KEY_MAP[e.key];
  } else if (/^F([1-9]|1[0-2])$/i.test(e.key)) {
    mainKey = e.key.toUpperCase();
  } else if (/^Key[A-Z]$/.test(e.code)) {
    mainKey = e.code.slice(3);
  } else if (/^Digit[0-9]$/.test(e.code)) {
    mainKey = e.code.slice(5);
  } else if (CODE_KEY_MAP[e.code]) {
    mainKey = CODE_KEY_MAP[e.code];
  } else if (e.key.length === 1 && /^[a-zA-Z0-9]$/.test(e.key)) {
    mainKey = e.key.toUpperCase();
  }

  if (!mainKey) {
    return { error: `不支持的按键: ${e.key}` };
  }

  const modifiers: string[] = [];
  if (e.ctrlKey) modifiers.push('Ctrl');
  if (e.altKey) modifiers.push('Alt');
  if (e.shiftKey) modifiers.push('Shift');
  if (e.metaKey) modifiers.push('Super');

  const isStandaloneAllowed =
    /^F([1-9]|1[0-2])$/.test(mainKey) ||
    mainKey.startsWith('Media') ||
    mainKey.startsWith('AudioVolume');

  if (modifiers.length === 0 && !isStandaloneAllowed) {
    return { error: '全局快捷键请配合 Ctrl / Alt / Shift 组合使用（或使用 F1–F12 / 媒体键）' };
  }

  return {
    accelerator: [...modifiers, mainKey].join('+'),
  };
}

/**
 * Repair previously persisted legacy invalid keys like `Alt+ARROWRIGHT` -> `Alt+Right`.
 */
export function normalizeLegacyShortcut(raw: string): string {
  if (!raw) return raw;
  return raw
    .split('+')
    .map((part) => {
      const upper = part.trim().toUpperCase();
      switch (upper) {
        case 'ARROWRIGHT':
          return 'Right';
        case 'ARROWLEFT':
          return 'Left';
        case 'ARROWUP':
          return 'Up';
        case 'ARROWDOWN':
          return 'Down';
        case ' ':
          return 'Space';
        default:
          return part.trim();
      }
    })
    .join('+');
}
