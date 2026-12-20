import type { Track } from '../types/music';

function makeArtSvg(bg1: string, bg2: string, accent: string, title: string, seal: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
    <defs>
      <radialGradient id="g" cx="35%" cy="28%" r="75%">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="65%" stop-color="${bg2}"/>
        <stop offset="100%" stop-color="#0b0806"/>
      </radialGradient>
      <linearGradient id="silk" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.55"/>
        <stop offset="50%" stop-color="#f6d88b" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0.05"/>
      </linearGradient>
    </defs>
    <rect width="400" height="400" fill="url(#g)"/>
    <path d="M-20 280 Q110 210 210 250 T430 190" fill="none" stroke="url(#silk)" stroke-width="26"/>
    <path d="M-20 330 Q140 250 240 295 T430 245" fill="none" stroke="url(#silk)" stroke-width="14"/>
    <circle cx="290" cy="115" r="56" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
    <circle cx="290" cy="115" r="34" fill="${accent}" fill-opacity="0.12"/>
    <rect x="44" y="44" width="40" height="40" rx="6" fill="none" stroke="${accent}" stroke-opacity="0.6" stroke-width="1.5"/>
    <text x="64" y="71" text-anchor="middle" fill="${accent}" font-size="20" font-family="serif">${seal}</text>
    <text x="44" y="346" fill="#f5efe6" fill-opacity="0.9" font-size="26" font-family="serif" letter-spacing="4">${title}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const activeDemoBlobUrls: string[] = [];

export function revokeDemoTrackUrls(): void {
  while (activeDemoBlobUrls.length > 0) {
    const url = activeDemoBlobUrls.pop();
    if (url) {
      URL.revokeObjectURL(url);
    }
  }
}

/** Generate a tiny warm pentatonic WAV chime Blob URL so browser preview plays real audio without sync base64 overhead */
function createPentatonicWav(notesHz: number[], totalSeconds = 12): string {
  const sampleRate = 11025;
  const numSamples = sampleRate * totalSeconds;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const noteLen = totalSeconds / notesHz.length;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const idx = Math.min(notesHz.length - 1, Math.floor(t / noteLen));
    const localT = t - idx * noteLen;
    const freq = notesHz[idx];
    const env = Math.min(1, localT / 0.04) * Math.exp(-localT * 1.45);
    const wave =
      Math.sin(2 * Math.PI * freq * t) * 0.65 +
      Math.sin(2 * Math.PI * freq * 2 * t) * 0.2 +
      Math.sin(2 * Math.PI * freq * 3 * t) * 0.08;
    const sample = Math.max(-1, Math.min(1, wave * env * 0.35));
    view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const blobUrl = URL.createObjectURL(blob);
  activeDemoBlobUrls.push(blobUrl);
  return blobUrl;
}

export function createDemoTracks(): Track[] {
  revokeDemoTrackUrls();
  return [
    {
      id: 'demo-nanmu-1',
      name: '金丝流光 · 听雨轩',
      path: '/demo/林间雅乐/金丝楠集/金丝流光.flac',
      artist: '林间雅乐',
      album: '金丝楠集',
      duration: 16,
      format: 'FLAC',
      sampleRate: 96000,
      bitDepth: 24,
      bitrate: 2840,
      channels: 2,
      fileSize: 46_200_000,
      hasLyrics: true,
      coverPath: makeArtSvg('#5a3915', '#1d130a', '#f0c464', '金丝流光', '楠'),
      previewAudioUrl: createPentatonicWav([261.63, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66], 16),
      previewLyrics: `[ti:金丝流光 · 听雨轩]
[ar:林间雅乐]
[00:00.00]<00:00.00>细<00:00.28>雨<00:00.56>叩<00:00.84>青<00:01.15>瓦<00:01.48>，<00:01.62>木<00:01.90>韵<00:02.18>自<00:02.48>生<00:02.78>香<00:03.10>
[00:00.00]Soft rain taps the dark tiles, warm nanmu fragrance rises
[00:03.20]<00:03.20>一<00:03.48>抹<00:03.76>金<00:04.06>丝<00:04.38>浮<00:04.70>光<00:05.05>，<00:05.22>落<00:05.50>入<00:05.78>弦<00:06.08>间<00:06.38>微<00:06.68>凉<00:06.95>
[00:03.20]A thread of golden silk glides across the cool strings
[00:07.00]<00:07.00>松<00:07.28>烟<00:07.56>散<00:07.84>去<00:08.15>山<00:08.45>色<00:08.78>远<00:09.12>，<00:09.30>心<00:09.58>随<00:09.86>古<00:10.16>调<00:10.46>悠<00:10.72>长<00:10.95>
[00:07.00]Pine mist clears over distant hills as the melody lingers
[00:11.00]<00:11.00>一<00:11.24>抹<00:11.48>金<00:11.74>丝<00:12.02>浮<00:12.30>光<00:12.56>，<00:12.70>落<00:12.92>入<00:13.14>弦<00:13.34>间<00:13.52>微<00:13.66>凉<00:13.78>
[00:11.00]A thread of golden silk glides across the cool strings
[00:13.80]<00:13.80>静<00:14.08>听<00:14.36>岁<00:14.66>月<00:14.96>无<00:15.24>声<00:15.52>流<00:15.76>淌<00:16.00>
[00:13.80]Listening quietly as time flows without a sound`,
    },
    {
      id: 'demo-nanmu-2',
      name: '青翠银杏 · 秋风辞',
      path: '/demo/林间雅乐/金丝楠集/青翠银杏.flac',
      artist: '林间雅乐',
      album: '金丝楠集',
      duration: 14,
      format: 'FLAC',
      sampleRate: 44100,
      bitDepth: 16,
      bitrate: 968,
      channels: 2,
      fileSize: 28_400_000,
      hasLyrics: true,
      coverPath: makeArtSvg('#1b4528', '#0d1e13', '#f2cf78', '青翠银杏', '杏'),
      previewAudioUrl: createPentatonicWav([329.63, 392.0, 440.0, 523.25, 440.0, 392.0, 329.63], 14),
      previewLyrics: `[00:00.00]银杏叶落满庭阶
[00:03.50]秋风拂过旧茶烟
[00:07.00]琥珀光影透窗棂
[00:10.50]独留余韵绕梁间`,
    },
    {
      id: 'demo-nanmu-3',
      name: '沉香夜泊',
      path: '/demo/云水禅音/夜泊集/沉香夜泊.wav',
      artist: '云水禅音',
      album: '夜泊集',
      duration: 14,
      format: 'WAV',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: 2304,
      channels: 2,
      fileSize: 52_100_000,
      hasLyrics: true,
      coverPath: makeArtSvg('#482914', '#160d08', '#d99a3a', '沉香夜泊', '夜'),
      previewAudioUrl: createPentatonicWav([220.0, 261.63, 329.63, 293.66, 261.63, 220.0, 196.0], 14),
      previewLyrics: `[00:00.00]江火渔灯微明，孤舟枕水而眠
[00:04.50]一缕沉香绕古琴，夜色渐入清欢
[00:09.00]星河低垂木兰桨，万籁俱寂听风还`,
    },
    {
      id: 'demo-nanmu-4',
      name: '竹影清泉',
      path: '/demo/云水禅音/山居清音/竹影清泉.flac',
      artist: '云水禅音',
      album: '山居清音',
      duration: 12,
      format: 'FLAC',
      sampleRate: 48000,
      bitDepth: 24,
      bitrate: 1620,
      channels: 2,
      fileSize: 34_800_000,
      hasLyrics: false,
      coverPath: makeArtSvg('#173b2c', '#0b1913', '#c8a355', '竹影清泉', '竹'),
      previewAudioUrl: createPentatonicWav([392.0, 440.0, 523.25, 587.33, 523.25, 440.0], 12),
    },
    {
      id: 'demo-nanmu-5',
      name: '墨韵江南 · 琵琶语',
      path: '/demo/素弦坊/江南四景/墨韵江南.mp3',
      artist: '素弦坊',
      album: '江南四景',
      duration: 14,
      format: 'MP3',
      sampleRate: 44100,
      bitrate: 320,
      channels: 2,
      fileSize: 9_800_000,
      hasLyrics: true,
      coverPath: makeArtSvg('#3d2c1b', '#140f0b', '#e5b960', '墨韵江南', '墨'),
      previewAudioUrl: createPentatonicWav([293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 261.63], 14),
      previewLyrics: `小桥烟雨画中行
白墙黛瓦映孤亭
一曲琵琶声声慢
半盏清茶慰平生`,
    },
    {
      id: 'demo-nanmu-6',
      name: '古道斜阳',
      path: '/demo/素弦坊/江南四景/古道斜阳.m4a',
      artist: '素弦坊',
      album: '江南四景',
      duration: 12,
      format: 'M4A',
      sampleRate: 48000,
      bitrate: 256,
      channels: 2,
      fileSize: 7_400_000,
      hasLyrics: true,
      coverPath: makeArtSvg('#683b18', '#1f1209', '#f5c768', '古道斜阳', '阳'),
      previewAudioUrl: createPentatonicWav([261.63, 329.63, 392.0, 440.0, 392.0, 261.63], 12),
      previewLyrics: `[00:00.00]长亭外，古道边，残阳如金染远山
[00:04.20]马蹄轻踏落叶碎，清风徐来笛声缓
[00:08.40]莫问前程何处去，一曲木音伴君安`,
    },
  ];
}
