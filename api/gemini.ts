export const config = {
  maxDuration: 60,
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

const OPENROUTER_FREE_MODELS = [
  'openrouter/free',
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-lightning:free',
];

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

function extractValidJSONText(rawText: string): string | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

  try {
    JSON.parse(cleaned);
    return cleaned;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const slice = cleaned.slice(start, end + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function tryOpenRouter(
  openRouterKey: string,
  systemInstruction: string,
  userPrompt: string,
  temperature: number
): Promise<{ text: string; model: string } | { error: string; status: number }> {
  const customModel = process.env.OPENROUTER_MODEL?.trim();
  const modelsToTry = Array.from(
    new Set(customModel ? [customModel, ...OPENROUTER_FREE_MODELS] : OPENROUTER_FREE_MODELS)
  );

  let lastError = 'OpenRouter no pudo responder.';
  let lastStatus = 502;

  for (const model of modelsToTry) {
    const send = (withJsonFormat: boolean) => {
      const payload: Record<string, unknown> = {
        model,
        temperature,
        max_tokens: 1400,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      };
      if (withJsonFormat) {
        payload.response_format = { type: 'json_object' };
      }
      return fetchWithTimeout(
        OPENROUTER_URL,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://creami-atelier.vercel.app',
            'X-Title': 'Creami Atelier',
          },
          body: JSON.stringify(payload),
        },
        12000
      );
    };

    try {
      let upstream = await send(true);
      if (upstream.status === 400) {
        upstream = await send(false);
      }

      if (!upstream.ok) {
        const errBody = (await upstream.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        lastError = errBody?.error?.message || `OpenRouter HTTP ${upstream.status}`;
        lastStatus = upstream.status;
        continue;
      }

      const data = (await upstream.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = data?.choices?.[0]?.message?.content;
      if (!rawText) {
        lastError = 'OpenRouter devolvió una respuesta vacía.';
        lastStatus = 502;
        continue;
      }

      const validJson = extractValidJSONText(rawText);
      if (!validJson) {
        lastError = 'OpenRouter devolvió un formato no válido, probando otro modelo...';
        lastStatus = 502;
        continue;
      }

      return { text: validJson, model: data.model || model };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = `Tiempo agotado en ${model}`;
        lastStatus = 504;
      } else {
        lastError = err instanceof Error ? err.message : 'Error de red en OpenRouter';
        lastStatus = 502;
      }
    }
  }

  return { error: lastError, status: lastStatus };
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

  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (req.method === 'GET') {
    res.status(200).json({
      configured: Boolean(openRouterKey || geminiKey),
      provider: openRouterKey ? 'openrouter' : geminiKey ? 'gemini' : 'none',
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!openRouterKey && !geminiKey) {
    res.status(500).json({
      error: 'Configura OPENROUTER_API_KEY o GEMINI_API_KEY en las variables de entorno de Vercel.',
    });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const systemInstruction = String(body.systemInstruction || '');
    const userPrompt = String(body.userPrompt || '');
    const rawModel = String(body.model || '').trim();
    const rawTemp = Number(body.temperature);
    const temperature = Number.isFinite(rawTemp) ? Math.min(1.3, Math.max(0.1, rawTemp)) : 0.7;

    let lastError = 'El servidor de IA tardó demasiado en responder. Intenta de nuevo.';
    let lastStatus = 504;

    // 1. Primary provider: OpenRouter (free auto-router + Gemma 4 / Nemotron free models)
    if (openRouterKey) {
      const orResult = await tryOpenRouter(
        openRouterKey,
        systemInstruction,
        userPrompt,
        temperature
      );
      if ('text' in orResult) {
        res.status(200).json({ text: orResult.text, model: orResult.model, provider: 'openrouter' });
        return;
      }
      lastError = orResult.error;
      lastStatus = orResult.status;
    }

    // 2. Automatic fallback: Google Gemini direct API
    if (geminiKey) {
      const slowOrRetired = new Set([
        'gemini-2.5-flash',
        'gemini-2.0-flash',
        'gemini-1.5-flash',
        'gemini-3.8-flash',
      ]);
      const primary = !rawModel || slowOrRetired.has(rawModel) ? 'gemini-3.5-flash-lite' : rawModel;
      const modelsToTry = Array.from(
        new Set([primary, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'])
      );

      for (const currentModel of modelsToTry) {
        try {
          let upstream = await invokeGeminiModel(
            currentModel,
            geminiKey,
            systemInstruction,
            userPrompt,
            true,
            temperature
          );

          if (upstream.status === 400) {
            upstream = await invokeGeminiModel(
              currentModel,
              geminiKey,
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
          const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          const validJson = rawText ? extractValidJSONText(rawText) : null;
          if (!validJson) {
            lastError = 'Gemini devolvió una respuesta vacía o incompleta.';
            lastStatus = 502;
            continue;
          }

          res.status(200).json({ text: validJson, model: currentModel, provider: 'gemini' });
          return;
        } catch (attemptErr) {
          if (attemptErr instanceof Error && attemptErr.name === 'AbortError') {
            lastError = `Tiempo agotado en ${currentModel}`;
            lastStatus = 504;
          } else {
            lastError = attemptErr instanceof Error ? attemptErr.message : 'Error de red con Gemini';
            lastStatus = 502;
          }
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
