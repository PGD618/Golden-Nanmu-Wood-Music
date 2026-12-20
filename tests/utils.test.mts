import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, findActiveLyricIndex } from '../src/utils/lrc.ts';
import { keyboardEventToShortcut, normalizeLegacyShortcut } from '../src/utils/shortcuts.ts';
import {
  buildSanitizedNowPlayingPayload,
  createMyWebSyncClient,
  isValidSyncEndpoint,
  postNowPlayingPayload,
} from '../src/services/myWebSync.ts';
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

test('myWebSync strictly strips local paths, cover paths, and media tokens from payload', () => {
  const secretToken = 'deadbeef0123456789abcdef0123456789abcdef0123456789abcdef01234567';
  const track = {
    id: 'track-secret-id',
    name: '金丝流光 · 听雨轩',
    path: `/home/orion/PrivateMusic/secret-folder/金丝流光.flac`,
    artist: '林间雅乐',
    album: '金丝楠集',
    duration: 245.6,
    coverPath: `http://127.0.0.1:43210/media?token=${secretToken}&path=%2Fcache%2Fcover.jpg`,
    hasLyrics: true,
    format: 'FLAC',
    sampleRate: 96000,
    bitDepth: 24,
    bitrate: 2840,
    channels: 2,
    fileSize: 48_000_000,
    previewAudioUrl: 'blob:http://localhost:1420/secret-blob',
    previewLyrics: '[00:00.00]Private lyrics',
  };

  const payload = buildSanitizedNowPlayingPayload(track, true, new Date('2026-01-01T00:00:00.000Z'));
  const serialized = JSON.stringify(payload);

  assert.equal(payload.isPlaying, true);
  assert.equal(payload.updatedAt, '2026-01-01T00:00:00.000Z');
  assert.deepEqual(payload.track, {
    title: '金丝流光 · 听雨轩',
    artist: '林间雅乐',
    album: '金丝楠集',
    format: 'FLAC',
    audioBadge: 'Hi-Res',
    specText: '24bit/96kHz',
    isHiRes: true,
    isLossless: true,
    duration: 246,
  });

  // Strict privacy checks: NO local path, coverPath, token, fileSize, or preview URLs
  assert.ok(!serialized.includes('PrivateMusic'));
  assert.ok(!serialized.includes(secretToken));
  assert.ok(!serialized.includes('coverPath'));
  assert.ok(!serialized.includes('fileSize'));
  assert.ok(!serialized.includes('previewAudioUrl'));
  assert.ok(!serialized.includes('previewLyrics'));
  assert.ok(!serialized.includes('track-secret-id'));

  const idlePayload = buildSanitizedNowPlayingPayload(null, true, new Date('2026-01-01T00:00:00.000Z'));
  assert.equal(idlePayload.isPlaying, false);
  assert.equal(idlePayload.track, null);
});

test('myWebSync validates endpoints and respects disabled-by-default and throttling', async () => {
  assert.equal(isValidSyncEndpoint('https://my-web.example.com/api/now-playing'), true);
  assert.equal(isValidSyncEndpoint('http://127.0.0.1:3000/api/now-playing'), true);
  assert.equal(isValidSyncEndpoint('http://localhost:8787/now-playing'), true);
  assert.equal(isValidSyncEndpoint('http://insecure.example.com/api'), false);
  assert.equal(isValidSyncEndpoint('file:///etc/passwd'), false);
  assert.equal(isValidSyncEndpoint('javascript:alert(1)'), false);
  assert.equal(isValidSyncEndpoint(''), false);

  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  const sampleTrack = {
    id: 't1',
    name: '沉香夜泊',
    path: '/home/orion/Music/沉香夜泊.wav',
    artist: '云水禅音',
    album: '夜泊集',
    duration: 180,
    coverPath: '/home/orion/.cache/covers/abc.jpg',
    hasLyrics: false,
    format: 'WAV',
    sampleRate: 48000,
    bitDepth: 24,
  };

  // Disabled config sends nothing
  const disabledResult = await postNowPlayingPayload(
    { enabled: false, endpoint: 'https://my-web.example.com/api/now-playing', token: 'tok' },
    buildSanitizedNowPlayingPayload(sampleTrack, true),
    mockFetch,
  );
  assert.equal(disabledResult, false);
  assert.equal(calls.length, 0);

  // Throttled client sends once and deduplicates identical state
  const client = createMyWebSyncClient(2000, mockFetch);
  const enabledCfg = {
    enabled: true,
    endpoint: 'https://my-web.example.com/api/now-playing',
    token: 'my-sync-bearer',
  };
  client.push(enabledCfg, sampleTrack, true);
  client.push(enabledCfg, sampleTrack, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://my-web.example.com/api/now-playing');
  const sentHeaders = calls[0].init?.headers as Record<string, string>;
  assert.equal(sentHeaders.Authorization, 'Bearer my-sync-bearer');
  const sentBody = String(calls[0].init?.body ?? '');
  assert.ok(!sentBody.includes('/home/orion/'));
  assert.ok(sentBody.includes('沉香夜泊'));
  client.dispose();
});

test('parseLyrics handles empty, plain text, negative offset clamping, and translation-first enhanced lines', () => {
  const empty = parseLyrics('   \n  ');
  assert.deepEqual(empty, {
    synced: false,
    hasEnhancedWords: false,
    hasTranslations: false,
    lines: [],
  });

  const plain = parseLyrics('第一行\n第二行');
  assert.equal(plain.synced, false);
  assert.equal(plain.lines.length, 2);
  assert.equal(plain.lines[0].text, '第一行');

  // Positive offset larger than line timestamp clamps cleanly to 0
  const clamped = parseLyrics('[offset:5000]\n[00:01.00]Early line');
  assert.equal(clamped.lines[0].time, 0);

  // Translation listed before enhanced line promotes enhanced line to primary
  const reversedBilingual = parseLyrics(
    `[00:05.00]翻译在前\n[00:05.00]<00:05.00>Main <00:05.50>vocal<00:06.20>`,
  );
  assert.equal(reversedBilingual.lines.length, 1);
  assert.equal(reversedBilingual.lines[0].text, 'Main vocal');
  assert.equal(reversedBilingual.lines[0].translation, '翻译在前');
  assert.equal(reversedBilingual.lines[0].words?.length, 2);
});
