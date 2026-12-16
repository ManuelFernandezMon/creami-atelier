export const config = {
  runtime: 'edge',
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function invokeGeminiModel(
  model: string,
  apiKey: string,
  systemInstruction: string,
  userPrompt: string,
  disableThinking: boolean
): Promise<Response> {
  const generationConfig: Record<string, unknown> = {
    temperature: 0.7,
    responseMimeType: 'application/json',
  };
  if (disableThinking) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  return fetch(`${GEMINI_BASE}/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    }),
  });
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (request.method === 'GET') {
    return new Response(JSON.stringify({ configured: Boolean(apiKey) }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: CORS_HEADERS,
    });
  }

  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'GEMINI_API_KEY no está configurada en Vercel.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  try {
    const body = (await request.json()) as {
      model?: string;
      systemInstruction?: string;
      userPrompt?: string;
    };

    const retired = new Set(['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash']);
    const requested = !body.model || retired.has(body.model) ? 'gemini-3.5-flash-lite' : body.model;
    const modelsToTry = Array.from(
      new Set([requested, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'])
    );

    let lastError = 'Error al conectar con Google Gemini.';
    let lastStatus = 502;

    for (const currentModel of modelsToTry) {
      // Disable thinking budget first for ultra-fast ~1-2s responses
      let upstream = await invokeGeminiModel(
        currentModel,
        apiKey,
        body.systemInstruction || '',
        body.userPrompt || '',
        true
      );

      // If a model rejects thinkingConfig with 400, retry without it
      if (upstream.status === 400) {
        const errCheck = await upstream.clone().text();
        if (/thinking/i.test(errCheck)) {
          upstream = await invokeGeminiModel(
            currentModel,
            apiKey,
            body.systemInstruction || '',
            body.userPrompt || '',
            false
          );
        }
      }

      if (!upstream.ok) {
        const errBody = await upstream.json().catch(() => ({}));
        lastError = errBody?.error?.message || `HTTP ${upstream.status}`;
        lastStatus = upstream.status;
        if (upstream.status === 404 || upstream.status === 503 || upstream.status === 429) {
          continue;
        }
        return new Response(JSON.stringify({ error: lastError }), {
          status: upstream.status,
          headers: CORS_HEADERS,
        });
      }

      const data = await upstream.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        return new Response(JSON.stringify({ error: 'Gemini devolvió una respuesta vacía.' }), {
          status: 502,
          headers: CORS_HEADERS,
        });
      }

      return new Response(JSON.stringify({ text, model: currentModel }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    return new Response(JSON.stringify({ error: lastError }), {
      status: lastStatus,
      headers: CORS_HEADERS,
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Error interno en /api/gemini' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
