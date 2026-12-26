import { guard } from './_guard.js';

export const config = {
  maxDuration: 60,
};

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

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
] as const;

type DeluxeProgram = (typeof DELUXE_PROGRAMS)[number];

interface WebSnippet {
  title: string;
  link: string;
  snippet: string;
  source: string;
}

const DAILY_THEMES = [
  {
    name: 'Virales de TikTok & Postres Clásicos',
    searchFocus: 'viral tiktok ninja creami deluxe recipes cheesecake cookies tiramisu key lime pie',
    promptFocus: 'Recetas virales de TikTok e Instagram inspiradas en postres famosos, galletas y helados cremosos de tendencia.',
  },
  {
    name: 'Frutales, Sorbetes & Refrescantes',
    searchFocus: 'ninja creami deluxe fruit sorbet mango strawberry pineapple dole whip slushi recipe',
    promptFocus: 'Sorbetes frutales, sabores tropicales, frutos rojos, Dole Whip y bebidas heladas refrescantes tipo Slushi o Italian Ice.',
  },
  {
    name: 'Gelatos Artesanales & Sabores de Cafetería',
    searchFocus: 'ninja creami deluxe gelato pistachio matcha espresso creamiccino affogato recipe',
    promptFocus: 'Gelatos italianos sedosos, sabores de cafetería (espresso, matcha, chai, caramel macchiato) y Creamiccinos.',
  },
  {
    name: 'Saludables, Proteicos & Sin Azúcar',
    searchFocus: 'ninja creami deluxe high protein low calorie healthy ice cream recipe reddit tiktok',
    promptFocus: 'Recetas populares altas en proteína, bajas en calorías o sin azúcar añadida que quedan ultra cremosas.',
  },
  {
    name: 'Chocolate, Caramelo & Mix-Ins Irresistibles',
    searchFocus: 'ninja creami deluxe chocolate brownie peanut butter caramel oreo snickers recipe',
    promptFocus: 'Recetas indulgentes de chocolate, caramelo, mantequilla de maní, galletas y combinaciones con mix-ins crujientes.',
  },
  {
    name: 'Frozen Yogurt, Batidos & Favoritos de la Comunidad',
    searchFocus: 'ninja creami deluxe frozen yogurt milkshake strawberry cheesecake vanilla bean recipe',
    promptFocus: 'Frozen yogurts cremosos, milkshakes espesos y recetas mejor valoradas por la comunidad de Ninja Creami.',
  },
];

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const body = await res.arrayBuffer();
    return new Response(body, { status: res.status, headers: res.headers });
  } finally {
    clearTimeout(timer);
  }
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssItems(xml: string, fallbackSource: string): WebSnippet[] {
  const items: WebSnippet[] = [];
  const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const itemXml of itemMatches.slice(0, 12)) {
    const title = decodeXmlEntities(itemXml.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link = decodeXmlEntities(itemXml.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '');
    const desc = decodeXmlEntities(
      itemXml.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || ''
    );
    const src = decodeXmlEntities(itemXml.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '');
    if (title && link && /^https?:\/\//i.test(link)) {
      items.push({
        title,
        link,
        snippet: desc.slice(0, 220),
        source: src || fallbackSource,
      });
    }
  }
  return items;
}

async function fetchLiveWebSnippets(searchFocus: string): Promise<WebSnippet[]> {
  const urls = [
    {
      url: `https://news.google.com/rss/search?q=${encodeURIComponent('"ninja creami" recipe')}&hl=en-US&gl=US&ceid=US:en`,
      source: 'Google News',
    },
    {
      url: `https://www.bing.com/search?q=${encodeURIComponent(`"ninja creami" recipe ${searchFocus.split(' ').slice(0, 4).join(' ')}`)}&format=rss`,
      source: 'Web',
    },
  ];

  const settled = await Promise.allSettled(
    urls.map(async ({ url, source }) => {
      const res = await fetchWithTimeout(
        url,
        { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CreamiAtelier/1.0)' } },
        6000
      );
      if (!res.ok) return [];
      const xml = await res.text();
      return parseRssItems(xml, source);
    })
  );

  const combined: WebSnippet[] = [];
  const seen = new Set<string>();
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const key = item.title.toLowerCase().slice(0, 45);
      if (seen.has(key)) continue;
      // Skip generic SharkNinja store pages
      if (/sharkninja\.com\/?$|walmart\.com|amazon\.com|wikipedia\.org/i.test(item.link)) continue;
      seen.add(key);
      combined.push(item);
    }
  }
  return combined.slice(0, 12);
}

function extractValidJSON(rawText: string): unknown | null {
  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function detectPlatform(url?: string, hint?: string): 'TikTok' | 'Instagram' | 'Reddit' | 'YouTube' | 'Web' {
  const combined = `${url || ''} ${hint || ''}`.toLowerCase();
  if (combined.includes('tiktok')) return 'TikTok';
  if (combined.includes('instagram')) return 'Instagram';
  if (combined.includes('reddit')) return 'Reddit';
  if (combined.includes('youtube') || combined.includes('youtu.be')) return 'YouTube';
  return 'Web';
}

function pickFallbackImage(text: string, program: string): string {
  const q = text.toLowerCase();
  if (q.includes('pistach')) return '/images/pistachio-gelato.jpg';
  if (q.includes('mango') || q.includes('maracuy') || q.includes('tropical')) return '/images/mango-sorbet.jpg';
  if (q.includes('piña') || q.includes('pina') || q.includes('limón') || q.includes('limon') || q.includes('lime') || q.includes('dole')) return '/images/lemon-pineapple-sorbet.jpg';
  if (q.includes('fresa') || q.includes('cheesecake') || q.includes('strawberry')) return '/images/strawberry-cheesecake.jpg';
  if (q.includes('mora') || q.includes('frambuesa') || q.includes('arándano') || q.includes('berry') || q.includes('berries') || q.includes('frutos rojos')) return '/images/berries-sorbet.jpg';
  if (q.includes('matcha') || q.includes('té verde')) return '/images/matcha-gelato.jpg';
  if (q.includes('tiramis')) return '/images/tiramisu-gelato.jpg';
  if (q.includes('café') || q.includes('cafe') || q.includes('espresso') || q.includes('latte') || q.includes('creamiccino')) return '/images/creamiccino-coffee.jpg';
  if (q.includes('oreo') || q.includes('cookie') || q.includes('galleta')) return '/images/cookies-cream.jpg';
  if (q.includes('menta') || q.includes('mint')) return '/images/mint-choc-chip.jpg';
  if (q.includes('maní') || q.includes('mani') || q.includes('peanut') || q.includes('caramel') || q.includes('dulce de leche') || q.includes('snickers') || q.includes('biscoff')) return '/images/peanut-butter-caramel.jpg';
  if (q.includes('vainilla') || q.includes('vanilla') || q.includes('horchata') || q.includes('tres leches') || q.includes('rompope')) return '/images/vanilla-bean.jpg';
  if (q.includes('chocolat') || q.includes('cacao') || q.includes('brownie') || q.includes('smores') || q.includes("s'mores") || q.includes('nutella')) return '/images/chocolate-protein.jpg';
  if (program === 'Sorbet' || program === 'Italian Ice' || program === 'Slushi') return '/images/mango-sorbet.jpg';
  if (program === 'Gelato') return '/images/pistachio-gelato.jpg';
  if (program === 'Creamiccino') return '/images/creamiccino-coffee.jpg';
  return '/images/vanilla-bean.jpg';
}

async function fetchUnsplashThumb(query: string, accessKey: string): Promise<string | null> {
  try {
    const clean = `${query.trim()} ice cream dessert`.slice(0, 80);
    const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(clean)}&per_page=1&orientation=landscape&content_filter=high`;
    const res = await fetchWithTimeout(
      url,
      { headers: { Authorization: `Client-ID ${accessKey}`, 'Accept-Version': 'v1' } },
      3500
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{ urls?: { regular?: string; small?: string } }>;
    };
    return data.results?.[0]?.urls?.small || data.results?.[0]?.urls?.regular || null;
  } catch {
    return null;
  }
}

function buildPrompts(dateStr: string, theme: (typeof DAILY_THEMES)[number], snippets: WebSnippet[], variationSeed: string) {
  const snippetBlock =
    snippets.length > 0
      ? `Resultados reales encontrados hoy en internet sobre Ninja Creami:\n${snippets
          .map((s, i) => `${i + 1}. "${s.title}" (${s.source}) — ${s.snippet} [URL: ${s.link}]`)
          .join('\n')}`
      : '';

  const systemInstruction = `Eres el curador diario de "Creami Atelier" (app especializada en la Ninja Creami Deluxe de 24 oz / 710 ml).
Tu trabajo es seleccionar y adaptar 6 RECETAS REALES Y POPULARES de Ninja Creami encontradas online (TikTok, Instagram, Reddit r/ninjacreami, YouTube y blogs de cocina) para el feed diario "Explorar" de hoy (${dateStr}).

REGLAS CRÍTICAS:
1. Devuelve EXACTAMENTE 6 recetas variadas en sabor y programa Deluxe (mezcla al menos 4 programas distintos de: ${DELUXE_PROGRAMS.join(', ')}).
2. Todas las recetas deben estar en ESPAÑOL 100% NATURAL (títulos, ingredientes, unidades ml/g/cdas/cdta y pasos) y escaladas para el vaso Ninja Creami Deluxe de 24 oz (550–660 ml de base líquida).
3. Ingredientes reales y accesibles de supermercado. Incluye siempre los mix-ins emblemáticos de cada postre (ej. galletas Graham en Key Lime Pie, Oreo en Cookies & Cream) con "group": "mix-in".
4. Solo incluye proteína en polvo en las recetas que realmente sean estilo proteico (máximo 1 o 2 de las 6, salvo que el tema del día sea Saludable/Proteico). Las demás deben ser helados/sorbetes/gelatos normales deliciosos.
5. Si tienes acceso a búsqueda web o a resultados reales proporcionados, basa las recetas en tendencias y publicaciones reales de internet e indica en "sourcePlatform" ("TikTok" | "Instagram" | "Reddit" | "YouTube" | "Web") y "sourceName" de dónde viene la inspiración. Solo pon una "sourceUrl" si es una URL real verificada de búsqueda/resultados (si no tienes URL exacta, déjala como "").
6. Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "recipes": [
    {
      "title": "Nombre atractivo en español",
      "subtitle": "Descripción tentadora de 1 línea",
      "program": "Uno de: ${DELUXE_PROGRAMS.join(', ')}",
      "badge": "Etiqueta corta de 2-3 palabras (ej. Viral TikTok, Tendencia Web, Alto en Proteína, Frutal, Artesanal)",
      "sourcePlatform": "TikTok | Instagram | Reddit | YouTube | Web",
      "sourceName": "Nombre corto de la fuente (ej. TikTok · #ninjacreami, Reddit r/ninjacreami, Blog de cocina)",
      "sourceUrl": "https://... o cadena vacía",
      "spinMode": "Full",
      "freezeHours": 24,
      "respinCount": 1,
      "respinLiquid": "Opcional, ej. 2 cdas de leche fría",
      "servings": 2,
      "ingredients": [
        { "amount": "450", "unit": "ml", "item": "Ingrediente en español", "group": "base | mix-in | respin" }
      ],
      "steps": ["Paso 1 claro...", "Paso 2...", "Paso 3..."],
      "macros": { "calories": 420, "protein": 10, "carbs": 48, "fat": 18, "sugar": 28 },
      "tags": ["Clásico"],
      "notes": "Consejo práctico de textura para Ninja Creami Deluxe 24 oz",
      "imageQuery": "2-3 word English query for photo search (e.g. key lime pie ice cream)",
      "prompt": "Prompt corto en español para que el usuario pueda personalizar esta receta en Chef IA"
    }
  ]
}`;

  const userPrompt = [
    `Fecha de hoy: ${dateStr} (variación: ${variationSeed})`,
    `Tema destacado de hoy: ${theme.name}`,
    `Enfoque de búsqueda: ${theme.promptFocus}`,
    `Busca recetas reales y populares de Ninja Creami en TikTok, Instagram, Reddit r/ninjacreami y blogs de cocina relacionados con "${theme.searchFocus}".`,
    snippetBlock,
    'Genera ahora las 6 recetas completas del día en JSON válido.',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemInstruction, userPrompt };
}

async function generateWithGeminiSearch(
  geminiKey: string,
  systemInstruction: string,
  userPrompt: string
): Promise<{ parsed: unknown; groundingUrls: Array<{ url: string; title: string }>; model: string } | null> {
  const models = ['gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  for (const model of models) {
    try {
      const res = await fetchWithTimeout(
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
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 4500,
            },
          }),
        },
        22000
      );

      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          groundingMetadata?: {
            groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          };
        }>;
      };
      const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      const parsed = extractValidJSON(text);
      if (!parsed) continue;

      const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const groundingUrls = chunks
        .map((c) => ({
          url: String(c.web?.uri || '').trim(),
          title: String(c.web?.title || '').trim(),
        }))
        .filter((u) => /^https?:\/\//i.test(u.url));

      return { parsed, groundingUrls, model };
    } catch {
      continue;
    }
  }
  return null;
}

async function generateWithGroq(
  groqKey: string,
  systemInstruction: string,
  userPrompt: string
): Promise<{ parsed: unknown; model: string } | null> {
  try {
    const model = 'openai/gpt-oss-120b';
    const res = await fetchWithTimeout(
      GROQ_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.75,
          reasoning_effort: 'low',
          include_reasoning: false,
          max_completion_tokens: 4500,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
        }),
      },
      20000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data?.choices?.[0]?.message?.content || '';
    const parsed = extractValidJSON(text);
    if (!parsed) return null;
    return { parsed, model };
  } catch {
    return null;
  }
}

async function generateWithOpenRouter(
  openRouterKey: string,
  systemInstruction: string,
  userPrompt: string
): Promise<{ parsed: unknown; model: string } | null> {
  try {
    const model = 'openrouter/free';
    const res = await fetchWithTimeout(
      OPENROUTER_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://creami-atelier.vercel.app',
          'X-Title': 'Creami Atelier',
        },
        body: JSON.stringify({
          model,
          temperature: 0.75,
          max_tokens: 4500,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
        }),
      },
      22000
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data?.choices?.[0]?.message?.content || '';
    const parsed = extractValidJSON(text);
    if (!parsed) return null;
    return { parsed, model: data.model || model };
  } catch {
    return null;
  }
}

function getPanamaDateString(): string {
  // America/Panama is UTC-5 year-round
  const now = new Date(Date.now() - 5 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function getDayIndex(dateStr: string): number {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const utc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.floor(utc / 86_400_000);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default async function handler(req: any, res: any) {
  if (!guard(req, res)) return;
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  const rawDate = typeof req.query?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : getPanamaDateString();
  const isRefresh = req.query?.refresh === '1';

  const dayIndex = getDayIndex(rawDate);
  const themeIndex = isRefresh
    ? (dayIndex + Math.floor(Math.random() * DAILY_THEMES.length)) % DAILY_THEMES.length
    : Math.abs(dayIndex) % DAILY_THEMES.length;
  const theme = DAILY_THEMES[themeIndex];
  const variationSeed = isRefresh ? `refresh-${Date.now() % 100000}` : rawDate;

  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const openRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const unsplashKey = (process.env.UNSPLASH_ACCESS_KEY || '').trim();

  if (!geminiKey && !groqKey && !openRouterKey) {
    return res.status(503).json({ error: 'No hay proveedores de IA configurados en el servidor.' });
  }

  // Always fetch live RSS web results in parallel (fast & free)
  const webSnippets = await fetchLiveWebSnippets(theme.searchFocus);
  const { systemInstruction, userPrompt } = buildPrompts(rawDate, theme, webSnippets, variationSeed);

  let rawRecipes: Record<string, unknown>[] = [];
  let groundingUrls: Array<{ url: string; title: string }> = [];
  let provider = 'groq-web';
  let groundedWithWeb = webSnippets.length > 0;

  // 1. Try Gemini with Live Google Search Grounding first (searches TikTok, Reddit, Instagram, Blogs live!)
  if (geminiKey) {
    const geminiRes = await generateWithGeminiSearch(geminiKey, systemInstruction, userPrompt);
    const list = (geminiRes?.parsed as { recipes?: unknown[] } | null)?.recipes;
    if (Array.isArray(list) && list.length > 0) {
      rawRecipes = list.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'));
      groundingUrls = geminiRes?.groundingUrls || [];
      provider = 'gemini-search';
      groundedWithWeb = groundedWithWeb || groundingUrls.length > 0;
    }
  }

  // 2. Fallback to Groq with live RSS web snippets
  if (rawRecipes.length === 0 && groqKey) {
    const groqRes = await generateWithGroq(groqKey, systemInstruction, userPrompt);
    const list = (groqRes?.parsed as { recipes?: unknown[] } | null)?.recipes;
    if (Array.isArray(list) && list.length > 0) {
      rawRecipes = list.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'));
      provider = 'groq-web';
    }
  }

  // 3. Fallback to OpenRouter
  if (rawRecipes.length === 0 && openRouterKey) {
    const orRes = await generateWithOpenRouter(openRouterKey, systemInstruction, userPrompt);
    const list = (orRes?.parsed as { recipes?: unknown[] } | null)?.recipes;
    if (Array.isArray(list) && list.length > 0) {
      rawRecipes = list.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'));
      provider = 'openrouter-web';
    }
  }

  if (rawRecipes.length === 0) {
    return res.status(503).json({
      error: 'No se pudieron obtener las recetas diarias en este momento. Intenta de nuevo en unos segundos.',
    });
  }

  const nowIso = new Date().toISOString();
  const normalized = await Promise.all(
    rawRecipes.slice(0, 6).map(async (raw, idx) => {
      const program: DeluxeProgram = DELUXE_PROGRAMS.includes(raw.program as DeluxeProgram)
        ? (raw.program as DeluxeProgram)
        : 'Ice Cream';
      const title = String(raw.title || `Receta Ninja Creami #${idx + 1}`).trim();
      const imageQuery = String(raw.imageQuery || title).trim();
      const rawUrl = typeof raw.sourceUrl === 'string' && /^https?:\/\//i.test(raw.sourceUrl.trim())
        ? raw.sourceUrl.trim()
        : '';
      // Prefer verified grounding URL or RSS snippet URL over invented links
      const fallbackUrl = groundingUrls[idx]?.url || webSnippets[idx]?.link || '';
      const sourceUrl = rawUrl || fallbackUrl;
      const sourcePlatform = detectPlatform(sourceUrl, String(raw.sourcePlatform || raw.sourceName || ''));
      const sourceName =
        String(raw.sourceName || '').trim() ||
        (sourcePlatform === 'TikTok'
          ? 'TikTok · #ninjacreami'
          : sourcePlatform === 'Reddit'
          ? 'Reddit · r/ninjacreami'
          : sourcePlatform === 'Instagram'
          ? 'Instagram · Reels'
          : sourcePlatform === 'YouTube'
          ? 'YouTube · Recetas'
          : groundingUrls[idx]?.title || webSnippets[idx]?.source || 'Tendencia Web');

      const unsplashUrl = unsplashKey ? await fetchUnsplashThumb(imageQuery, unsplashKey) : null;
      const imageUrl = unsplashUrl || pickFallbackImage(`${title} ${imageQuery}`, program);

      const rawIngredients = Array.isArray(raw.ingredients)
        ? raw.ingredients.filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
        : [];

      const rawMacros = (raw.macros && typeof raw.macros === 'object' ? raw.macros : {}) as Record<string, unknown>;

      return {
        id: `discover-${rawDate}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        subtitle: String(raw.subtitle || 'Receta tendencia adaptada a Ninja Creami Deluxe 24 oz').trim(),
        program,
        badge: String(raw.badge || (sourcePlatform === 'TikTok' ? 'Viral TikTok' : 'Tendencia Hoy')).trim(),
        sourcePlatform,
        sourceName,
        sourceUrl: sourceUrl || undefined,
        spinMode: raw.spinMode === 'Top' || raw.spinMode === 'Bottom' ? raw.spinMode : 'Full',
        freezeHours: Number(raw.freezeHours) || 24,
        respinCount: Number(raw.respinCount) >= 0 ? Number(raw.respinCount) : 1,
        respinLiquid: raw.respinLiquid ? String(raw.respinLiquid) : undefined,
        servings: Math.max(1, Number(raw.servings) || 2),
        ingredients: rawIngredients.map((ing, iIdx) => ({
          id: `disc-ing-${idx}-${iIdx}`,
          amount: String(ing.amount ?? ''),
          unit: String(ing.unit ?? ''),
          item: String(ing.item ?? ''),
          group: ing.group === 'mix-in' || ing.group === 'respin' ? ing.group : 'base',
        })),
        steps: Array.isArray(raw.steps) ? raw.steps.map(String) : [],
        macros: {
          calories: Math.round(Number(rawMacros.calories) || 0),
          protein: Math.round(Number(rawMacros.protein) || 0),
          carbs: Math.round(Number(rawMacros.carbs) || 0),
          fat: Math.round(Number(rawMacros.fat) || 0),
          sugar: Math.round(Number(rawMacros.sugar) || 0),
        },
        tags: Array.isArray(raw.tags) ? raw.tags.map(String).slice(0, 4) : [],
        notes: String(raw.notes || '').trim(),
        imageUrl,
        prompt:
          String(raw.prompt || '').trim() ||
          `Crea una receta de ${title} para Ninja Creami Deluxe 24 oz en modo ${program}.`,
        discoveredAt: nowIso,
      };
    })
  );

  if (isRefresh) {
    res.setHeader('Cache-Control', 'no-store');
  } else {
    // Cache at Vercel CDN for 12 hours (stale-while-revalidate 24h) so daily feed loads instantly for everyone
    res.setHeader('Cache-Control', 'public, s-maxage=43200, stale-while-revalidate=86400');
  }

  return res.status(200).json({
    date: rawDate,
    theme: theme.name,
    updatedAt: nowIso,
    groundedWithWeb,
    provider,
    recipes: normalized,
  });
}
