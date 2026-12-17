export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

interface PhotoResult {
  id: string;
  url: string;
  thumbnail: string;
  title: string;
  photographer: string;
}

async function searchUnsplash(q: string, accessKey: string): Promise<PhotoResult[]> {
  const query = encodeURIComponent(`${q} ice cream dessert`);
  const upstream = await fetch(
    `https://api.unsplash.com/search/photos?query=${query}&per_page=12&orientation=landscape&content_filter=high`,
    {
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        Accept: 'application/json',
      },
    }
  );
  if (!upstream.ok) {
    throw new Error(`Unsplash HTTP ${upstream.status}`);
  }
  const data = (await upstream.json()) as {
    results?: Array<{
      id: string;
      alt_description?: string | null;
      description?: string | null;
      user?: { name?: string };
      urls?: { small?: string; regular?: string };
    }>;
  };
  return (data.results || [])
    .filter((p) => p.urls?.regular || p.urls?.small)
    .map((p) => ({
      id: `unsplash-${p.id}`,
      url: p.urls?.regular || p.urls?.small || '',
      thumbnail: p.urls?.small || p.urls?.regular || '',
      title: p.alt_description || p.description || q,
      photographer: p.user?.name ? `${p.user.name} · Unsplash` : 'Unsplash',
    }));
}

async function searchPixabay(q: string, apiKey: string): Promise<PhotoResult[]> {
  const query = encodeURIComponent(`${q} ice cream`);
  const upstream = await fetch(
    `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=${query}&image_type=photo&orientation=horizontal&category=food&per_page=12&safesearch=true`
  );
  if (!upstream.ok) {
    throw new Error(`Pixabay HTTP ${upstream.status}`);
  }
  const data = (await upstream.json()) as {
    hits?: Array<{
      id: number;
      tags?: string;
      user?: string;
      webformatURL?: string;
      largeImageURL?: string;
    }>;
  };
  return (data.hits || [])
    .filter((p) => p.webformatURL || p.largeImageURL)
    .map((p) => ({
      id: `pixabay-${p.id}`,
      url: p.largeImageURL || p.webformatURL || '',
      thumbnail: p.webformatURL || p.largeImageURL || '',
      title: p.tags || q,
      photographer: p.user ? `${p.user} · Pixabay` : 'Pixabay',
    }));
}

async function searchPexels(q: string, pexelsKey: string): Promise<PhotoResult[]> {
  const query = encodeURIComponent(`${q} ice cream dessert`);
  const upstream = await fetch(
    `https://api.pexels.com/v1/search?query=${query}&per_page=12&orientation=landscape`,
    {
      headers: {
        Authorization: pexelsKey,
        Accept: 'application/json',
      },
    }
  );
  if (!upstream.ok) {
    throw new Error(`Pexels HTTP ${upstream.status}`);
  }
  const data = (await upstream.json()) as {
    photos?: Array<{
      id: number;
      alt?: string;
      photographer?: string;
      src?: { medium?: string; large?: string };
    }>;
  };
  return (data.photos || [])
    .filter((p) => p.src?.medium || p.src?.large)
    .map((p) => ({
      id: `pexels-${p.id}`,
      url: p.src?.large || p.src?.medium || '',
      thumbnail: p.src?.medium || p.src?.large || '',
      title: p.alt || q,
      photographer: p.photographer ? `${p.photographer} · Pexels` : 'Pexels',
    }));
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const unsplashKey = process.env.UNSPLASH_ACCESS_KEY?.trim();
  const pixabayKey = process.env.PIXABAY_API_KEY?.trim();
  const pexelsKey = process.env.PEXELS_API_KEY?.trim();
  const configured = Boolean(unsplashKey || pixabayKey || pexelsKey);

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();

  if (!q) {
    return new Response(
      JSON.stringify({ configured, photos: [] }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (!configured) {
    return new Response(
      JSON.stringify({
        configured: false,
        photos: [],
        error:
          'Agrega UNSPLASH_ACCESS_KEY (gratis en unsplash.com/developers) en las variables de entorno de Vercel.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  try {
    let photos: PhotoResult[] = [];
    if (unsplashKey) {
      photos = await searchUnsplash(q, unsplashKey);
    } else if (pixabayKey) {
      photos = await searchPixabay(q, pixabayKey);
    } else if (pexelsKey) {
      photos = await searchPexels(q, pexelsKey);
    }

    return new Response(
      JSON.stringify({ configured: true, photos }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        configured: true,
        photos: [],
        error: err instanceof Error ? err.message : 'Error al buscar fotografías',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
