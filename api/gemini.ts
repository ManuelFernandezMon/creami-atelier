export const config = {
  runtime: 'edge',
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export default async function handler(request: Request): Promise<Response> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  // Lightweight status check so the frontend knows if server-side Gemini is configured
  if (request.method === 'GET') {
    return new Response(JSON.stringify({ configured: Boolean(apiKey) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'GEMINI_API_KEY no está configurada en las variables de entorno de Vercel.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = (await request.json()) as {
      model?: string;
      systemInstruction?: string;
      userPrompt?: string;
    };

    const safeModel =
      !body.model || body.model === 'gemini-2.5-flash' || body.model === 'gemini-2.0-flash'
        ? 'gemini-3.8-flash'
        : body.model;
    const modelsToTry = Array.from(
      new Set([safeModel, 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'])
    );
    let lastError = 'Error al conectar con Google Gemini.';
    let lastStatus = 502;

    for (const currentModel of modelsToTry) {
      const endpoint = `${GEMINI_BASE}/${currentModel}:generateContent`;
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: body.systemInstruction || '' }] },
          contents: [{ role: 'user', parts: [{ text: body.userPrompt || '' }] }],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!upstream.ok) {
        const errBody = await upstream.json().catch(() => ({}));
        lastError = errBody?.error?.message || `HTTP ${upstream.status}`;
        lastStatus = upstream.status;
        if (upstream.status === 404 || upstream.status === 503) {
          continue;
        }
        return new Response(JSON.stringify({ error: lastError }), {
          status: upstream.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const data = await upstream.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        return new Response(JSON.stringify({ error: 'Gemini devolvió una respuesta vacía.' }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ text, model: currentModel }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: lastError }), {
      status: lastStatus,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Error interno en /api/gemini' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
