import { guard } from './_guard.js';

export const config = {
  maxDuration: 60,
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

interface AIResult {
  text: string;
  model: string;
  provider: 'openrouter' | 'gemini' | 'groq';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    // Read the body inside the timeout too: a provider can send headers and then stall.
    const body = await res.arrayBuffer();
    return new Response(body, { status: res.status, headers: res.headers });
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

async function callGroqModel(
  model: string,
  groqKey: string,
  systemInstruction: string,
  userPrompt: string,
  temperature: number,
  timeoutMs: number
): Promise<AIResult> {
  const upstream = await fetchWithTimeout(
    GROQ_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature,
        // gpt-oss is a reasoning model: medium effort improves recipe accuracy & proportions while staying fast.
        reasoning_effort: 'medium',
        include_reasoning: false,
        max_completion_tokens: 4000,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
    timeoutMs
  );

  if (!upstream.ok) {
    const errBody = (await upstream.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errBody?.error?.message || `Groq HTTP ${upstream.status}`);
  }

  const data = (await upstream.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data?.choices?.[0]?.message?.content;
  const validJson = rawText ? extractValidJSONText(rawText) : null;
  if (!validJson) throw new Error('Groq devolvió respuesta inválida.');
  return { text: validJson, model: data.model || model, provider: 'groq' };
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
  if (!guard(req, res)) return;

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (req.method === 'GET') {
    res.status(200).json({
      configured: Boolean(groqKey || openRouterKey || geminiKey),
      providers: [
        ...(groqKey ? ['groq'] : []),
        ...(geminiKey ? ['gemini'] : []),
        ...(openRouterKey ? ['openrouter'] : []),
      ],
    });
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!groqKey && !openRouterKey && !geminiKey) {
    res.status(500).json({
      error: 'Configura GEMINI_API_KEY, OPENROUTER_API_KEY o GROQ_API_KEY en Vercel.',
    });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const systemInstruction = String(body.systemInstruction || '');
    const userPrompt = String(body.userPrompt || '');
    if (systemInstruction.length + userPrompt.length > 20_000) {
      res.status(413).json({ error: 'El texto es demasiado largo. Acórtalo e intenta de nuevo.' });
      return;
    }
    const rawModel = String(body.model || 'auto-race').trim();
    const rawTemp = Number(body.temperature);
    const temperature = Number.isFinite(rawTemp) ? Math.min(1.3, Math.max(0.1, rawTemp)) : 0.7;

    const isAuto =
      !rawModel ||
      rawModel === 'auto-race' ||
      rawModel === 'gemini-3.8-flash' ||
      rawModel === 'gemini-2.5-flash' ||
      rawModel === 'gemini-2.0-flash';

    // Smart sequential failover: uses ONLY 1 provider per click when healthy so free daily quotas are NEVER wasted!
    type Step = { name: string; run: () => Promise<AIResult> };
    // The app gives up after 38s, so the whole failover chain must finish before that.
    const deadline = Date.now() + 34_000;
    const budget = (ms: number) => Math.max(1, Math.min(ms, deadline - Date.now()));
    const chain: Step[] = [];
    const seen = new Set<string>();
    const pushStep = (key: string, run: () => Promise<AIResult>) => {
      if (seen.has(key)) return;
      seen.add(key);
      chain.push({ name: key, run });
    };

    // 1. Honor explicit user selection first (if not auto)
    if (!isAuto) {
      if (rawModel.includes('/') && openRouterKey) {
        pushStep(`or:${rawModel}`, () =>
          callOpenRouterModel(rawModel, openRouterKey, systemInstruction, userPrompt, temperature, budget(9000))
        );
      } else if (!rawModel.includes('/') && geminiKey) {
        pushStep(`gem:${rawModel}`, () =>
          callGeminiModel(rawModel, geminiKey, systemInstruction, userPrompt, temperature, budget(9000))
        );
      }
    }

    // 2. Groq (optional, 14,400 req/day free, <1s latency)
    if (groqKey) {
      pushStep('groq:openai/gpt-oss-120b', () =>
        callGroqModel(
          'openai/gpt-oss-120b',
          groqKey,
          systemInstruction,
          userPrompt,
          temperature,
          budget(7000)
        )
      );
    }

    // 3. Gemini 3.5 Flash-Lite (fast ~2s, generous free daily quota)
    if (geminiKey) {
      pushStep('gem:gemini-3.5-flash-lite', () =>
        callGeminiModel(
          'gemini-3.5-flash-lite',
          geminiKey,
          systemInstruction,
          userPrompt,
          temperature,
          budget(8000)
        )
      );
    }

    // 4. OpenRouter fast free models (only touched if Gemini fails/is overloaded!)
    if (openRouterKey) {
      pushStep('or:nvidia/nemotron-3.5-lightning:free', () =>
        callOpenRouterModel(
          'nvidia/nemotron-3.5-lightning:free',
          openRouterKey,
          systemInstruction,
          userPrompt,
          temperature,
          budget(8000)
        )
      );
      pushStep('or:google/gemma-4-26b-a4b-it:free', () =>
        callOpenRouterModel(
          'google/gemma-4-26b-a4b-it:free',
          openRouterKey,
          systemInstruction,
          userPrompt,
          temperature,
          budget(8000)
        )
      );
    }

    // 5. Last-resort emergency backups
    if (geminiKey) {
      pushStep('gem:gemini-4-hydrogen', () =>
        callGeminiModel(
          'gemini-4-hydrogen',
          geminiKey,
          systemInstruction,
          userPrompt,
          temperature,
          budget(10000)
        )
      );
    }
    if (openRouterKey) {
      pushStep('or:openrouter/free', () =>
        callOpenRouterModel(
          'openrouter/free',
          openRouterKey,
          systemInstruction,
          userPrompt,
          temperature,
          budget(10000)
        )
      );
    }

    let lastError = 'Los servidores gratuitos de IA están ocupados temporalmente. Intenta de nuevo en unos segundos.';
    for (const step of chain) {
      if (Date.now() >= deadline) break;
      try {
        const result = await step.run();
        res.status(200).json(result);
        return;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    res.status(503).json({ error: lastError });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error interno en /api/gemini',
    });
  }
}
