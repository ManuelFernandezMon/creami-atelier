export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

interface WebImageResult {
  id: string;
  url: string;
  thumbnail: string;
  title: string;
  source: string;
}

async function searchSerperGoogleImages(q: string, apiKey: string): Promise<WebImageResult[]> {
  const upstream = await fetch('https://google.serper.dev/images', {
    method: 'POST',
    headers: {
      'X-API-KEY': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ q, num: 12 }),
  });

  if (!upstream.ok) {
    throw new Error(`Google Images (Serper) HTTP ${upstream.status}`);
  }

  const data = (await upstream.json()) as {
    images?: Array<{
      title?: string;
      imageUrl?: string;
      thumbnailUrl?: string;
      source?: string;
    }>;
  };

  return (data.images || [])
    .filter((img) => img.imageUrl || img.thumbnailUrl)
    .map((img, idx) => ({
      id: `serper-${idx}-${Date.now()}`,
      url: img.imageUrl || img.thumbnailUrl || '',
      thumbnail: img.thumbnailUrl || img.imageUrl || '',
      title: img.title || q,
      source: img.source || 'Google Imágenes',
    }));
}

async function searchGoogleCustomSearch(
  q: string,
  apiKey: string,
  cx: string
): Promise<WebImageResult[]> {
  const url = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(
    apiKey
  )}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(
    q
  )}&searchType=image&num=10&safe=active`;

  const upstream = await fetch(url);
  if (!upstream.ok) {
    throw new Error(`Google Search HTTP ${upstream.status}`);
  }

  const data = (await upstream.json()) as {
    items?: Array<{
      title?: string;
      link?: string;
      displayLink?: string;
      image?: { thumbnailLink?: string };
    }>;
  };

  return (data.items || [])
    .filter((item) => item.link)
    .map((item, idx) => ({
      id: `google-${idx}-${Date.now()}`,
      url: item.link || '',
      thumbnail: item.image?.thumbnailLink || item.link || '',
      title: item.title || q,
      source: item.displayLink || 'Google Imágenes',
    }));
}

async function searchWikimediaCommons(q: string): Promise<WebImageResult[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    q
  )}&gsrlimit=18&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=640&format=json&origin=*`;

  const upstream = await fetch(url, {
    headers: {
      'User-Agent': 'CreamiAtelier/1.10 (https://creami-atelier.vercel.app)',
      Accept: 'application/json',
    },
  });

  if (!upstream.ok) {
    throw new Error(`Web Search HTTP ${upstream.status}`);
  }

  const data = (await upstream.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          pageid: number;
          title?: string;
          index?: number;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            mime?: string;
          }>;
        }
      >;
    };
  };

  const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const pages = Object.values(data.query?.pages || {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999)
  );

  return pages
    .filter((p) => {
      const info = p.imageinfo?.[0];
      return Boolean(info && allowedMime.has(info.mime || '') && (info.thumburl || info.url));
    })
    .slice(0, 12)
    .map((p) => {
      const info = p.imageinfo![0];
      const cleanTitle = (p.title || q)
        .replace(/^File:/i, '')
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/_/g, ' ');
      return {
        id: `wiki-${p.pageid}`,
        url: info.thumburl || info.url || '',
        thumbnail: info.thumburl || info.url || '',
        title: cleanTitle,
        source: 'Web · Wikimedia',
      };
    });
}

async function searchOpenverse(q: string): Promise<WebImageResult[]> {
  const upstream = await fetch(
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=12`,
    { headers: { Accept: 'application/json', 'User-Agent': 'CreamiAtelier/1.18' } }
  );
  if (!upstream.ok) return [];
  const data = (await upstream.json()) as {
    results?: Array<{ id: string; title?: string; thumbnail?: string; url?: string; source?: string }>;
  };
  return (data.results || [])
    .filter((r) => r.thumbnail || r.url)
    .map((r) => ({
      id: `ov-${r.id}`,
      url: r.url || r.thumbnail || '',
      thumbnail: r.thumbnail || r.url || '',
      title: r.title || q,
      source: r.source ? `Web · ${r.source}` : 'Web',
    }));
}

async function searchUnsplashExact(q: string, accessKey: string): Promise<WebImageResult[]> {
  const upstream = await fetch(
    `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=12&orientation=landscape`,
    { headers: { Authorization: `Client-ID ${accessKey}`, Accept: 'application/json' } }
  );
  if (!upstream.ok) return [];
  const data = (await upstream.json()) as {
    results?: Array<{
      id: string;
      alt_description?: string | null;
      user?: { name?: string };
      urls?: { small?: string; regular?: string };
    }>;
  };
  return (data.results || [])
    .filter((p) => p.urls?.regular || p.urls?.small)
    .map((p) => ({
      id: `us-${p.id}`,
      url: p.urls?.regular || p.urls?.small || '',
      thumbnail: p.urls?.small || p.urls?.regular || '',
      title: p.alt_description || q,
      source: p.user?.name ? `${p.user.name} · Unsplash` : 'Unsplash',
    }));
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const mode = (url.searchParams.get('mode') || 'exact').trim();

  const serperKey = process.env.SERPER_API_KEY?.trim();
  const googleKey = process.env.GOOGLE_SEARCH_API_KEY?.trim();
  const googleCx = process.env.GOOGLE_SEARCH_CX?.trim();
  const unsplashKey = process.env.UNSPLASH_ACCESS_KEY?.trim();
  const hasGoogleEngine = Boolean(serperKey || (googleKey && googleCx));

  if (!q) {
    return new Response(
      JSON.stringify({
        engine: hasGoogleEngine ? 'google' : 'web',
        hasGoogleEngine,
        photos: [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  const effectiveQuery = mode === 'icecream' ? `${q} ice cream` : q;

  try {
    let photos: WebImageResult[] = [];
    let engine: 'google' | 'web' = 'web';

    if (serperKey) {
      photos = await searchSerperGoogleImages(effectiveQuery, serperKey);
      engine = 'google';
    } else if (googleKey && googleCx) {
      photos = await searchGoogleCustomSearch(effectiveQuery, googleKey, googleCx);
      engine = 'google';
    } else {
      photos = await searchWikimediaCommons(effectiveQuery).catch(() => []);
      if (photos.length === 0) {
        photos = await searchOpenverse(effectiveQuery).catch(() => []);
      }
      if (photos.length === 0 && unsplashKey) {
        photos = await searchUnsplashExact(effectiveQuery, unsplashKey).catch(() => []);
      }
      engine = 'web';
    }

    return new Response(
      JSON.stringify({ engine, hasGoogleEngine, photos }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    const fallback =
      (await searchWikimediaCommons(effectiveQuery).catch(() => [])) ||
      [];
    if (fallback.length > 0) {
      return new Response(
        JSON.stringify({ engine: 'web', hasGoogleEngine, photos: fallback }),
        { status: 200, headers: CORS_HEADERS }
      );
    }
    const ovFallback = await searchOpenverse(effectiveQuery).catch(() => []);
    if (ovFallback.length > 0) {
      return new Response(
        JSON.stringify({ engine: 'web', hasGoogleEngine, photos: ovFallback }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        engine: hasGoogleEngine ? 'google' : 'web',
        hasGoogleEngine,
        photos: [],
        error: err instanceof Error ? err.message : 'Error al buscar imágenes en la web.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
