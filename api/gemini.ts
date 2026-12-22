export const config = {
  maxDuration: 60,
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

interface AIResult {
  text: string;
  model: string;
  provider: 'openrouter' | 'gemini';
}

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

async function callOpenRouterModel(
  model: string,
  openRouterKey: string,
  systemInstruction: string,
  userPrompt: string,
  temperature: number,
  timeoutMs: number
): Promise<AIResult> {
  const send = (withExtraParams: boolean) => {
    const payload: Record<string, unknown> = {
      model,
      temperature,
      max_tokens: 1400,
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
    };
    if (withExtraParams) {
      payload.response_format = { type: 'json_object' };
      payload.reasoning = { enabled: false };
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
      timeoutMs
    );
  };

  let upstream = await send(true);
  if (upstream.status === 400) {
    upstream = await send(false);
  }

  if (!upstream.ok) {
    const errBody = (await upstream.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(errBody?.error?.message || `OpenRouter ${model} HTTP ${upstream.status}`);
  }

  const data = (await upstream.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data?.choices?.[0]?.message?.content;
  const validJson = rawText ? extractValidJSONText(rawText) : null;
  if (!validJson) {
    throw new Error(`OpenRouter ${model} devolvió respuesta inválida.`);
  }

  return { text: validJson, model: data.model || model, provider: 'openrouter' };
}

async function callGeminiModel(
  model: string,
  geminiKey: string,
  systemInstruction: string,
  userPrompt: string,
  temperature: number,
  timeoutMs: number
): Promise<AIResult> {
  const send = (useMinimalThinking: boolean) => {
    const generationConfig: Record<string, unknown> = {
      temperature,
      maxOutputTokens: 1400,
      responseMimeType: 'application/json',
    };
    if (useMinimalThinking) {
      generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    }
    return fetchWithTimeout(
      `${GEMINI_BASE}/${model}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiKey,
        },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
      },
      timeoutMs
    );
  };

  let upstream = await send(true);
  if (upstream.status === 400) {
    upstream = await send(false);
  }

  if (!upstream.ok) {
    const errBody = (await upstream.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    throw new Error(errBody?.error?.message || `Gemini ${model} HTTP ${upstream.status}`);
  }

  const data = (await upstream.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const validJson = rawText ? extractValidJSONText(rawText) : null;
  if (!validJson) {
    throw new Error(`Gemini ${model} devolvió respuesta vacía o inválida.`);
  }

  return { text: validJson, model, provider: 'gemini' };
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
      provider: openRouterKey && geminiKey ? 'hybrid-race' : openRouterKey ? 'openrouter' : geminiKey ? 'gemini' : 'none',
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
    const rawModel = String(body.model || 'auto-race').trim();
    const rawTemp = Number(body.temperature);
    const temperature = Number.isFinite(rawTemp) ? Math.min(1.3, Math.max(0.1, rawTemp)) : 0.7;
    const customOrModel = process.env.OPENROUTER_MODEL?.trim();

    const isAutoRace =
      !rawModel ||
      rawModel === 'auto-race' ||
      rawModel === 'gemini-3.8-flash' ||
      rawModel === 'gemini-2.5-flash' ||
      rawModel === 'gemini-2.0-flash';

    // If the user explicitly selected a specific model in Settings, try it first (9s max)
    if (!isAutoRace) {
      const isOpenRouterModel = rawModel.includes('/');
      try {
        if (isOpenRouterModel && openRouterKey) {
          const picked = await callOpenRouterModel(
            rawModel,
            openRouterKey,
            systemInstruction,
            userPrompt,
            temperature,
            9000
          );
          res.status(200).json(picked);
          return;
        }
        if (!isOpenRouterModel && geminiKey) {
          const picked = await callGeminiModel(
            rawModel,
            geminiKey,
            systemInstruction,
            userPrompt,
            temperature,
            9000
          );
          res.status(200).json(picked);
          return;
        }
      } catch {
        // Selected model failed or timed out; fall through automatically to hybrid race
      }
    }

    // WAVE 1: Race the 3 fastest models across BOTH providers in parallel (7s max, first valid JSON wins!)
    const wave1: Promise<AIResult>[] = [];
    if (geminiKey) {
      wave1.push(
        callGeminiModel(
          'gemini-3.5-flash-lite',
          geminiKey,
          systemInstruction,
          userPrompt,
          temperature,
          7000
        )
      );
    }
    if (openRouterKey) {
      wave1.push(
        callOpenRouterModel(
          customOrModel || 'google/gemma-4-26b-a4b-it:free',
          openRouterKey,
          systemInstruction,
          userPrompt,
          temperature,
          7000
        )
      );
      wave1.push(
        callOpenRouterModel(
          'nvidia/nemotron-3.5-lightning:free',
          openRouterKey,
          systemInstruction,
          userPrompt,
          temperature,
          7000
        )
      );
    }

    try {
      const winner = await Promise.any(wave1);
      res.status(200).json(winner);
      return;
    } catch {
      // All Wave 1 lanes failed or timed out; proceed immediately to Wave 2
    }

    // WAVE 2: Race secondary backup models from BOTH providers in parallel (10s max)
    const wave2: Promise<AIResult>[] = [];
    if (geminiKey) {
      wave2.push(
        callGeminiModel(
          'gemini-4-hydrogen',
          geminiKey,
          systemInstruction,
          userPrompt,
          temperature,
          10000
        )
      );
    }
    if (openRouterKey) {
      wave2.push(
        callOpenRouterModel(
          'openrouter/free',
          openRouterKey,
          systemInstruction,
          userPrompt,
          temperature,
          10000
        )
      );
    }

    try {
      const winner = await Promise.any(wave2);
      res.status(200).json(winner);
      return;
    } catch (aggErr) {
      const msg =
        aggErr instanceof AggregateError && aggErr.errors?.length
          ? aggErr.errors.map((e: unknown) => (e instanceof Error ? e.message : String(e))).join(' | ')
          : 'Los servidores de IA están saturados temporalmente. Intenta de nuevo en unos segundos.';
      res.status(503).json({ error: msg });
    }
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error interno en /api/gemini',
    });
  }
}
