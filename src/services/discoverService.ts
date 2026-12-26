import type { DeluxeProgram, Ingredient, Recipe, RecipeMacros, SpinMode } from '../types/recipe';

export type DiscoverPlatform = 'TikTok' | 'Instagram' | 'Reddit' | 'YouTube' | 'Web';

export interface DiscoveredRecipe {
  id: string;
  title: string;
  subtitle: string;
  program: DeluxeProgram;
  badge: string;
  sourcePlatform: DiscoverPlatform;
  sourceName: string;
  sourceUrl?: string;
  spinMode: SpinMode;
  freezeHours: number;
  respinCount: number;
  respinLiquid?: string;
  servings: number;
  ingredients: Ingredient[];
  steps: string[];
  macros: RecipeMacros;
  tags: string[];
  notes: string;
  imageUrl: string;
  prompt: string;
  discoveredAt: string;
}

export interface DailyDiscoverFeed {
  date: string;
  theme: string;
  updatedAt: string;
  groundedWithWeb: boolean;
  provider: string;
  recipes: DiscoveredRecipe[];
}

const CACHE_KEY = 'creami_daily_discover_v1';
const PROD_API_ORIGIN = 'https://creami-atelier.vercel.app';

function getApiBase(): string {
  if (typeof window === 'undefined') return PROD_API_ORIGIN;
  const { protocol, hostname } = window.location;
  if (
    protocol === 'capacitor:' ||
    protocol === 'file:' ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1'
  ) {
    return PROD_API_ORIGIN;
  }
  return '';
}

export function getTodayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadCachedDailyDiscover(): DailyDiscoverFeed | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DailyDiscoverFeed;
    if (!parsed || !Array.isArray(parsed.recipes) || parsed.recipes.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveCachedDailyDiscover(feed: DailyDiscoverFeed): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(feed));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchDailyDiscover(options?: { forceRefresh?: boolean }): Promise<DailyDiscoverFeed> {
  const today = getTodayLocalDate();
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!forceRefresh) {
    const cached = loadCachedDailyDiscover();
    if (cached && cached.date === today) {
      return cached;
    }
  }

  const base = getApiBase();
  const url = `${base}/api/discover?date=${encodeURIComponent(today)}${forceRefresh ? '&refresh=1' : ''}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(35000),
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Error al cargar descubrimientos (${res.status})`);
  }

  const feed = (await res.json()) as DailyDiscoverFeed;
  if (!feed || !Array.isArray(feed.recipes) || feed.recipes.length === 0) {
    throw new Error('No se encontraron recetas nuevas hoy. Intenta de nuevo.');
  }

  saveCachedDailyDiscover(feed);
  return feed;
}

export function discoveredToRecipe(item: DiscoveredRecipe): Recipe {
  const now = new Date().toISOString();
  return {
    id: `disc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: item.title,
    subtitle: item.subtitle,
    program: item.program,
    spinMode: item.spinMode || 'Full',
    freezeHours: item.freezeHours || 24,
    respinCount: item.respinCount ?? 1,
    respinLiquid: item.respinLiquid,
    servings: item.servings || 2,
    ingredients: item.ingredients.map((ing, idx) => ({
      ...ing,
      id: `ing-${idx}-${Date.now()}`,
    })),
    steps: item.steps,
    macros: item.macros,
    tags: item.tags.length > 0 ? item.tags : [item.badge],
    rating: 0,
    isFavorite: false,
    notes: item.notes,
    imageUrl: item.imageUrl,
    sourceUrl: item.sourceUrl,
    source: 'ai',
    createdAt: now,
    updatedAt: now,
  };
}
