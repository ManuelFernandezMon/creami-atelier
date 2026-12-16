export const config = {
  runtime: 'edge',
};

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pexelsKey = process.env.PEXELS_API_KEY?.trim();
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();

  if (!q) {
    return new Response(
      JSON.stringify({ configured: Boolean(pexelsKey), photos: [] }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  if (!pexelsKey) {
    return new Response(
      JSON.stringify({
        configured: false,
        photos: [],
        error: 'Agrega PEXELS_API_KEY (gratis en pexels.com/api) en las variables de entorno de Vercel.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  try {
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
      return new Response(
        JSON.stringify({
          configured: true,
          photos: [],
          error: `Pexels HTTP ${upstream.status}`,
        }),
        { status: upstream.status, headers: CORS_HEADERS }
      );
    }

    const data = (await upstream.json()) as {
      photos?: Array<{
        id: number;
        alt?: string;
        photographer?: string;
        src?: { medium?: string; large?: string };
      }>;
    };

    const photos = (data.photos || [])
      .filter((p) => p.src?.medium || p.src?.large)
      .map((p) => ({
        id: `pexels-${p.id}`,
        url: p.src?.large || p.src?.medium || '',
        thumbnail: p.src?.medium || p.src?.large || '',
        title: p.alt || q,
        photographer: p.photographer || 'Pexels',
      }));

    return new Response(
      JSON.stringify({ configured: true, photos }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        configured: true,
        photos: [],
        error: err instanceof Error ? err.message : 'Error al consultar Pexels',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
