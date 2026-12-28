import type {
  DeluxeProgram,
  MacroEstimateResult,
  Recipe,
  RecipeComplexity,
  TextureDiagnosis,
} from '../types/recipe';
import { DELUXE_PROGRAMS } from '../types/recipe';

import { isNativeAndroid } from './updateService';
import { pickBestCuratedPhoto } from './imageService';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const REMOTE_API_BASE =
  import.meta.env.VITE_API_BASE_URL || 'https://creami-atelier.vercel.app';

function getGeminiProxyUrl(): string {
  return isNativeAndroid() ? `${REMOTE_API_BASE}/api/gemini` : '/api/gemini';
}

function getTikTokRecipeProxyUrl(): string {
  return isNativeAndroid() ? `${REMOTE_API_BASE}/api/tiktok-recipe` : '/api/tiktok-recipe';
}

export async function checkServerGeminiAvailable(): Promise<boolean> {
  try {
    const res = await fetch(getGeminiProxyUrl(), { method: 'GET' });
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}

function parseGeminiJSON<T>(text: string): T {
  const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        // fall through
      }
    }
    throw new Error('No se pudo interpretar la receta devuelta por Gemini. Intenta de nuevo.');
  }
}

async function callSharedGeminiProxy<T>(
  safeModel: string,
  systemInstruction: string,
  userPrompt: string,
  temperature = 0.7
): Promise<T> {
  const attempt = async (modelToSend: string): Promise<{ ok: boolean; status: number; data?: { text?: string; error?: string }; aborted?: boolean }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 38000);
    try {
      const proxyRes = await fetch(getGeminiProxyUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelToSend,
          systemInstruction,
          userPrompt,
          temperature,
        }),
        signal: controller.signal,
      });
      const data = (await proxyRes.json().catch(() => ({}))) as { text?: string; error?: string };
      return { ok: proxyRes.ok, status: proxyRes.status, data };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: false, status: 504, aborted: true };
      }
      throw new Error('Sin conexión a internet. Verifica tu señal e intenta de nuevo.');
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await attempt(safeModel);

  // If the first attempt timed out or hit 503/504, silently retry once using auto-race
  if (!res.ok && (res.aborted || res.status === 503 || res.status === 504 || res.status === 502)) {
    res = await attempt('auto-race');
  }

  if (res.ok && res.data?.text) {
    return parseGeminiJSON<T>(res.data.text);
  }

  if (res.aborted) {
    throw new Error('La conexión está lenta en este momento. Intenta de nuevo.');
  }

  throw new Error(
    res.data?.error ||
      `No se pudo conectar con Chef IA (HTTP ${res.status}). Intenta de nuevo.`
  );
}

async function callGeminiJSON<T>(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string,
  temperature = 0.7
): Promise<T> {
  const safeModel =
    !model || model === 'gemini-2.5-flash' || model === 'gemini-2.0-flash' || model === 'gemini-3.8-flash'
      ? 'auto-race'
      : model;

  // By default, route through our shared Vercel /api/gemini endpoint so NO user needs an API key
  if (!apiKey.trim()) {
    return callSharedGeminiProxy<T>(safeModel, systemInstruction, userPrompt, temperature);
  }

  const directPrimary =
    safeModel === 'auto-race' || safeModel.includes('/') ? 'gemini-3.5-flash-lite' : safeModel;
  const modelsToTry = Array.from(
    new Set([directPrimary, 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'])
  );

  const sendDirect = (currentModel: string, withThinking: boolean) => {
    const generationConfig: Record<string, unknown> = {
      temperature,
      maxOutputTokens: 1400,
      responseMimeType: 'application/json',
    };
    if (withThinking) {
      generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    }
    return fetch(`${GEMINI_BASE}/${currentModel}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey.trim(),
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig,
      }),
      signal: AbortSignal.timeout(20000),
    });
  };

  for (const currentModel of modelsToTry) {
    let response: Response;
    try {
      response = await sendDirect(currentModel, true);

      // Some models reject thinkingConfig with HTTP 400; retry cleanly without it
      if (response.status === 400) {
        response = await sendDirect(currentModel, false);
      }
    } catch {
      break; // timeout or network error: use the shared proxy
    }

    if (!response.ok) {
      if (
        response.status === 400 ||
        response.status === 404 ||
        response.status === 429 ||
        response.status === 503
      ) {
        continue;
      }
      break;
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (text) {
      return parseGeminiJSON<T>(text);
    }
  }

  // If the optional personal key fails for any reason, seamlessly fall back to the shared proxy
  return callSharedGeminiProxy<T>(safeModel, systemInstruction, userPrompt, temperature);
}

const RECIPE_JSON_SCHEMA_NOTE = `
Responde ÚNICAMENTE con un objeto JSON válido (sin markdown extra) con exactamente esta estructura:
{
  "title": "Nombre atractivo en español",
  "subtitle": "Descripción breve de 1 línea",
  "program": "Uno de: ${DELUXE_PROGRAMS.join(', ')}",
  "spinMode": "Full | Top | Bottom",
  "freezeHours": 24,
  "respinCount": 1,
  "respinLiquid": "Opcional, ej: 2 cdas de leche fría",
  "servings": 2,
  "ingredients": [
    { "amount": "450", "unit": "ml", "item": "Ingrediente", "group": "base | mix-in | respin" }
  ],
  "steps": ["Paso 1...", "Paso 2..."],
  "macros": { "calories": 420, "protein": 8, "carbs": 52, "fat": 18, "sugar": 32 },
  "tags": ["Clásico", "Cremoso"],
  "notes": "Consejo de experto específico para Ninja Creami Deluxe 24 oz",
  "imageQuery": "2-3 word English search query for this exact ice cream flavor (e.g. pistachio gelato, mango sorbet, chocolate fudge)"
}
Reglas críticas de Ninja Creami Deluxe (NC501):
- El vaso Deluxe tiene capacidad de 24 oz (710 ml) hasta MAX FILL. Escala todos los ingredientes para ~600-680 ml de mezcla líquida total.
- Para programas bebibles (Creamiccino, Slushi, Frozen Drink), indica llenar solo hasta DRINKABLE FREEZE FILL antes de congelar y añadir líquido extra hasta DRINKABLE POUR-IN antes de procesar.
- Puedes incluir goma xantana (1/4 cdta) para dar mayor cremosidad y cuerpo (especialmente en recetas bajas en grasa o sin azúcar) y evitar cristales de hielo.
- Los macros deben ser el TOTAL aproximado del vaso completo de 24 oz.
`;

async function normalizeGeneratedRecipe(raw: Record<string, unknown>): Promise<Recipe> {
  const now = new Date().toISOString();
  const program = DELUXE_PROGRAMS.includes(raw.program as DeluxeProgram)
    ? (raw.program as DeluxeProgram)
    : 'Lite Ice Cream';
  const title = String(raw.title || 'Receta Ninja Creami Deluxe');
  const rawIngredients = (Array.isArray(raw.ingredients) ? raw.ingredients : []).filter(
    (ing) => ing && typeof ing === 'object'
  );
  if (rawIngredients.length === 0) {
    throw new Error('La IA devolvió una receta incompleta. Intenta de nuevo.');
  }
  const imageQuery =
    typeof raw.imageQuery === 'string' && raw.imageQuery.trim()
      ? raw.imageQuery.trim()
      : title;
  const resolvedImage = pickBestCuratedPhoto(`${title} ${imageQuery}`, program);

  return {
    id: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    subtitle: String(raw.subtitle || 'Creada con Chef IA para vaso Deluxe 24 oz'),
    program,
    spinMode: raw.spinMode === 'Top' || raw.spinMode === 'Bottom' ? raw.spinMode : 'Full',
    freezeHours: Number(raw.freezeHours) || 24,
    respinCount: Number(raw.respinCount) >= 0 ? Number(raw.respinCount) : 1,
    respinLiquid: raw.respinLiquid ? String(raw.respinLiquid) : undefined,
    servings: Math.max(1, Number(raw.servings) || 2),
    ingredients: rawIngredients.map((ing: Record<string, unknown>, idx: number) => ({
      id: `ing-${idx}-${Date.now()}`,
      amount: String(ing.amount || ''),
      unit: String(ing.unit || ''),
      item: String(ing.item || ''),
      group: ing.group === 'mix-in' || ing.group === 'respin' ? ing.group : 'base',
    })),
    steps: Array.isArray(raw.steps) ? raw.steps.map(String) : [],
    macros: {
      calories: Math.round(Number((raw.macros as Record<string, unknown>)?.calories) || 0),
      protein: Math.round(Number((raw.macros as Record<string, unknown>)?.protein) || 0),
      carbs: Math.round(Number((raw.macros as Record<string, unknown>)?.carbs) || 0),
      fat: Math.round(Number((raw.macros as Record<string, unknown>)?.fat) || 0),
      sugar: Math.round(Number((raw.macros as Record<string, unknown>)?.sugar) || 0),
    },
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    rating: 0,
    isFavorite: false,
    notes: raw.notes ? String(raw.notes) : undefined,
    imageUrl: resolvedImage,
    source: 'ai',
    createdAt: now,
    updatedAt: now,
  };
}

export type PromptMode = 'recipe' | 'ingredients';

export interface GenerateRecipeOptions {
  prompt: string;
  promptMode?: PromptMode;
  program?: DeluxeProgram | 'Auto';
  complexity?: RecipeComplexity;
  dietaryGoals: string[];
  maxCalories?: string;
  minProtein?: string;
}

function getComplexityCountReminder(complexity: RecipeComplexity = 'simple'): string {
  if (complexity === 'simple') {
    return 'VERIFICACIÓN OBLIGATORIA DE CANTIDAD: El arreglo "ingredients" completo (sumando base + mix-in + respin) DEBE tener EXACTAMENTE 3, 4 o 5 elementos en total (NUNCA 6 ni más). No pongas el líquido del re-spin dentro de "ingredients" (ponlo solo en "respinLiquid").';
  }
  if (complexity === 'gourmet') {
    return 'VERIFICACIÓN OBLIGATORIA DE CANTIDAD: El arreglo "ingredients" completo (sumando base + mix-in + respin) DEBE tener EXACTAMENTE entre 7 y 10 elementos en total (mínimo 7, máximo 10).';
  }
  return 'VERIFICACIÓN OBLIGATORIA DE CANTIDAD: El arreglo "ingredients" completo (sumando base + mix-in + respin) DEBE tener EXACTAMENTE 5, 6 o 7 elementos en total (mínimo 5, máximo 7).';
}

function getComplexityInstruction(complexity: RecipeComplexity = 'simple'): string {
  if (complexity === 'simple') {
    return [
      'NIVEL DE COMPLEJIDAD: BÁSICO / FÁCIL (ESTRICTO):',
      '- El arreglo "ingredients" completo DEBE tener EXACTAMENTE entre 3 y 5 ingredientes comunes de supermercado (ni menos de 3 ni más de 5 en total).',
      '- Si el postre o sabor pedido lleva un mix-in emblemático (por ejemplo, galletas Graham en Key Lime Pie o S\'mores, galletas Oreo en Cookies & Cream, chispas de chocolate en Mint Choc Chip), SIEMPRE inclúyelo dentro de los 5 ingredientes (usa 4 en la base + 1 mix-in); NUNCA sacrifiques el ingrediente que le da identidad al postre.',
      '- NO pongas el líquido del re-spin dentro de "ingredients" (ponlo solo en "respinLiquid").',
      '- SÍ puedes usar goma xantana (1/4 cdta) para lograr mayor cremosidad y cuerpo.',
      '- PROHIBIDO usar otros ingredientes raros o difíciles de conseguir (nada de goma guar, inulina, dextrosa, leche en polvo, yemas temperadas ni cocción al fuego).',
      '- Máximo 3 o 4 pasos claros y directos (mezclar base, congelar 24h, procesar, y Mix-In si lleva).',
    ].join('\n');
  }
  if (complexity === 'gourmet') {
    return [
      'NIVEL DE COMPLEJIDAD: GOURMET / HELADERÍA ARTESANAL (ESTRICTO):',
      '- El arreglo "ingredients" completo DEBE tener EXACTAMENTE entre 7 y 10 ingredientes (mínimo 7, máximo 10), combinando base rica, saborizantes reales, estabilizante/lácteo y mix-ins o remolino artesanal.',
      '- Puedes usar técnicas de heladería (infusiones, pastas de frutos secos, leche en polvo, estabilizantes precisos, salsas/remolinos o cocción suave si mejora la textura).',
      '- Incluye detalles de textura, emulsión y mix-ins artesanales para un resultado de heladería.',
    ].join('\n');
  }
  return [
    'NIVEL DE COMPLEJIDAD: INTERMEDIO / CASERO (ESTRICTO):',
    '- El arreglo "ingredients" completo DEBE tener EXACTAMENTE entre 5 y 7 ingredientes accesibles (mínimo 5, máximo 7; puedes incluir pudín instantáneo o queso crema y 1 o 2 mix-ins).',
    '- Sin cocción complicada, preparación rápida en licuadora en 4 o 5 pasos claros.',
  ].join('\n');
}

const CULINARY_PERFECTION_RULES = `
REGLAS DE EXCELENCIA CULINARIA PARA NINJA CREAMI DELUXE (OBLIGATORIAS):
1. AUTENTICIDAD DEL POSTRE: Si el usuario pide un postre o sabor icónico (ej. Key Lime Pie / Pay de Limón, Cheesecake, Tiramisú, S'mores, Cookies & Cream, Rocky Road, Snickers, Banana Split, Tres Leches, Pie de Manzana, Mint Chocolate Chip), DEBES incluir TODOS los componentes que lo definen — especialmente su base/galleta o mix-in característico (ej. Key Lime Pie → SIEMPRE incluye galletas Graham trituradas como mix-in + jugo/ralladura de limón + base cremosa estilo pie; S'mores → chocolate + malvaviscos + galleta Graham; Tiramisú → café espresso + queso crema/mascarpone + cacao/galleta; Cookies & Cream → galletas tipo Oreo en mix-in; Snickers → maní + caramelo + chocolate).
2. PROPORCIÓN EXACTA PARA VASO DE 24 OZ (710 ML): La mezcla líquida/base (antes de mix-ins) debe sumar entre 550 ml y 660 ml para quedar cerca de la línea MAX FILL sin desbordarse ni quedar medio vacío.
3. TEXTURA CREMOSA (NUNCA HIELO DURO): Equilibra grasa/lácteo o fruta densa + dulzor adecuado (o endulzante 0 cal + goma xantana si es sin azúcar/ligero). Si lleva alcohol (rompope, ron, Baileys), usa una cantidad moderada (60–120 ml de licor cremoso o 30–45 ml de licor fuerte) para que congele sólido en 24 h.
4. COHERENCIA TOTAL ENTRE INGREDIENTES, GRUPOS Y PASOS:
   - Todos los ingredientes listados en "ingredients" DEBEN usarse con el mismo nombre en "steps", y ningún ingrediente mencionado en "steps" puede faltar en "ingredients".
   - Los ingredientes crujientes o con trozos (galletas Graham, Oreo, chispas de chocolate, nueces, malvaviscos, trozos de brownie) DEBEN ir con "group": "mix-in" y añadirse DESPUÉS del primer giro haciendo un hueco en el centro y usando el botón Mix-In (nunca antes de congelar).
5. ESPAÑOL 100% NATURAL Y PASOS REALISTAS:
   - Escribe TODOS los títulos, ingredientes, unidades (ml, g, cdas, cdta, taza) y pasos en español natural (nunca mezcles inglés como "cream cheese" o "cup").
   - La Ninja Creami Deluxe es una heladera (NO un horno): NUNCA digas "precalienta la máquina" ni pasos que no existan en la Ninja Creami Deluxe.
`;

const SIGNATURE_DISH_CHECKS: Array<{
  trigger: RegExp;
  dishName: string;
  requirements: Array<{ label: string; pattern: RegExp }>;
}> = [
  {
    trigger: /\b(key\s*lime\s*pie|pay\s*de\s*lim[oó]n|pie\s*de\s*lim[oó]n)\b/i,
    dishName: 'Key Lime Pie / Pay de Limón',
    requirements: [
      { label: 'galletas Graham (o galletas tipo María/digestivas como mix-in)', pattern: /\b(graham|galleta|maria|digestiv|crust|base\s*de\s*galleta)\b/i },
      { label: 'limón / lima (jugo o ralladura)', pattern: /\b(lim[oó]n|lima|lime)\b/i },
    ],
  },
  {
    trigger: /\b(s'?mores|smores)\b/i,
    dishName: "S'mores",
    requirements: [
      { label: 'galletas Graham (mix-in)', pattern: /\b(graham|galleta)\b/i },
      { label: 'malvaviscos / marshmallows (mix-in)', pattern: /\b(malvavisco|marshmallow|bomb[oó]n|nube)\b/i },
      { label: 'chocolate / cacao', pattern: /\b(chocolate|cacao)\b/i },
    ],
  },
  {
    trigger: /\b(cookies\s*(&|and|y|n)?\s*cream|oreo)\b/i,
    dishName: 'Cookies & Cream',
    requirements: [
      { label: 'galletas tipo Oreo / de chocolate (mix-in)', pattern: /\b(oreo|galleta)\b/i },
    ],
  },
  {
    trigger: /\b(tiramis[uú])\b/i,
    dishName: 'Tiramisú',
    requirements: [
      { label: 'café / espresso', pattern: /\b(caf[eé]|espresso)\b/i },
      { label: 'mascarpone o queso crema', pattern: /\b(mascarpone|queso\s*crema)\b/i },
    ],
  },
  {
    trigger: /\b(cheesecake|pastel\s*de\s*queso|tarta\s*de\s*queso)\b/i,
    dishName: 'Cheesecake',
    requirements: [
      { label: 'queso crema', pattern: /\b(queso\s*crema|cream\s*cheese|mascarpone)\b/i },
      { label: 'galletas Graham / María (mix-in)', pattern: /\b(graham|galleta|maria|digestiv)\b/i },
    ],
  },
  {
    trigger: /\b(snickers)\b/i,
    dishName: 'Snickers',
    requirements: [
      { label: 'maní / cacahuate', pattern: /\b(man[ií]|cacahuat|peanut)\b/i },
      { label: 'caramelo o dulce de leche', pattern: /\b(caramelo|dulce\s*de\s*leche|cajeta|caramel)\b/i },
      { label: 'chocolate / cacao', pattern: /\b(chocolate|cacao)\b/i },
    ],
  },
  {
    trigger: /\b(rocky\s*road)\b/i,
    dishName: 'Rocky Road',
    requirements: [
      { label: 'chocolate / cacao', pattern: /\b(chocolate|cacao)\b/i },
      { label: 'malvaviscos / marshmallows (mix-in)', pattern: /\b(malvavisco|marshmallow|bomb[oó]n)\b/i },
      { label: 'almendras o nueces (mix-in)', pattern: /\b(almendra|nuez|nueces|pecana|man[ií])\b/i },
    ],
  },
  {
    trigger: /\b(mint\s*choc|menta\s*(con|y)?\s*choc)\b/i,
    dishName: 'Mint Chocolate Chip',
    requirements: [
      { label: 'menta / hierbabuena', pattern: /\b(menta|hierbabuena|peppermint|mint)\b/i },
      { label: 'chispas o trozos de chocolate (mix-in)', pattern: /\b(chocolate|chispas|chips|cacao)\b/i },
    ],
  },
];

function getMissingSignatureElements(prompt: string, recipe: Recipe): { dishName: string; missing: string[] } | null {
  const ingText = recipe.ingredients.map((i) => i.item).join(' ');
  for (const check of SIGNATURE_DISH_CHECKS) {
    if (check.trigger.test(prompt)) {
      const missing = check.requirements
        .filter((req) => !req.pattern.test(ingText))
        .map((req) => req.label);
      if (missing.length > 0) {
        return { dishName: check.dishName, missing };
      }
    }
  }
  return null;
}

const PROTEIN_POWDER_REGEX =
  /\b(prote[ií]na|protein|whey|case[ií]na|fairlife\s+core|core\s+power|premier\s+protein|batido\s+proteico)\b/i;

function hasUnwantedProteinPowder(recipe: Recipe): boolean {
  return recipe.ingredients.some((ing) => PROTEIN_POWDER_REGEX.test(ing.item));
}

const PROMPT_STOPWORDS = new Set([
  'tengo', 'quiero', 'hacer', 'crea', 'crear', 'dame', 'dime', 'receta', 'recetas',
  'helado', 'helados', 'sorbete', 'gelato', 'creami', 'ninja', 'deluxe', 'vaso',
  'para', 'pero', 'como', 'algo', 'mucho', 'poco', 'menos', 'super', 'súper',
  'cremoso', 'cremosa', 'rico', 'rica', 'delicioso', 'deliciosa', 'suave', 'frio',
  'fria', 'dulce', 'sabor', 'sabores', 'ingrediente', 'ingredientes', 'mano', 'casa',
  'calorias', 'kcal', 'azucar', 'proteina', 'grasa', 'bajo', 'baja', 'alto', 'alta',
  'libre', 'lactosa', 'vegano', 'vegana', 'saludable', 'facil', 'rapido', 'basico',
  'gourmet', 'estilo', 'tipo', 'usando', 'usar', 'puede', 'puedo', 'unas', 'unos',
  'esta', 'este', 'esto', 'todo', 'toda', 'todos', 'todas', 'aqui', 'ahora', 'hoy',
  'quede', 'salga', 'nada', 'solo', 'bueno', 'buena', 'mejor', 'fresco', 'fresca',
  'natural', 'casero', 'casera', 'ligero', 'ligera', 'normal', 'clasico', 'clasica',
  'mezc', 'base', 'leche', 'agua', 'crema',
]);

function foldText(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function extractPromptKeywords(prompt: string): string[] {
  const words = foldText(prompt)
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !PROMPT_STOPWORDS.has(w));
  return Array.from(new Set(words)).slice(0, 6);
}

function getMissingPromptKeywords(recipe: Recipe, keywords: string[]): string[] {
  if (keywords.length === 0) return [];
  const haystack = foldText(
    [recipe.title, recipe.subtitle, ...recipe.ingredients.map((i) => i.item)].join(' ')
  );
  // Match by word prefix (min 4 chars) to tolerate singular/plural (e.g. fresa/fresas, galleta/galletas)
  return keywords.filter((kw) => {
    const stem = kw.length > 5 ? kw.slice(0, -1) : kw;
    return !haystack.includes(stem);
  });
}

/**
 * Asks the AI once more when the reply breaks a rule: more than 5 ingredients on the
 * "simple" level, a different program than the one the user chose, protein powder
 * when not requested, ignoring the user's requested ingredients/flavors, or omitting
 * signature elements of a classic dessert (e.g. graham crackers in Key Lime Pie).
 */
async function requestRecipe(
  complexity: RecipeComplexity,
  request: (correction: string) => Promise<Record<string, unknown>>,
  guards: {
    program?: DeluxeProgram;
    forbidProteinPowder?: boolean;
    requiredPrompt?: string;
  } = {}
): Promise<Recipe> {
  const { program, forbidProteinPowder, requiredPrompt } = guards;
  const promptKeywords = requiredPrompt ? extractPromptKeywords(requiredPrompt) : [];

  const attempt = async (correction: string) => {
    const raw = await request(correction);
    const rightProgram =
      !program || String(raw.program).trim().toLowerCase() === program.toLowerCase();
    let recipe = await normalizeGeneratedRecipe(raw);
    if (forbidProteinPowder) {
      recipe = {
        ...recipe,
        tags: recipe.tags.filter((t) => t.toLowerCase() !== 'alto en proteína'),
      };
    }
    const unwantedProtein = Boolean(forbidProteinPowder && hasUnwantedProteinPowder(recipe));
    const missingKeywords = getMissingPromptKeywords(recipe, promptKeywords);
    // Flag off-topic if 1-2 keywords were given and ANY is missing, or if >50% of keywords are missing
    const offTopic =
      promptKeywords.length > 0 &&
      (promptKeywords.length <= 2
        ? missingKeywords.length > 0
        : missingKeywords.length > Math.floor(promptKeywords.length / 2));
    const missingSignature = requiredPrompt
      ? getMissingSignatureElements(requiredPrompt, recipe)
      : null;

    return {
      recipe: program && rightProgram ? { ...recipe, program } : recipe,
      rightProgram,
      tooLong: complexity === 'simple' && recipe.ingredients.length > 5,
      unwantedProtein,
      offTopic,
      missingKeywords,
      missingSignature,
    };
  };

  const first = await attempt('');
  if (
    first.rightProgram &&
    !first.tooLong &&
    !first.unwantedProtein &&
    !first.offTopic &&
    !first.missingSignature
  ) {
    return first.recipe;
  }

  const corrections: string[] = [];
  if (first.offTopic) {
    corrections.push(
      `tu respuesta anterior IGNORÓ lo que pidió el usuario ("${requiredPrompt}"). Faltan: ${first.missingKeywords.join(', ')}. DEBES crear una receta protagonizada EXACTAMENTE por "${requiredPrompt}" e incluir esos ingredientes tal cual en "ingredients" y en el título, SIN sustituirlos por otros sabores.`
    );
  }
  if (first.missingSignature) {
    corrections.push(
      `una receta auténtica de ${first.missingSignature.dishName} DEBE incluir obligatoriamente: ${first.missingSignature.missing.join(' y ')}. Reformula la receta para incluirlos (ajusta la base si es necesario para respetar el número de ingredientes) y colócalos en los pasos.`
    );
  }
  if (first.tooLong) {
    corrections.push(
      `tu respuesta anterior tenía ${first.recipe.ingredients.length} ingredientes. Devuelve como máximo 5 en total (por ejemplo, 4 en la base + 1 mix-in), con los pasos y macros coherentes.`
    );
  }
  if (!first.rightProgram) {
    corrections.push(
      `el programa debe ser exactamente "${program}". Reformula la receta completa (ingredientes y pasos) para ese programa.`
    );
  }
  if (first.unwantedProtein) {
    corrections.push(
      'tu respuesta anterior incluía proteína en polvo o un batido proteico, pero el usuario NO pidió una receta alta en proteína. Reformula la receta desde cero SIN proteína en polvo, SIN whey y SIN batidos proteicos, usando ingredientes normales de heladería/supermercado.'
    );
  }

  let second: typeof first | null = null;
  try {
    second = await attempt(`\nCORRECCIÓN: ${corrections.join(' Además, ')}`);
  } catch (err) {
    if (!first.rightProgram) throw err;
  }

  const usable = [second, first].filter((r): r is typeof first => Boolean(r?.rightProgram));
  if (usable.length === 0) {
    throw new Error(`La IA no logró crear la receta para el programa ${program}. Intenta de nuevo.`);
  }
  const withSignature = usable.filter((r) => !r.missingSignature);
  const sigPool = withSignature.length > 0 ? withSignature : usable;
  const onTopic = sigPool.filter((r) => !r.offTopic);
  const topicPool = onTopic.length > 0 ? onTopic : sigPool;
  const cleanProtein = topicPool.filter((r) => !r.unwantedProtein);
  const pool = cleanProtein.length > 0 ? cleanProtein : topicPool;
  return pool.reduce((best, r) =>
    r.recipe.ingredients.length < best.recipe.ingredients.length ? r : best
  ).recipe;
}

function getDietaryConstraintRules(
  dietaryGoals: string[] = [],
  allowHighProtein = false
): string {
  const rules: string[] = [];
  if (dietaryGoals.includes('Sin Azúcar')) {
    rules.push(
      'REGLA INQUEBRANTABLE — SIN AZÚCAR (ENDULZADO CON SUSTITUTO 0 CAL / 0 AZÚCAR): PROHIBIDO usar azúcar blanca, azúcar morena, azúcar glas, miel, jarabe de maple, sirope de agave, leche condensada azucarada ni mermeladas con azúcar. SÍ debes endulzar bien la receta para que quede rica usando un sustituto 0 calorías y 0 azúcares como monk fruit (fruto del monje), stevia, Splenda (sucralosa), eritritol o alulosa (ej. "2–3 cdas de monk fruit o endulzante 0 cal al gusto").'
    );
  }
  if (dietaryGoals.includes('Bajo en Calorías')) {
    rules.push(
      'REGLA INQUEBRANTABLE — BAJO EN CALORÍAS: El vaso completo de 24 oz debe quedar entre 220 y 380 kcal máximo. Usa leche descremada o leche de almendra sin azúcar y yogurt griego descremado; evita crema espesa, nata pesada y grandes cantidades de mantequilla de maní o aceites.'
    );
  }
  if (allowHighProtein || dietaryGoals.includes('Alto en Proteína')) {
    rules.push(
      'REGLA — ALTO EN PROTEÍNA: Incluye proteína en polvo (whey/aislada) o yogurt griego alto en proteína para lograr al menos 30 g de proteína en el vaso completo.'
    );
  } else {
    rules.push(
      'REGLA INQUEBRANTABLE — NO ES UNA RECETA PROTEICA: El usuario NO seleccionó "Alto en Proteína". PROHIBIDO usar proteína en polvo (whey, aislada, caseína, vegana), batidos proteicos ni leches proteicas (como Fairlife Core Power o Premier Protein). Prepara un helado normal/tradicional con ingredientes comunes de supermercado (leche, crema, fruta, yogurt normal, cacao, etc.) y NO lo etiquetes como "Alto en Proteína".'
    );
  }
  if (dietaryGoals.includes('Sin Lactosa')) {
    rules.push(
      'REGLA INQUEBRANTABLE — SIN LACTOSA: Usa únicamente leche deslactosada o bebidas vegetales (almendra, soya, coco) y yogurt sin lactosa.'
    );
  }
  if (dietaryGoals.includes('Vegano')) {
    rules.push(
      'REGLA INQUEBRANTABLE — VEGANO: 100% origen vegetal. Nada de leche de vaca, crema, yogurt lácteo, miel ni proteína whey.'
    );
  }
  return rules.length > 0 ? rules.join('\n') : '';
}

export async function generateDeluxeRecipe(
  apiKey: string,
  model: string,
  options: GenerateRecipeOptions
): Promise<Recipe> {
  const level = options.complexity || 'simple';
  const promptMode = options.promptMode || 'recipe';
  const complexityRule = getComplexityInstruction(level);
  const wantsHighProtein =
    options.dietaryGoals.includes('Alto en Proteína') ||
    Boolean(options.minProtein?.trim()) ||
    PROTEIN_POWDER_REGEX.test(options.prompt);
  const dietaryRules = getDietaryConstraintRules(options.dietaryGoals, wantsHighProtein);
  const explicitProgram =
    options.program && options.program !== 'Auto' ? options.program : undefined;

  const modeRule =
    promptMode === 'ingredients'
      ? `MODO ACTIVO — INGREDIENTES QUE EL USUARIO TIENE EN CASA:
- El usuario te escribió uno o varios INGREDIENTES que tiene disponibles: "${options.prompt}".
- Tu misión es crear una receta deliciosa, práctica y creativa para Ninja Creami Deluxe (24 oz) que APROVECHE TODOS esos ingredientes como protagonistas principales (apareciendo tal cual en "ingredients" y reflejados en el título).
- Completa la receta únicamente con ingredientes básicos comunes de casa/supermercado (leche, crema, azúcar o endulzante, vainilla, canela, etc.) que combinen de maravilla con lo que tiene el usuario para lograr una textura cremosa perfecta.
- PROHIBIDO ignorar, reemplazar o omitir cualquiera de los ingredientes que indicó el usuario.`
      : `MODO ACTIVO — RECETA O SABOR QUE EL USUARIO QUIERE CREAR:
- El usuario quiere preparar específicamente esta RECETA / SABOR: "${options.prompt}".
- Crea la versión más auténtica, deliciosa y fiel posible de ese helado/postre para Ninja Creami Deluxe (24 oz), incluyendo todos sus ingredientes y mix-ins emblemáticos.
- PROHIBIDO cambiar o sustituir el sabor o postre pedido por otro distinto.`;

  const system = [
    `Eres un maestro heladero especializado en la máquina Ninja Creami Deluxe (vasos de 24 oz / 710 ml). Hablas español natural y preciso.
${modeRule}
- Si el usuario menciona una bebida cremosa o licor (ej. rompope, ponche crema, Baileys, ron, amaretto), úsalo tal cual en proporción adecuada para que congele bien en la Ninja Creami Deluxe y acompáñalo solo con ingredientes complementarios naturales (ej. leche, crema, vainilla, canela).
- Respeta estrictamente TODAS las reglas dietéticas y el nivel de complejidad solicitado.`,
    CULINARY_PERFECTION_RULES,
    dietaryRules,
    complexityRule,
    RECIPE_JSON_SCHEMA_NOTE,
  ]
    .filter(Boolean)
    .join('\n');
  const userPrompt = [
    promptMode === 'ingredients'
      ? `INGREDIENTES QUE TENGO EN CASA (úsalos obligatoriamente como protagonistas de la receta): ${options.prompt}`
      : `RECETA / SABOR QUE QUIERO CREAR (hazlo fiel y auténtico): ${options.prompt}`,
    explicitProgram ? `Programa preferido: ${explicitProgram}` : 'Elige el mejor programa Deluxe.',
    options.dietaryGoals.length > 0 ? `Preferencias obligatorias: ${options.dietaryGoals.join(', ')}` : '',
    options.maxCalories ? `Calorías máximas objetivo (todo el vaso): ${options.maxCalories} kcal` : '',
    options.minProtein ? `Proteína mínima objetivo (todo el vaso): ${options.minProtein} g` : '',
    getComplexityCountReminder(level),
  ]
    .filter(Boolean)
    .join('\n');

  return requestRecipe(
    level,
    (correction) =>
      callGeminiJSON<Record<string, unknown>>(apiKey, model, system, userPrompt + correction, 0.55),
    {
      program: explicitProgram,
      forbidProteinPowder: !wantsHighProtein,
      requiredPrompt: options.prompt,
    }
  );
}

export type RandomRecipeStyle =
  | 'any'
  | 'tropical'
  | 'berries'
  | 'citrus'
  | 'chocolate'
  | 'cookies'
  | 'nutty'
  | 'coffee'
  | 'dessert'
  | 'vanilla'
  | 'healthy';

export const RANDOM_RECIPE_STYLES: Array<{
  value: RandomRecipeStyle;
  label: string;
  programHint: string;
  promptHint: string;
}> = [
  {
    value: 'any',
    label: 'Cualquiera',
    programHint: 'Elige libremente el mejor programa Deluxe para este sabor.',
    promptHint: 'Sorpréndeme con un sabor creativo, delicioso y apetecible hecho con ingredientes de supermercado.',
  },
  {
    value: 'tropical',
    label: 'Tropical / Frutal',
    programHint: 'Si no se especificó modo, elige Sorbet, Lite Ice Cream, Frozen Yogurt o Ice Cream.',
    promptHint: 'Perfil de sabor tropical o frutal (ej. mango, piña, maracuyá, coco, durazno, guayaba, banano o mezclas frutales frescas).',
  },
  {
    value: 'berries',
    label: 'Frutos Rojos',
    programHint: 'Si no se especificó modo, elige Sorbet, Frozen Yogurt, Lite Ice Cream o Ice Cream.',
    promptHint: 'Perfil de sabor de frutos rojos (fresa, frambuesa, arándanos, mora o cereza, solos o con crema/yogurt/chocolate blanco).',
  },
  {
    value: 'citrus',
    label: 'Cítrico / Refrescante',
    programHint: 'Si no se especificó modo, elige Sorbet, Italian Ice, Slushi o Lite Ice Cream.',
    promptHint: 'Perfil de sabor cítrico o ultra refrescante (limón, lima, naranja, mandarina, sandía, menta o maracuyá).',
  },
  {
    value: 'chocolate',
    label: 'Chocolate',
    programHint: 'Si no se especificó modo, elige Ice Cream, Lite Ice Cream o Gelato.',
    promptHint: 'Perfil de sabor protagonista de chocolate (cacao intenso, chocolate con leche, chocolate blanco, brownie, fudge o choco-avellana).',
  },
  {
    value: 'cookies',
    label: 'Galletas & Dulces',
    programHint: 'Si no se especificó modo, elige Ice Cream, Lite Ice Cream o Milkshake.',
    promptHint: 'Perfil de sabor inspirado en galletas o dulces populares (Oreo, Chips Ahoy, Lotus/Biscoff, galleta María, churros o barritas de chocolate).',
  },
  {
    value: 'nutty',
    label: 'Caramelo & Frutos Secos',
    programHint: 'Si no se especificó modo, elige Gelato, Ice Cream o Lite Ice Cream.',
    promptHint: 'Perfil de sabor de caramelo, dulce de leche o frutos secos (pistacho, mantequilla de maní, avellana, almendra, nuez o caramelo salado).',
  },
  {
    value: 'coffee',
    label: 'Café & Matcha',
    programHint: 'Si no se especificó modo, elige Creamiccino, Gelato, Lite Ice Cream o Ice Cream.',
    promptHint: 'Perfil de sabor de cafetería (espresso, café con leche, mocha, caramel macchiato, chai o matcha).',
  },
  {
    value: 'dessert',
    label: 'Postres Clásicos',
    programHint: 'Si no se especificó modo, elige Ice Cream, Gelato o Lite Ice Cream.',
    promptHint: 'Perfil de sabor inspirado en un postre clásico (cheesecake, tiramisú, pie de limón, tres leches, red velvet, canela/cinnamon roll o flan).',
  },
  {
    value: 'vanilla',
    label: 'Vainilla & Crema',
    programHint: 'Si no se especificó modo, elige Ice Cream, Gelato o Lite Ice Cream.',
    promptHint: 'Perfil de sabor suave de vainilla, nata, crema inglesa, leche condensada o arroz con leche con un toque especial.',
  },
  {
    value: 'healthy',
    label: 'Saludable / Proteico',
    programHint: 'Si no se especificó modo, elige Lite Ice Cream o Frozen Yogurt.',
    promptHint: 'Un sabor delicioso en versión saludable: alto en proteína (30g+), bajo en calorías y sin azúcar añadida, súper cremoso.',
  },
];

const RECENT_RANDOM_KEY = 'creami_recent_random_v1';

function loadRecentRandomHistory(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_RANDOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentRandomTitle(title: string): void {
  try {
    const prev = loadRecentRandomHistory();
    const next = [title, ...prev.filter((t) => t !== title)].slice(0, 30);
    localStorage.setItem(RECENT_RANDOM_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export interface RandomRecipeOptions {
  style: RandomRecipeStyle;
  program?: DeluxeProgram | 'Auto';
  complexity?: RecipeComplexity;
  dietaryGoals?: string[];
  maxCalories?: string;
  minProtein?: string;
  excludeTitles?: string[];
}

export async function generateRandomDeluxeRecipe(
  apiKey: string,
  model: string,
  options: RandomRecipeOptions
): Promise<Recipe> {
  const styleInfo =
    RANDOM_RECIPE_STYLES.find((s) => s.value === options.style) || RANDOM_RECIPE_STYLES[0];
  const explicitProgram =
    options.program && options.program !== 'Auto' ? options.program : undefined;
  const complexityRule = getComplexityInstruction(options.complexity || 'simple');
  const effectiveGoals = Array.from(
    new Set([
      ...(options.dietaryGoals || []),
      ...(options.style === 'healthy' ? ['Sin Azúcar', 'Bajo en Calorías', 'Alto en Proteína'] : []),
    ])
  );
  const wantsHighProtein =
    effectiveGoals.includes('Alto en Proteína') || Boolean(options.minProtein?.trim());
  const dietaryRules = getDietaryConstraintRules(effectiveGoals, wantsHighProtein);
  const persistedRecent = loadRecentRandomHistory();
  const avoidList = Array.from(
    new Set([...persistedRecent, ...(options.excludeTitles || [])])
  ).slice(0, 30);

  const programRule = explicitProgram
    ? `REGLA INQUEBRANTABLE — MODO Y TEXTURA DE LA MÁQUINA: El usuario eligió específicamente el programa "${explicitProgram}". El campo "program" del JSON DEBE ser exactamente "${explicitProgram}", y la base, proporción de líquidos/grasas/lácteos y textura de la receta DEBEN corresponder fielmente a ese modo de la Ninja Creami Deluxe (adaptando el sabor elegido a esa textura).`
    : '';

  const system = [
    `Eres un maestro heladero creativo especializado en la Ninja Creami Deluxe (24 oz / 710 ml). Hablas español natural y preciso.
Tu misión es INVENTAR LIBREMENTE una receta nueva, rica y original — con un toque creativo y apetecible, pero realista y práctica para hacer en casa.
REGLAS CRÍTICAS:
- USA SIEMPRE INGREDIENTES NORMALES DE SUPERMERCADO (frutas frescas o congeladas comunes, leches, crema, yogurt griego, queso crema, cacao, chocolates o galletas comerciales, dulce de leche, mantequilla de maní, coco, café, vainilla, canela, limón, etc.).
- PROHIBIDO usar ingredientes raros, pretenciosos o difíciles de hallar en un supermercado normal (NADA de sal rosa del Himalaya, agua de rosas, lavanda, cardamomo, azafrán, yuzu, sésamo negro, tahini, trufa, flores comestibles, pimienta rosa ni especias exóticas raras). Si necesitas una pizca de sal, usa simplemente "sal" común (o no la pongas).
- PROHIBIDO repetir cualquiera de las recetas ya generadas o sus ingredientes protagonistas principales.`,
    programRule,
    CULINARY_PERFECTION_RULES,
    dietaryRules,
    complexityRule,
    RECIPE_JSON_SCHEMA_NOTE,
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = [
    `Sabor / perfil elegido: ${styleInfo.label}`,
    `Dirección de sabor: ${styleInfo.promptHint}`,
    explicitProgram
      ? `MODO Y TEXTURA OBLIGATORIOS DE LA MÁQUINA: ${explicitProgram} (usa exactamente "${explicitProgram}" en el campo "program" y formula la base para lograr la textura auténtica de ${explicitProgram} con el sabor elegido).`
      : styleInfo.programHint,
    effectiveGoals.length > 0 ? `Preferencias obligatorias: ${effectiveGoals.join(', ')}` : '',
    options.maxCalories ? `Calorías máximas objetivo (todo el vaso): ${options.maxCalories} kcal` : '',
    options.minProtein ? `Proteína mínima objetivo (todo el vaso): ${options.minProtein} g` : '',
    avoidList.length > 0
      ? `RECETAS YA USADAS (PROHIBIDO repetir estos títulos o sus sabores/ingredientes protagonistas): ${avoidList.join(' | ')}.`
      : 'Sorpréndeme con una combinación creativa pero hecha con ingredientes fáciles de comprar en cualquier supermercado.',
    getComplexityCountReminder(options.complexity || 'simple'),
    `Crea ahora una receta diferente, deliciosa y realista (variación ${Date.now() % 10000}).`,
  ]
    .filter(Boolean)
    .join('\n');

  const recipe = await requestRecipe(
    options.complexity || 'simple',
    (correction) =>
      callGeminiJSON<Record<string, unknown>>(apiKey, model, system, userPrompt + correction, 0.85),
    { program: explicitProgram, forbidProteinPowder: !wantsHighProtein }
  );
  saveRecentRandomTitle(recipe.title);
  return recipe;
}

export async function adaptRecipeToDeluxe(
  apiKey: string,
  model: string,
  rawRecipeText: string,
  complexity: RecipeComplexity = 'simple'
): Promise<Recipe> {
  const complexityRule = getComplexityInstruction(complexity);
  const system = `Eres un experto en adaptar recetas tradicionales de helado o recetas de Ninja Creami estándar (16 oz) a la Ninja Creami Deluxe (24 oz / 710 ml). Mantienes el sabor original, escalas las cantidades para el vaso de 24 oz (1.5x si venía de 16 oz), eliges el programa Deluxe correcto y ajustas la preparación al nivel de complejidad elegido.\n${complexityRule}\n${RECIPE_JSON_SCHEMA_NOTE}`;
  const userPrompt = `Adapta la siguiente receta a un vaso Ninja Creami Deluxe de 24 oz (710 ml) y explica en "notes" qué ajustes hiciste.\n${getComplexityCountReminder(complexity)}\n\n${rawRecipeText}`;

  return requestRecipe(complexity, (correction) =>
    callGeminiJSON<Record<string, unknown>>(apiKey, model, system, userPrompt + correction)
  );
}

export interface TikTokImportResult {
  recipe: Recipe;
  author: string;
  originalUrl: string;
  analysisMode: 'video' | 'audio' | 'caption';
}

export async function importRecipeFromTikTok(
  tiktokUrl: string,
  model: string,
  scaleToDeluxe = true
): Promise<TikTokImportResult> {
  const safeModel =
    !model || model === 'gemini-2.5-flash' || model === 'gemini-2.0-flash'
      ? 'gemini-3.5-flash-lite'
      : model;

  let response: Response;
  try {
    response = await fetch(getTikTokRecipeProxyUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: tiktokUrl.trim(),
        model: safeModel,
        scaleToDeluxe,
      }),
    });
  } catch {
    throw new Error('Sin conexión a internet. Verifica tu señal e intenta de nuevo.');
  }

  const data = (await response.json().catch(() => ({}))) as {
    recipe?: Record<string, unknown>;
    error?: string;
    tiktokMeta?: {
      author?: string;
      originalUrl?: string;
      analysisMode?: 'video' | 'audio' | 'caption';
    };
  };

  if (!response.ok || !data.recipe) {
    throw new Error(
      data.error || `No se pudo importar el TikTok (HTTP ${response.status}). Intenta con otro enlace.`
    );
  }

  const normalized = await normalizeGeneratedRecipe(data.recipe);
  const originalUrl = data.tiktokMeta?.originalUrl || tiktokUrl.trim();
  const recipe: Recipe = {
    ...normalized,
    source: 'tiktok',
    sourceUrl: originalUrl,
    tags: Array.from(new Set(['TikTok', ...normalized.tags])),
  };

  return {
    recipe,
    author: data.tiktokMeta?.author || 'TikTok',
    originalUrl,
    analysisMode: data.tiktokMeta?.analysisMode || 'caption',
  };
}

export async function diagnoseTexture(
  apiKey: string,
  model: string,
  symptom: string,
  details: string
): Promise<TextureDiagnosis> {
  const system = `Eres un técnico experto en ciencia de helados para la Ninja Creami Deluxe. Responde ÚNICAMENTE en JSON válido en español con esta estructura:
{
  "cause": "Explicación clara de por qué ocurrió esto en términos sencillos de agua, grasa, azúcar o temperatura",
  "immediateFix": ["Paso 1 para salvar el vaso AHORA MISMO", "Paso 2..."],
  "nextBatchTips": ["Ajuste 1 para la próxima vez que congeles esta receta", "Ajuste 2..."],
  "recommendedProgram": "Lite Ice Cream | Ice Cream | Gelato | Sorbet | Frozen Yogurt | Creamiccino | Slushi"
}`;

  const userPrompt = `Síntoma principal: ${symptom}\nDetalles de la receta o lo que pasó: ${details || 'Sin detalles adicionales.'}`;
  const result = await callGeminiJSON<TextureDiagnosis>(apiKey, model, system, userPrompt);
  if (!result?.cause || !Array.isArray(result.immediateFix) || !Array.isArray(result.nextBatchTips)) {
    throw new Error('La IA devolvió un diagnóstico incompleto. Intenta de nuevo.');
  }
  return result;
}

export async function calculateMacros(
  apiKey: string,
  model: string,
  ingredientsText: string,
  servings: number
): Promise<MacroEstimateResult> {
  const system = `Eres un nutricionista deportivo experto en recetas de Ninja Creami Deluxe. Calcula las calorías y macronutrientes aproximados de la lista de ingredientes dada (usando promedios estándar USDA). Responde ÚNICAMENTE en JSON válido en español:
{
  "totalPint": { "calories": 420, "protein": 36, "carbs": 38, "fat": 12, "sugar": 18 },
  "perServing": { "calories": 210, "protein": 18, "carbs": 19, "fat": 6, "sugar": 9 },
  "servings": ${servings},
  "healthierSwap": "Un cambio concreto para mejorar el perfil nutricional sin perder cremosidad",
  "notes": "Breve aclaración sobre las suposiciones hechas"
}`;

  const userPrompt = `Ingredientes para un vaso Ninja Creami Deluxe (dividido en ${servings} porciones):\n${ingredientsText}`;
  const result = await callGeminiJSON<MacroEstimateResult>(apiKey, model, system, userPrompt);
  const complete = (m?: MacroEstimateResult['totalPint']) =>
    Boolean(m) &&
    (['calories', 'protein', 'carbs', 'fat', 'sugar'] as const).every((k) =>
      Number.isFinite(Number(m?.[k]))
    );
  if (!complete(result?.totalPint) || !complete(result?.perServing)) {
    throw new Error('La IA devolvió macros incompletos. Intenta de nuevo.');
  }
  return result;
}

export async function testGeminiConnection(apiKey: string, model: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await callGeminiJSON<{ status: string }>(
      apiKey,
      model,
      'Responde únicamente con JSON: {"status": "ok"}',
      'Confirma conexión.'
    );
    return { ok: res.status === 'ok', message: `Conexión exitosa con ${model}.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Error de conexión.' };
  }
}

/* Offline Demo Helpers so users can try the AI UX before adding their free key */
export function getDemoRecipe(prompt: string): Recipe {
  const now = new Date().toISOString();
  return {
    id: `demo-${Date.now()}`,
    title: prompt.toLowerCase().includes('matcha') ? 'Matcha Latte Proteico (Demo)' : 'Vainilla Cookies & Cream Proteico (Demo)',
    subtitle: 'Ejemplo generado en modo demostración — añade tu clave gratuita de Gemini para recetas ilimitadas',
    program: 'Lite Ice Cream',
    spinMode: 'Full',
    freezeHours: 24,
    respinCount: 1,
    respinLiquid: '2 cdas de leche fría',
    servings: 2,
    ingredients: [
      { id: 'd1', amount: '460', unit: 'ml', item: 'Leche semidescremada o de almendra sin azúcar', group: 'base' },
      { id: 'd2', amount: '35', unit: 'g', item: 'Proteína de vainilla (whey o mezcla)', group: 'base' },
      { id: 'd3', amount: '1/4', unit: 'cdta', item: 'Goma xantana (evita cristales de hielo)', group: 'base' },
      { id: 'd4', amount: '1', unit: 'cdta', item: 'Extracto puro de vainilla', group: 'base' },
      { id: 'd5', amount: '3', unit: 'unidades', item: 'Galletas de chocolate tipo Oreo troceadas', group: 'mix-in' },
    ],
    steps: [
      'Licúa la leche, proteína, goma xantana y vainilla durante 20 segundos.',
      'Vierte en el vaso Ninja Creami Deluxe (24 oz) sin pasar de MAX FILL y congela plano 24 horas.',
      'Procesa en modo FULL -> LITE ICE CREAM.',
      'Añade 2 cucharadas de leche en el centro y pulsa RE-SPIN una vez.',
      'Agrega las galletas troceadas y corre el ciclo MIX-IN.',
    ],
    macros: { calories: 385, protein: 36, carbs: 34, fat: 11, sugar: 14 },
    tags: ['Alto en Proteína', 'Bajo en Calorías'],
    rating: 0,
    isFavorite: false,
    notes: 'Modo Demo activo. Configura tu clave gratuita de Google AI Studio en Ajustes para generar recetas personalizadas reales con Gemini.',
    imageUrl: '/images/strawberry-cheesecake.jpg',
    source: 'ai',
    createdAt: now,
    updatedAt: now,
  };
}

export function getDemoDiagnosis(symptom: string): TextureDiagnosis {
  return {
    cause: `El síntoma "${symptom}" suele ocurrir en la Ninja Creami Deluxe cuando la base tiene demasiada agua libre y poca grasa o azúcar (muy común en recetas fitness o con proteína) o cuando el congelador está por debajo de -20 °C.`,
    immediateFix: [
      'Haz un hueco en el centro del vaso hasta la mitad con una cuchara.',
      'Agrega 1 a 2 cucharadas de leche fría (o bebida vegetal) dentro del hueco.',
      'Ejecuta 1 ciclo de RE-SPIN. Si aún se ve seco, repite con 1 cucharada adicional.',
    ],
    nextBatchTips: [
      'Añade 1/4 de cucharadita de goma xantana o 1 cucharada de pudín instantáneo sin azúcar a tu base.',
      'Usa alulosa en lugar de solo eritritol: la alulosa baja el punto de congelación como el azúcar real.',
      'Deja el vaso 5–10 minutos sobre la encimera antes del primer giro si tu congelador es muy frío.',
    ],
    recommendedProgram: 'Lite Ice Cream',
  };
}

export function getDemoMacros(servings: number): MacroEstimateResult {
  const total = { calories: 390, protein: 34, carbs: 36, fat: 11, sugar: 14 };
  return {
    totalPint: total,
    perServing: {
      calories: Math.round(total.calories / servings),
      protein: Math.round(total.protein / servings),
      carbs: Math.round(total.carbs / servings),
      fat: Math.round(total.fat / servings),
      sugar: Math.round(total.sugar / servings),
    },
    servings,
    healthierSwap: 'Sustituye la mitad de la leche entera por leche ultrafiltrada descremada para sumar +12 g de proteína y ahorrar 90 kcal.',
    notes: 'Estimación de demostración. Añade tu clave gratuita de Google Gemini en Ajustes para calcular los macros exactos de tus ingredientes.',
  };
}
