import { guard } from './_guard.js';

export const config = {
  maxDuration: 60,
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_VIDEO_BYTES = 14 * 1024 * 1024; // 14 MB safe inlineData limit
const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // 8 MB fallback audio limit

const DELUXE_PROGRAMS = [
  'Lite Ice Cream',
  'Ice Cream',
  'Gelato',
  'Sorbet',
  'Frozen Yogurt',
  'Creamiccino',
  'Slushi',
  'Italian Ice',
  'Frozen Drink',
  'Milkshake',
];

interface TikTokMetadata {
  originalUrl: string;
  caption: string;
  author: string;
  coverUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  duration?: number;
}

function extractTikTokUrl(rawInput: string): string | null {
  const match = rawInput.match(/https?:\/\/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/[^\s"'<>]+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?]+$/, '');
}

async function fetchTikTokMetadata(tiktokUrl: string): Promise<TikTokMetadata> {
  // Primary: TikWM public API (resolves vm/vt short links, returns caption + no-watermark MP4 + audio)
  try {
    const tikwmRes = await fetch(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(tiktokUrl)}`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; CreamiAtelier/1.11)',
        },
        signal: AbortSignal.timeout(7000),
      }
    );
    if (tikwmRes.ok) {
      const json = (await tikwmRes.json()) as {
        code?: number;
        data?: {
          title?: string;
          play?: string;
          music?: string;
          cover?: string;
          duration?: number;
          author?: { unique_id?: string; nickname?: string };
        };
      };
      if (json.code === 0 && json.data) {
        return {
          originalUrl: tiktokUrl,
          caption: (json.data.title || '').trim(),
          author: json.data.author?.unique_id || json.data.author?.nickname || 'TikTok',
          coverUrl: json.data.cover,
          videoUrl: json.data.play,
          audioUrl: json.data.music,
          duration: json.data.duration,
        };
      }
    }
  } catch {
    // Fall through to official oEmbed
  }

  // Fallback: Official TikTok oEmbed (caption + author + thumbnail)
  const oembedRes = await fetch(
    `https://www.tiktok.com/oembed?url=${encodeURIComponent(tiktokUrl)}`,
    { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) }
  );
  if (oembedRes.ok) {
    const data = (await oembedRes.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    if (data.title || data.author_name) {
      return {
        originalUrl: tiktokUrl,
        caption: (data.title || '').trim(),
        author: data.author_name || 'TikTok',
        coverUrl: data.thumbnail_url,
      };
    }
  }

  throw new Error(
    'No pudimos acceder a ese TikTok. Verifica que el video sea público y que el enlace esté completo.'
  );
}

async function downloadMediaAsBase64(
  url: string,
  maxBytes: number,
  fallbackMime: string
): Promise<{ data: string; mimeType: string } | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      signal: AbortSignal.timeout(10000), // also covers downloading the body
    });
    if (!res.ok) return null;

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (contentLength > maxBytes) return null;

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > maxBytes) return null;

    const mimeType = (res.headers.get('content-type') || fallbackMime).split(';')[0].trim();
    return {
      data: Buffer.from(arrayBuf).toString('base64'),
      mimeType: mimeType || fallbackMime,
    };
  } catch {
    return null;
  }
}

async function callGeminiMultimodal(
  apiKey: string,
  requestedModel: string,
  systemInstruction: string,
  parts: Array<Record<string, unknown>>,
  deadline: number
): Promise<{ text: string; model: string }> {
  const modelsToTry = Array.from(
    new Set([
      requestedModel === 'auto-race' || requestedModel.includes('/') ? 'gemini-3.5-flash-lite' : requestedModel,
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
    ])
  );

  let lastError = 'No se pudo analizar el video con Google Gemini.';

  for (const model of modelsToTry) {
    if (deadline - Date.now() < 3000) break;
    const send = async (withThinking: boolean) => {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.25,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
      };
      if (withThinking) {
        generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
      }

      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.max(1, Math.min(16000, deadline - Date.now()))
      );
      try {
        const reply = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts }],
            generationConfig,
          }),
          signal: controller.signal,
        });
        // Read the body before clearing the timer, so a stalled reply is aborted too.
        const replyBody = await reply.arrayBuffer();
        return new Response(replyBody, { status: reply.status, headers: reply.headers });
      } finally {
        clearTimeout(timer);
      }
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
        lastError = errBody?.error?.message || `HTTP ${upstream.status}`;
        continue;
      }

      const data = (await upstream.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) {
        return { text, model };
      }
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? `Tiempo agotado analizando video en ${model}`
          : err instanceof Error
          ? err.message
          : lastError;
    }
  }

  throw new Error(lastError);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (!guard(req, res)) return;

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(500).json({ error: 'GEMINI_API_KEY no está configurada en Vercel.' });
    return;
  }

  // Leave a margin before Vercel's 60s limit so the app always gets an answer.
  const deadline = Date.now() + 52_000;

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawUrl = String(body.url || '').trim();
    const scaleToDeluxe = body.scaleToDeluxe !== false;
    const requestedModel = String(body.model || 'gemini-3.5-flash-lite');

    const tiktokUrl = extractTikTokUrl(rawUrl);
    if (!tiktokUrl) {
      res.status(400).json({
        error: 'Pega un enlace válido de TikTok (ej. https://vm.tiktok.com/... o https://www.tiktok.com/@usuario/video/...).',
      });
      return;
    }

    const meta = await fetchTikTokMetadata(tiktokUrl);

    // Download video (preferred so Gemini sees on-screen text + hears voice) or fallback to audio
    let mediaPart: Record<string, unknown> | null = null;
    let analysisMode: 'video' | 'audio' | 'caption' = 'caption';

    if (meta.videoUrl) {
      const video = await downloadMediaAsBase64(meta.videoUrl, MAX_VIDEO_BYTES, 'video/mp4');
      if (video) {
        mediaPart = { inline_data: { mime_type: 'video/mp4', data: video.data } };
        analysisMode = 'video';
      }
    }

    if (!mediaPart && meta.audioUrl) {
      const audio = await downloadMediaAsBase64(meta.audioUrl, MAX_AUDIO_BYTES, 'audio/mpeg');
      if (audio) {
        mediaPart = { inline_data: { mime_type: audio.mimeType, data: audio.data } };
        analysisMode = 'audio';
      }
    }

    if (!mediaPart && !meta.caption) {
      res.status(422).json({
        error: 'No pudimos leer ni el video ni la descripción de este TikTok. Intenta con otro video público o pega los ingredientes en "Adaptar a 24 oz".',
      });
      return;
    }

    const scalingInstruction = scaleToDeluxe
      ? 'ESCALADO A NINJA CREAMI DELUXE (24 oz / 710 ml): Si la receta del video está pensada para el vaso estándar de 16 oz (473 ml), escala proporcionalmente las cantidades (~1.5x) para llenar correctamente un vaso Deluxe de 24 oz y explica el ajuste en "notes". Si el video YA es para Deluxe 24 oz, conserva las cantidades exactas.'
      : 'CANTIDADES EXACTAS DEL VIDEO: Mantén las cantidades literales tal cual aparecen o se mencionan en el TikTok, sin escalarlas.';

    const systemInstruction = `Eres un transcriptor y maestro heladero experto en Ninja Creami Deluxe (NC501).
Tu tarea es IMITAR CON MÁXIMA FIDELIDAD la receta de un video de TikTok.
Analiza cuidadosamente TODO: lo que dice el creador en el audio, los textos que aparecen en pantalla, los ingredientes/marcas visibles (ej. Snickers, Fairlife, pudín Jell-O, Oreo, etc.), el programa que presiona en la máquina, si hace re-spin y qué mix-ins agrega.
NO inventes ingredientes extra que no aparezcan en el video. Si alguna cantidad no se especifica con número exacto, estima la medida realista que se ve en el video y acláralo brevemente en "notes".
${scalingInstruction}

Responde ÚNICAMENTE con un objeto JSON válido en español (sin markdown extra) con exactamente esta estructura:
{
  "title": "Nombre atractivo en español reflejando fielmente la receta del TikTok",
  "subtitle": "Descripción breve de 1 línea (menciona que es receta de TikTok @${meta.author})",
  "program": "Uno de: ${DELUXE_PROGRAMS.join(', ')}",
  "spinMode": "Full | Top | Bottom",
  "freezeHours": 24,
  "respinCount": 1,
  "respinLiquid": "Opcional, ej: 2 cdas de leche fría",
  "servings": 2,
  "ingredients": [
    { "amount": "450", "unit": "ml", "item": "Ingrediente exacto del video", "group": "base | mix-in | respin" }
  ],
  "steps": ["Paso 1...", "Paso 2..."],
  "macros": { "calories": 380, "protein": 35, "carbs": 30, "fat": 9, "sugar": 12 },
  "tags": ["TikTok", "Alto en Proteína"],
  "notes": "Resumen fiel de detalles del video (autor @${meta.author}, si se escaló de 16 oz a 24 oz y cualquier truco que mencionó el creador)",
  "imageQuery": "2-3 word English search query for this exact flavor (e.g. snickers ice cream, oreo gelato)"
}`;

    const textPrompt = [
      `Extrae e imita exactamente la receta de este TikTok de @${meta.author}.`,
      meta.caption ? `Descripción / caption del TikTok:\n"""\n${meta.caption}\n"""` : 'El TikTok no tiene descripción escrita; extrae toda la receta del video/audio.',
      'Devuelve el JSON completo en español con los ingredientes, cantidades, pasos, programa Ninja Creami y macros estimados.',
    ].join('\n\n');

    const parts: Array<Record<string, unknown>> = [];
    if (mediaPart) parts.push(mediaPart);
    parts.push({ text: textPrompt });

    const { text, model } = await callGeminiMultimodal(
      apiKey,
      requestedModel,
      systemInstruction,
      parts,
      deadline
    );

    const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    const parsed = JSON.parse(cleaned);

    res.status(200).json({
      recipe: parsed,
      model,
      tiktokMeta: {
        author: meta.author,
        originalUrl: meta.originalUrl,
        caption: meta.caption,
        analysisMode,
      },
    });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : 'No se pudo importar la receta desde TikTok. Intenta de nuevo.',
    });
  }
}
