import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, findActiveLyricIndex } from '../src/utils/lrc.ts';
import { keyboardEventToShortcut, normalizeLegacyShortcut } from '../src/utils/shortcuts.ts';
import {
  compareSemver,
  folderDisplayName,
  formatAudioBadge,
  formatBytes,
  formatChannels,
  formatSampleRate,
  formatTime,
  isHiResTrack,
} from '../src/utils/format.ts';

test('parseLyrics expands multi-timestamp chorus lines and sorts chronologically', () => {
  const raw = `[ti:Test]
[ar:Artist]
[00:02.50][00:15.00]Chorus line
[00:08.00]Verse line`;
  const parsed = parseLyrics(raw);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.hasEnhancedWords, false);
  assert.equal(parsed.hasTranslations, false);
  assert.equal(parsed.lines.length, 3);
  assert.deepEqual(
    parsed.lines.map((l) => [l.time, l.text]),
    [
      [2.5, 'Chorus line'],
      [8, 'Verse line'],
      [15, 'Chorus line'],
    ],
  );
});

test('parseLyrics follows standard LRC [offset:] sign and preserves empty end-markers', () => {
  // Standard LRC spec: +500 shifts lyrics 500ms earlier (1.00 -> 0.50)
  const shifted = parseLyrics(`[offset:500]\n[00:01.00]Shifted`);
  assert.equal(shifted.lines[0].time, 0.5);

  const delayed = parseLyrics(`[offset:-500]\n[00:01.00]Delayed`);
  assert.equal(delayed.lines[0].time, 1.5);

  const withEndMarker = parseLyrics(`[00:29.32]First phrase\n[00:32.03]\n[00:34.16]Second phrase`);
  assert.equal(withEndMarker.lines.length, 2);
  assert.equal(withEndMarker.lines[0].endTime, 32.03);
});

test('parseLyrics parses Enhanced LRC word spans, closing endTime, and preserves plain credit lines', () => {
  const raw = `[00:00.00]金丝流光 - 林间雅乐
[00:01.20]词 / 曲：林间雅乐
[00:03.20]<00:03.20>一<00:03.48>抹<00:03.76>金<00:04.06>丝<00:04.38>浮<00:04.70>光<00:05.12>
[00:06.00]版权声明 · 纯文本尾行`;

  const parsed = parseLyrics(raw);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.hasEnhancedWords, true);
  assert.equal(parsed.lines.length, 4);

  // Credit and footer lines must NOT have synthetic word spans
  assert.equal(parsed.lines[0].words, undefined);
  assert.equal(parsed.lines[1].words, undefined);
  assert.equal(parsed.lines[3].words, undefined);

  const vocal = parsed.lines[2];
  assert.equal(vocal.text, '一抹金丝浮光');
  assert.equal(vocal.time, 3.2);
  assert.equal(vocal.endTime, 5.12);
  assert.equal(vocal.words?.length, 6);
  assert.equal(vocal.words?.[0].text, '一');
  assert.equal(vocal.words?.[0].start, 3.2);
  assert.equal(vocal.words?.[0].end, 3.48);
  assert.ok(!vocal.words?.[0].isPauseSpace);
  assert.equal(vocal.words?.[5].text, '光');
  assert.equal(vocal.words?.[5].start, 4.7);
  assert.equal(vocal.words?.[5].end, 5.12);
  assert.ok(!vocal.words?.[5].isPauseSpace);
});

test('parseLyrics merges same-timestamp bilingual lines, preserves breath spaces, and handles zero-duration punctuation', () => {
  const raw = `[00:10.00]<00:10.00>Golden <00:10.80>silk<00:11.40> <00:12.20>drifts<00:12.80>, <00:12.80>softly<00:13.60>
[00:10.02]一缕金丝轻轻流淌`;

  const parsed = parseLyrics(raw);
  assert.equal(parsed.hasEnhancedWords, true);
  assert.equal(parsed.hasTranslations, true);
  assert.equal(parsed.lines.length, 1);

  const line = parsed.lines[0];
  assert.equal(line.text, 'Golden silk drifts, softly');
  assert.equal(line.translation, '一缕金丝轻轻流淌');
  assert.equal(line.endTime, 13.6);

  const pauseSpace = line.words?.find((w) => w.isPauseSpace);
  assert.ok(pauseSpace, 'Expected mid-line breath pause space span');
  assert.equal(pauseSpace.text, ' ');
  assert.equal(pauseSpace.start, 11.4);
  assert.equal(pauseSpace.end, 12.2);

  const comma = line.words?.find((w) => w.text === ', ');
  assert.ok(comma, 'Expected zero-duration punctuation span');
  assert.equal(comma.start, 12.8);
  assert.equal(comma.end, 12.8);
});

test('findActiveLyricIndex and shortcut/format utilities behave deterministically', () => {
  const parsed = parseLyrics(`[00:01.00]A\n[00:05.00]B\n[00:10.00]C`);
  assert.equal(findActiveLyricIndex(parsed.lines, 0.2), -1);
  assert.equal(findActiveLyricIndex(parsed.lines, 1.0), 0);
  // Includes 30ms pre-mount lead for smooth first-character sweep
  assert.equal(findActiveLyricIndex(parsed.lines, 4.98), 1);
  assert.equal(findActiveLyricIndex(parsed.lines, 12.0), 2);

  const right = keyboardEventToShortcut({
    key: 'ArrowRight',
    code: 'ArrowRight',
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    metaKey: false,
  });
  assert.deepEqual(right, { accelerator: 'Alt+Right' });
  assert.equal(normalizeLegacyShortcut('Alt+ARROWRIGHT'), 'Alt+Right');
  assert.equal(formatTime(125.9), '2:05');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(folderDisplayName('/home/user/Music/FLAC/'), 'FLAC');
});

test('audio quality formatters and semver comparison work accurately', () => {
  assert.equal(formatSampleRate(44100), '44.1 kHz');
  assert.equal(formatSampleRate(96000), '96 kHz');
  assert.equal(formatChannels(2), '立体声 (2ch)');
  assert.equal(isHiResTrack({ format: 'FLAC', bitDepth: 24, sampleRate: 48000 }), true);
  assert.equal(isHiResTrack({ format: 'FLAC', bitDepth: 16, sampleRate: 44100 }), false);
  assert.equal(isHiResTrack({ format: 'MP3', bitDepth: null, sampleRate: 48000 }), false);

  assert.deepEqual(
    formatAudioBadge({ format: 'FLAC', bitDepth: 24, sampleRate: 96000, bitrate: 2800 }),
    { primary: 'Hi-Res', specText: '24bit/96kHz', isHiRes: true, isLossless: true },
  );
  assert.deepEqual(
    formatAudioBadge({ format: 'MP3', bitDepth: null, sampleRate: null, bitrate: 320 }),
    { primary: 'MP3', specText: '320kbps', isHiRes: false, isLossless: false },
  );

  assert.ok(compareSemver('0.3.0', '0.2.4') > 0);
  assert.ok(compareSemver('v0.2.4', '0.3.0') < 0);
  assert.equal(compareSemver('v0.3.0', '0.3.0'), 0);
});
