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
  userPrompt: string
): Promise<T> {
  let proxyRes: Response | null = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    proxyRes = await fetch(getGeminiProxyUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: safeModel,
        systemInstruction,
        userPrompt,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('La solicitud tardó demasiado. Intenta de nuevo.');
    }
    throw new Error('Sin conexión a internet. Verifica tu señal e intenta de nuevo.');
  } finally {
    clearTimeout(timer);
  }

  if (proxyRes.ok) {
    const data = (await proxyRes.json()) as { text?: string };
    if (data.text) return parseGeminiJSON<T>(data.text);
  }

  const errBody = await proxyRes.json().catch(() => ({}));
  throw new Error(
    (errBody as { error?: string }).error ||
      `No se pudo conectar con Chef IA (HTTP ${proxyRes.status}). Intenta de nuevo.`
  );
}

async function callGeminiJSON<T>(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userPrompt: string
): Promise<T> {
  const safeModel =
    !model || model === 'gemini-2.5-flash' || model === 'gemini-2.0-flash'
      ? 'gemini-3.5-flash-lite'
      : model;

  // By default, route through our shared Vercel /api/gemini endpoint so NO user needs an API key
  if (!apiKey.trim()) {
    return callSharedGeminiProxy<T>(safeModel, systemInstruction, userPrompt);
  }

  const modelsToTry = Array.from(
    new Set([safeModel, 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'])
  );

  const sendDirect = (currentModel: string, withThinking: boolean) => {
    const generationConfig: Record<string, unknown> = {
      temperature: 0.7,
      maxOutputTokens: 1600,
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
    });
  };

  for (const currentModel of modelsToTry) {
    let response = await sendDirect(currentModel, true);

    // Some models reject thinkingConfig with HTTP 400; retry cleanly without it
    if (response.status === 400) {
      response = await sendDirect(currentModel, false);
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
  return callSharedGeminiProxy<T>(safeModel, systemInstruction, userPrompt);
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
  "macros": { "calories": 380, "protein": 35, "carbs": 30, "fat": 9, "sugar": 12 },
  "tags": ["Alto en Proteína", "Sin Azúcar"],
  "notes": "Consejo de experto específico para Ninja Creami Deluxe 24 oz",
  "imageQuery": "2-3 word English search query for this exact ice cream flavor (e.g. pistachio gelato, mango sorbet, chocolate fudge)"
}
Reglas críticas de Ninja Creami Deluxe (NC501):
- El vaso Deluxe tiene capacidad de 24 oz (710 ml) hasta MAX FILL. Escala todos los ingredientes para ~600-680 ml de mezcla líquida total.
- Para programas bebibles (Creamiccino, Slushi, Frozen Drink), indica llenar solo hasta DRINKABLE FREEZE FILL antes de congelar y añadir líquido extra hasta DRINKABLE POUR-IN antes de procesar.
- Incluye estabilizantes naturales (goma xantana 1/4 cdta, pudín sin azúcar, queso crema, leche en polvo o goma guar) en recetas bajas en grasa/azúcar para evitar cristales de hielo.
- Los macros deben ser el TOTAL aproximado del vaso completo de 24 oz.
`;

async function normalizeGeneratedRecipe(raw: Record<string, unknown>): Promise<Recipe> {
  const now = new Date().toISOString();
  const program = DELUXE_PROGRAMS.includes(raw.program as DeluxeProgram)
    ? (raw.program as DeluxeProgram)
    : 'Lite Ice Cream';
  const title = String(raw.title || 'Receta Ninja Creami Deluxe');
  const rawIngredients = Array.isArray(raw.ingredients) ? raw.ingredients : [];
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

export interface GenerateRecipeOptions {
  prompt: string;
  program?: DeluxeProgram | 'Auto';
  complexity?: RecipeComplexity;
  dietaryGoals: string[];
  maxCalories?: string;
  minProtein?: string;
}

function getComplexityInstruction(complexity: RecipeComplexity = 'simple'): string {
  if (complexity === 'simple') {
    return [
      'NIVEL DE COMPLEJIDAD: BÁSICO / FÁCIL (MUY IMPORTANTE):',
      '- Usa SOLO entre 3 y 5 ingredientes comunes de cualquier supermercado (ej. leche, yogurt, fruta, proteína, cacao, vainilla, miel/endulzante).',
      '- PROHIBIDO usar ingredientes raros o difíciles de conseguir (nada de goma xantana, goma guar, inulina, dextrosa, leche en polvo, yemas temperadas ni cocción al fuego).',
      '- Máximo 3 o 4 pasos súper cortos y directos (mezclar, congelar 24h, procesar).',
    ].join('\n');
  }
  if (complexity === 'gourmet') {
    return [
      'NIVEL DE COMPLEJIDAD: GOURMET / HELADERÍA ARTESANAL:',
      '- Puedes usar técnicas de heladería (infusiones, pastas puras de frutos secos, leche en polvo, estabilizantes precisos, salsas/remolinos o cocción suave si mejora la textura).',
      '- Incluye detalles de temperatura, emulsión y mix-ins artesanales para un resultado de heladería.',
    ].join('\n');
  }
  return [
    'NIVEL DE COMPLEJIDAD: INTERMEDIO / CASERO:',
    '- Usa entre 5 y 7 ingredientes accesibles (puedes incluir pudín instantáneo o queso crema para más cremosidad y 1 o 2 mix-ins).',
    '- Sin cocción complicada, preparación rápida en licuadora en 4 o 5 pasos claros.',
  ].join('\n');
}

export async function generateDeluxeRecipe(
  apiKey: string,
  model: string,
  options: GenerateRecipeOptions
): Promise<Recipe> {
  const complexityRule = getComplexityInstruction(options.complexity || 'simple');
  const system = `Eres un maestro heladero especializado en la máquina Ninja Creami Deluxe (vasos de 24 oz / 710 ml). Hablas español natural y preciso. Respeta estrictamente el nivel de complejidad solicitado.\n${complexityRule}\n${RECIPE_JSON_SCHEMA_NOTE}`;
  const userPrompt = [
    `Solicitud del usuario: ${options.prompt}`,
    options.program && options.program !== 'Auto' ? `Programa preferido: ${options.program}` : 'Elige el mejor programa Deluxe.',
    options.dietaryGoals.length > 0 ? `Objetivos/Preferencias: ${options.dietaryGoals.join(', ')}` : '',
    options.maxCalories ? `Calorías máximas objetivo (todo el vaso): ${options.maxCalories} kcal` : '',
    options.minProtein ? `Proteína mínima objetivo (todo el vaso): ${options.minProtein} g` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const raw = await callGeminiJSON<Record<string, unknown>>(apiKey, model, system, userPrompt);
  return normalizeGeneratedRecipe(raw);
}

export type RandomRecipeStyle =
  | 'any'
  | 'ice-cream'
  | 'healthy'
  | 'sorbet'
  | 'fruity'
  | 'gelato'
  | 'chocolate'
  | 'coffee'
  | 'frozen-yogurt'
  | 'slushi';

export const RANDOM_RECIPE_STYLES: Array<{
  value: RandomRecipeStyle;
  label: string;
  programHint: string;
  promptHint: string;
}> = [
  {
    value: 'any',
    label: 'Cualquiera',
    programHint: 'Elige libremente el mejor programa Deluxe.',
    promptHint: 'Sorpréndeme con un sabor creativo, delicioso y original para Ninja Creami Deluxe.',
  },
  {
    value: 'ice-cream',
    label: 'Ice Cream',
    programHint: 'Usa el programa Ice Cream.',
    promptHint: 'Un helado cremoso estilo heladería clásica con sabor irresistible y textura súper suave.',
  },
  {
    value: 'healthy',
    label: 'Saludable / Proteico',
    programHint: 'Usa Lite Ice Cream o Frozen Yogurt.',
    promptHint: 'Un helado saludable alto en proteína (30g+), bajo en calorías y sin azúcar añadida, pero ultra cremoso.',
  },
  {
    value: 'sorbet',
    label: 'Sorbete',
    programHint: 'Usa el programa Sorbet.',
    promptHint: 'Un sorbete 100% frutal, vibrante y refrescante (sin lácteos) con fruta natural.',
  },
  {
    value: 'fruity',
    label: 'Frutal',
    programHint: 'Usa Sorbet, Lite Ice Cream, Frozen Yogurt o Ice Cream según convenga.',
    promptHint: 'Una receta protagonista de fruta fresca o tropical (combinación de frutas o fruta con crema/yogurt).',
  },
  {
    value: 'gelato',
    label: 'Gelato',
    programHint: 'Usa el programa Gelato.',
    promptHint: 'Un gelato italiano denso, sedoso y lleno de sabor auténtico.',
  },
  {
    value: 'chocolate',
    label: 'Chocolate / Dulce',
    programHint: 'Usa Ice Cream, Lite Ice Cream o Gelato.',
    promptHint: 'Un helado indulgente con chocolate, galletas, caramelo, mantequilla de maní o brownie.',
  },
  {
    value: 'coffee',
    label: 'Café / Matcha',
    programHint: 'Usa Creamiccino, Gelato o Ice Cream.',
    promptHint: 'Una receta inspirada en cafetería (espresso, latte, mocha, chai, matcha o tiramisú).',
  },
  {
    value: 'frozen-yogurt',
    label: 'Frozen Yogurt',
    programHint: 'Usa el programa Frozen Yogurt.',
    promptHint: 'Un yogurt helado cremoso y ligero con toque ácido equilibrado y toppings deliciosos.',
  },
  {
    value: 'slushi',
    label: 'Slushi / Bebible',
    programHint: 'Usa Slushi, Frozen Drink o Italian Ice.',
    promptHint: 'Una bebida helada refrescante tipo Slushi, frappé o raspado italiano para el vaso Deluxe.',
  },
];

const RANDOM_FLAVOR_POOLS: Record<RandomRecipeStyle, string[]> = {
  sorbet: [
    'Sandía fresca con limón y hojas de menta',
    'Frambuesa ácida con ralladura de lima',
    'Durazno dulce con un toque de vainilla o miel',
    'Fresa madura con albahaca fresca y limón',
    'Mango Ataulfo con lima y pizca de sal (estilo tropical)',
    'Mora azul (arándanos) con jugo de limón amarillo',
    'Kiwi fresco con manzana verde y lima',
    'Guayaba rosada cremosa con toque de limón',
    'Cereza negra intensa con pizca de cacao',
    'Melón cantalupo dulce con jugo de lima',
    'Naranja dulce con toque ligero de jengibre',
    'Uva morada refrescante con limón',
    'Mandarina fresca con ralladura cítrica',
    'Piña asada con menta fresca',
    'Papaya dulce con lima y coco ligero',
    'Maracuyá con mango maduro',
  ],
  fruity: [
    'Fresas con crema estilo clásico',
    'Durazno con crema y galleta de vainilla',
    'Plátano caramelizado con dulce de leche',
    'Mango con yogurt griego y coco rallado',
    'Arándanos con cheesecake (blueberry cheesecake)',
    'Frambuesa con chocolate blanco en trocitos',
    'Pay de limón (key lime pie) con galleta molida',
    'Cereza con chispas de chocolate (cherry garcia)',
    'Coco cremoso con trozos de piña (piña colada)',
    'Guayaba con queso crema (estilo pastelito de guayaba)',
    'Manzana con canela estilo pie de manzana',
    'Fresa con mantequilla de maní (PB&J)',
    'Maracuyá cremoso con leche condensada ligera',
    'Mora azul con limón y yogurt cremoso',
    'Plátano con chispas de chocolate (chunky monkey)',
    'Naranja cremosa estilo creamsicle de vainilla',
  ],
  healthy: [
    'Vainilla proteica con fresas frescas',
    'Chocolate proteico con mantequilla de maní (PB2)',
    'Cookies & Cream fitness alto en proteína',
    'Cheesecake de frutos rojos sin azúcar',
    'Café frío proteico (iced latte) cremoso',
    'Plátano con canela y avena proteica',
    'Matcha latte proteico bajo en calorías',
    'Pay de limón proteico con yogurt griego',
    'Menta con chispas de cacao sin azúcar',
    'Caramelo salado proteico con vainilla',
    'Chocolate blanco con frambuesa fitness',
    'Churro proteico de vainilla y canela',
    'Tiramisú proteico con café espresso',
    'Brownie fudge proteico bajo en calorías',
  ],
  'ice-cream': [
    'Vainilla de Madagascar con galletas Oreo',
    'Mantequilla de maní con caramelo y chocolate (estilo Snickers)',
    'Masa de galleta con chispas de chocolate (cookie dough)',
    'Caramelo salado cremoso con nueces pecanas',
    'Tres leches con canela y vainilla',
    'Churro con dulce de leche',
    'Menta fresca con trozos de chocolate oscuro',
    'Avellana cremosa estilo Ferrero / Nutella',
    'Galleta Biscoff (speculoos) con remolino cremoso',
    'Cheesecake de fresa clásico',
    'Pastel de cumpleaños (birthday cake) con chispas',
    'Ron con pasas o vainilla con nuez caramelizada',
    'Chocolate doble fudge con brownie',
    'Coco tostado con almendras y chocolate',
  ],
  gelato: [
    'Pistacho siciliano tostado',
    'Stracciatella (nata fresca con hilos de chocolate crujiente)',
    'Avellana italiana (nocciola)',
    'Tiramisú artesanal con mascarpone y espresso',
    'Fior di latte con mermelada de cereza amarena',
    'Chocolate oscuro intenso (cioccolato fondente)',
    'Gianduja (chocolate con pasta de avellana)',
    'Limón cremoso de Amalfi',
    'Almendras tostadas con miel y vainilla',
    'Café espresso italiano cremoso',
    'Matcha ceremonial suave',
    'Frambuesa cremosa con mascarpone',
  ],
  chocolate: [
    'Chocolate doble fudge con trozos de brownie',
    'Snickers (chocolate, maní tostado y caramelo)',
    'Nutella cremosa con avellanas',
    'Oreo Cookies & Cream de chocolate',
    'Reese’s (chocolate con crema de maní)',
    'S’mores (chocolate, malvavisco y galleta graham)',
    'Chocolate mexicano con canela',
    'Menta con chispas de chocolate amargo',
    'Chocolate blanco con galleta Oreo',
    'Rocky Road (chocolate, almendras y malvaviscos)',
    'Mocha fudge de chocolate y café',
    'Chocolate con frambuesa y cacao nibs',
  ],
  coffee: [
    'Caramel Macchiato helado',
    'Creamiccino de Mocha y chocolate',
    'Matcha Latte cremoso con vainilla',
    'Tiramisú espresso con cacao',
    'Chai Latte especiado con canela',
    'Affogato cremoso de vainilla y espresso',
    'Café de olla con canela y piloncillo',
    'Dirty Chai (chai con shot de espresso)',
    'Latte de avellana helado',
    'Cold Brew proteico con caramelo',
    'Cappuccino de galleta Biscoff',
    'Matcha con fresa (strawberry matcha)',
  ],
  'frozen-yogurt': [
    'Yogurt natural estilo heladería con frutos rojos',
    'Yogurt griego con miel y nueces caramelizadas',
    'Yogurt de mango con maracuyá',
    'Yogurt de fresa con granola crujiente',
    'Yogurt de durazno con vainilla',
    'Yogurt de mora azul con limón',
    'Yogurt de coco con piña fresca',
    'Yogurt de cereza con chocolate oscuro',
    'Yogurt de pay de limón con galleta',
    'Yogurt de plátano con crema de maní',
  ],
  slushi: [
    'Limonada frozen de fresa y menta',
    'Slushi de mango con lima (estilo mangonada sin picante o con tajín)',
    'Piña colada frozen refrescante',
    'Slushi de sandía y limón',
    'Frappé helado de café y caramelo',
    'Italian Ice de limón amarillo clásico',
    'Slushi de mora azul y frambuesa (blue raspberry)',
    'Mojito virgen frozen de lima y hierbabuena',
    'Slushi de durazno con té helado',
    'Frozen drink de maracuyá y naranja',
  ],
  any: [
    'Pistacho cremoso con chocolate blanco',
    'Cheesecake de fresa con galleta',
    'Snickers de caramelo, maní y chocolate',
    'Sorbete de sandía y menta fresca',
    'Matcha latte cremoso',
    'Pay de limón (key lime pie)',
    'Cookies & Cream proteico',
    'Durazno con crema y vainilla',
    'Tiramisú de café espresso',
    'Galleta Biscoff caramelizada',
    'Frambuesa con yogurt griego y cacao',
    'Churro con dulce de leche',
    'Mango cremoso con coco tostado',
    'Menta con chispas de chocolate',
    'Avellana estilo Nutella',
    'Arándanos con cheesecake',
  ],
};

// Track recently rolled flavor indices per style in memory so consecutive clicks never repeat
const usedFlavorHistory: Record<string, number[]> = {};

function pickFreshFlavorPrompt(style: RandomRecipeStyle): string {
  const pool = RANDOM_FLAVOR_POOLS[style] || RANDOM_FLAVOR_POOLS.any;
  const used = usedFlavorHistory[style] || [];
  let available = pool.map((_, idx) => idx).filter((idx) => !used.includes(idx));

  if (available.length === 0) {
    // Cycled through all flavors in this style: reset history except the very last one
    const lastUsed = used[used.length - 1];
    usedFlavorHistory[style] = lastUsed !== undefined ? [lastUsed] : [];
    available = pool.map((_, idx) => idx).filter((idx) => idx !== lastUsed);
  }

  const chosenIdx = available[Math.floor(Math.random() * available.length)];
  usedFlavorHistory[style] = [...(usedFlavorHistory[style] || []), chosenIdx];
  return pool[chosenIdx];
}

export interface RandomRecipeOptions {
  style: RandomRecipeStyle;
  complexity?: RecipeComplexity;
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
  const chosenFlavor = pickFreshFlavorPrompt(options.style);
  const complexityRule = getComplexityInstruction(options.complexity || 'simple');
  const avoidList = (options.excludeTitles || []).slice(0, 20);

  const system = `Eres un maestro heladero creativo especializado en la Ninja Creami Deluxe (24 oz / 710 ml). Hablas español natural y preciso.
Tu misión es crear UNA receta deliciosa centrada OBLIGATORIAMENTE en el sabor protagonista indicado, encajando con el estilo elegido y respetando estrictamente el nivel de complejidad.
${complexityRule}
${RECIPE_JSON_SCHEMA_NOTE}`;

  const userPrompt = [
    `Estilo elegido: ${styleInfo.label}`,
    `SABOR PROTAGONISTA OBLIGATORIO: ${chosenFlavor}`,
    `Dirección del estilo: ${styleInfo.promptHint}`,
    styleInfo.programHint,
    options.maxCalories ? `Calorías máximas objetivo (todo el vaso): ${options.maxCalories} kcal` : '',
    options.minProtein ? `Proteína mínima objetivo (todo el vaso): ${options.minProtein} g` : '',
    avoidList.length > 0
      ? `NO repitas ninguna de estas recetas ya generadas o guardadas: ${avoidList.join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const raw = await callGeminiJSON<Record<string, unknown>>(apiKey, model, system, userPrompt);
  return normalizeGeneratedRecipe(raw);
}

export async function adaptRecipeToDeluxe(
  apiKey: string,
  model: string,
  rawRecipeText: string,
  complexity: RecipeComplexity = 'simple'
): Promise<Recipe> {
  const complexityRule = getComplexityInstruction(complexity);
  const system = `Eres un experto en adaptar recetas tradicionales de helado o recetas de Ninja Creami estándar (16 oz) a la Ninja Creami Deluxe (24 oz / 710 ml). Mantienes el sabor original, escalas las cantidades para el vaso de 24 oz (1.5x si venía de 16 oz), eliges el programa Deluxe correcto y ajustas la preparación al nivel de complejidad elegido.\n${complexityRule}\n${RECIPE_JSON_SCHEMA_NOTE}`;
  const userPrompt = `Adapta la siguiente receta a un vaso Ninja Creami Deluxe de 24 oz (710 ml) y explica en "notes" qué ajustes hiciste:\n\n${rawRecipeText}`;

  const raw = await callGeminiJSON<Record<string, unknown>>(apiKey, model, system, userPrompt);
  return normalizeGeneratedRecipe(raw);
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
  return callGeminiJSON<TextureDiagnosis>(apiKey, model, system, userPrompt);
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
  return callGeminiJSON<MacroEstimateResult>(apiKey, model, system, userPrompt);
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
