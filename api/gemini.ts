export const config = {
  maxDuration: 60,
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function invokeGeminiModel(
  model: string,
  apiKey: string,
  systemInstruction: string,
  userPrompt: string,
  useMinimalThinking: boolean,
  temperature: number
): Promise<Response> {
  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens: 1400,
    responseMimeType: 'application/json',
  };
  if (useMinimalThinking) {
    generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  }

  const timeoutMs = model.includes('lite') ? 12000 : 18000;

  return fetchWithTimeout(
    `${GEMINI_BASE}/${model}:generateContent`,
    {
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
    },
    timeoutMs
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (req.method === 'GET') {
    res.status(200).json({ configured: Boolean(apiKey) });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!apiKey) {
    res.status(500).json({ error: 'GEMINI_API_KEY no está configurada en Vercel.' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const systemInstruction = String(body.systemInstruction || '');
    const userPrompt = String(body.userPrompt || '');
    const rawModel = String(body.model || '').trim();
    const rawTemp = Number(body.temperature);
    const temperature = Number.isFinite(rawTemp) ? Math.min(1.3, Math.max(0.1, rawTemp)) : 0.7;

    // Auto-upgrade retired or slow models so even older APKs get fast responses immediately
    const slowOrRetired = new Set([
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-1.5-flash',
      'gemini-3.8-flash',
    ]);
    const primary = !rawModel || slowOrRetired.has(rawModel) ? 'gemini-3.5-flash-lite' : rawModel;

    // Fast, reliable fallback chain with per-attempt timeout
    const modelsToTry = Array.from(
      new Set([primary, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'])
    );

    let lastError = 'El servidor de IA tardó demasiado en responder. Intenta de nuevo.';
    let lastStatus = 504;

    for (const currentModel of modelsToTry) {
      try {
        let upstream = await invokeGeminiModel(
          currentModel,
          apiKey,
          systemInstruction,
          userPrompt,
          true,
          temperature
        );

        if (upstream.status === 400) {
          upstream = await invokeGeminiModel(
            currentModel,
            apiKey,
            systemInstruction,
            userPrompt,
            false,
            temperature
          );
        }

        if (!upstream.ok) {
          const errBody = (await upstream.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          lastError = errBody?.error?.message || `HTTP ${upstream.status}`;
          lastStatus = upstream.status;
          continue;
        }

        const data = (await upstream.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!text) {
          lastError = 'Gemini devolvió una respuesta vacía.';
          lastStatus = 502;
          continue;
        }

        res.status(200).json({ text, model: currentModel });
        return;
      } catch (attemptErr) {
        if (attemptErr instanceof Error && attemptErr.name === 'AbortError') {
          lastError = `Tiempo agotado en ${currentModel}, cambiando de modelo...`;
          lastStatus = 504;
        } else {
          lastError = attemptErr instanceof Error ? attemptErr.message : 'Error de red con Gemini';
          lastStatus = 502;
        }
      }
    }

    res.status(lastStatus).json({ error: lastError });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error interno en /api/gemini',
    });
  }
}
