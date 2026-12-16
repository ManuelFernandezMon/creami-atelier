import type { DeluxeProgram } from '../types/recipe';

export interface StockPhotoResult {
  id: string;
  url: string;
  thumbnail: string;
  title: string;
  license: string;
  creator?: string;
  source: 'Openverse' | 'Wikimedia';
}

/**
 * Builds a 100% free AI food photography URL via Pollinations.ai (no API key required).
 * Note: Pollinations enforces a ~45s cooldown between unauthenticated generations.
 */
export function buildAIImageUrl(
  titleOrPrompt: string,
  program?: DeluxeProgram,
  seed?: number
): string {
  const clean = titleOrPrompt.trim();
  const isAlreadyDetailed = clean.length > 55 && /photography|bowl|scoop|lighting/i.test(clean);
  const programHint =
    program === 'Creamiccino' || program === 'Slushi' || program === 'Frozen Drink' || program === 'Milkshake'
      ? 'in a clear ribbed glass'
      : 'scoops in a matte artisan ceramic bowl';

  const fullPrompt = isAlreadyDetailed
    ? clean
    : `Editorial overhead-angled food photography of ${clean} ${programHint}, warm sunlit kitchen table, soft natural daylight, shallow depth of field, appetizing creamy texture, Kinfolk culinary magazine style, no text, no watermark`;

  const finalSeed = seed ?? Math.floor(Math.random() * 999999);
  const encoded = encodeURIComponent(fullPrompt);
  return `https://image.pollinations.ai/prompt/${encoded}?width=768&height=576&nologo=true&seed=${finalSeed}`;
}

/**
 * Searches 100% free Creative Commons / Public Domain photos via Openverse
 * with automatic fallback to Wikimedia Commons (instant, no API key, no 45s limit).
 */
export async function searchRoyaltyFreePhotos(query: string): Promise<StockPhotoResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const queriesToTry = [
    `${cleanQuery} ice cream`,
    cleanQuery,
  ];

  // 1. Try Openverse (CC0 / CC-BY / Public Domain photos)
  for (const rawQ of queriesToTry) {
    try {
      const q = encodeURIComponent(rawQ);
      const res = await fetch(
        `https://api.openverse.org/v1/images/?q=${q}&page_size=9&license_type=commercial,modification&mature=false`,
        { headers: { Accept: 'application/json' } }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{
            id?: string;
            url?: string;
            thumbnail?: string;
            title?: string;
            license?: string;
            creator?: string;
          }>;
        };
        const mapped: StockPhotoResult[] = (data.results || [])
          .filter((item) => item.url && !item.url.toLowerCase().endsWith('.svg'))
          .map((item, idx) => ({
            id: item.id || `ov-${idx}`,
            url: item.url!,
            thumbnail: item.thumbnail || item.url!,
            title: item.title || cleanQuery,
            license: (item.license || 'CC').toUpperCase(),
            creator: item.creator || undefined,
            source: 'Openverse' as const,
          }));
        if (mapped.length > 0) return mapped;
      }
    } catch {
      // fall through
    }
  }

  // 2. Fallback: Wikimedia Commons (Public Domain / CC)
  try {
    const q = encodeURIComponent(`${cleanQuery} ice cream filetype:bitmap`);
    const res = await fetch(
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${q}&gsrlimit=9&prop=imageinfo&iiprop=url&iiurlwidth=640&format=json&origin=*`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              pageid?: number;
              title?: string;
              imageinfo?: Array<{ thumburl?: string; url?: string }>;
            }
          >;
        };
      };
      const pages = Object.values(data.query?.pages || {});
      return pages
        .filter((p) => p.imageinfo?.[0]?.thumburl || p.imageinfo?.[0]?.url)
        .map((p, idx) => {
          const info = p.imageinfo![0];
          const url = info.thumburl || info.url!;
          return {
            id: String(p.pageid || `wm-${idx}`),
            url,
            thumbnail: url,
            title: (p.title || cleanQuery).replace(/^File:/i, ''),
            license: 'CC / Wikimedia',
            source: 'Wikimedia' as const,
          };
        });
    }
  } catch {
    // ignore
  }

  return [];
}

/**
 * Fetches a single best-match royalty-free photo instantly (<1s, no rate limit).
 */
export async function findBestRoyaltyFreePhoto(
  query: string,
  fallbackUrl = '/images/pistachio-gelato.jpg'
): Promise<string> {
  try {
    const results = await searchRoyaltyFreePhotos(query);
    if (results.length > 0) {
      return results[0].thumbnail || results[0].url;
    }
  } catch {
    // ignore
  }
  return fallbackUrl;
}
