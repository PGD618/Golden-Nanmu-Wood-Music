import { useEffect, useState } from 'react';

const ambientCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 40;

/**
 * Generate a tiny pre-blurred 48x48 ambient backdrop data URL once per cover image.
 * Visually indistinguishable from a 110px full-screen CSS Gaussian blur when scaled up,
 * but costs ~0.2ms ONCE per song instead of re-blurring 6M+ pixels on every resize/scroll frame.
 */
export function useAmbientCover(coverUrl?: string): string | null {
  const [ambientUrl, setAmbientUrl] = useState<string | null>(() =>
    coverUrl ? ambientCache.get(coverUrl) ?? null : null,
  );

  useEffect(() => {
    if (!coverUrl) {
      setAmbientUrl(null);
      return;
    }

    const cached = ambientCache.get(coverUrl);
    if (cached) {
      setAmbientUrl(cached);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#0b0806';
        ctx.fillRect(0, 0, size, size);
        ctx.filter = 'blur(6px) saturate(1.18) brightness(0.78)';
        // Overscan slightly to avoid dark blurred edges
        ctx.drawImage(img, -6, -6, size + 12, size + 12);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (ambientCache.size >= MAX_CACHE_ENTRIES) {
          const oldest = ambientCache.keys().next().value;
          if (oldest) ambientCache.delete(oldest);
        }
        ambientCache.set(coverUrl, dataUrl);
        setAmbientUrl(dataUrl);
      } catch {
        setAmbientUrl(null);
      }
    };
    img.onerror = () => {
      if (!cancelled) setAmbientUrl(null);
    };
    img.src = coverUrl;

    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  return ambientUrl;
}
