import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppSettings, Recipe } from '../types/recipe';
import { STARTER_RECIPES } from '../data/starterRecipes';

const RECIPES_KEY = 'creami_atelier_recipes_v1';
const SETTINGS_KEY = 'creami_atelier_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: import.meta.env.VITE_GEMINI_API_KEY || '',
  geminiModel: 'gemini-3.8-flash',
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  syncCode: 'mi-cocina-creami',
  autoSync: true,
};

const RETIRED_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash']);

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const merged = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as AppSettings;
    if (!merged.geminiModel || RETIRED_MODELS.has(merged.geminiModel)) {
      merged.geminiModel = 'gemini-3.8-flash';
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadLocalRecipes(): Recipe[] {
  try {
    const raw = localStorage.getItem(RECIPES_KEY);
    if (!raw) {
      localStorage.setItem(RECIPES_KEY, JSON.stringify(STARTER_RECIPES));
      return STARTER_RECIPES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : STARTER_RECIPES;
  } catch {
    return STARTER_RECIPES;
  }
}

export function saveLocalRecipes(recipes: Recipe[]): void {
  localStorage.setItem(RECIPES_KEY, JSON.stringify(recipes));
}

/* Supabase Cloud Sync */
let cachedClient: { url: string; key: string; client: SupabaseClient } | null = null;

function getSupabaseClient(settings: AppSettings): SupabaseClient | null {
  const url = settings.supabaseUrl.trim();
  const key = settings.supabaseAnonKey.trim();
  if (!url || !key) return null;

  if (cachedClient && cachedClient.url === url && cachedClient.key === key) {
    return cachedClient.client;
  }

  const client = createClient(url, key);
  cachedClient = { url, key, client };
  return client;
}

interface SupabaseRecipeRow {
  id: string;
  sync_code: string;
  title: string;
  subtitle: string | null;
  program: Recipe['program'];
  spin_mode: Recipe['spinMode'];
  freeze_hours: number;
  respin_count: number;
  respin_liquid: string | null;
  servings: number;
  ingredients: Recipe['ingredients'];
  steps: string[];
  macros: Recipe['macros'];
  tags: string[];
  rating: number;
  is_favorite: boolean;
  notes: string | null;
  image_url: string | null;
  source: Recipe['source'];
  created_at: string;
  updated_at: string;
}

function toRow(recipe: Recipe, syncCode: string): SupabaseRecipeRow {
  return {
    id: recipe.id,
    sync_code: syncCode || 'default',
    title: recipe.title,
    subtitle: recipe.subtitle || null,
    program: recipe.program,
    spin_mode: recipe.spinMode,
    freeze_hours: recipe.freezeHours,
    respin_count: recipe.respinCount,
    respin_liquid: recipe.respinLiquid || null,
    servings: recipe.servings,
    ingredients: recipe.ingredients,
    steps: recipe.steps,
    macros: recipe.macros,
    tags: recipe.tags,
    rating: recipe.rating,
    is_favorite: recipe.isFavorite,
    notes: recipe.notes || null,
    image_url: recipe.imageUrl || null,
    source: recipe.source,
    created_at: recipe.createdAt,
    updated_at: recipe.updatedAt,
  };
}

function fromRow(row: SupabaseRecipeRow): Recipe {
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle || '',
    program: row.program,
    spinMode: row.spin_mode || 'Full',
    freezeHours: row.freeze_hours || 24,
    respinCount: row.respin_count ?? 1,
    respinLiquid: row.respin_liquid || undefined,
    servings: row.servings || 2,
    ingredients: Array.isArray(row.ingredients) ? row.ingredients : [],
    steps: Array.isArray(row.steps) ? row.steps : [],
    macros: row.macros || { calories: 0, protein: 0, carbs: 0, fat: 0, sugar: 0 },
    tags: Array.isArray(row.tags) ? row.tags : [],
    rating: row.rating || 0,
    isFavorite: Boolean(row.is_favorite),
    notes: row.notes || undefined,
    imageUrl: row.image_url || undefined,
    source: row.source || 'user',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function isCloudConfigured(settings: AppSettings): boolean {
  return Boolean(settings.supabaseUrl.trim() && settings.supabaseAnonKey.trim());
}

export async function pushRecipeToCloud(recipe: Recipe, settings: AppSettings): Promise<void> {
  const client = getSupabaseClient(settings);
  if (!client) return;
  const { error } = await client
    .from('creami_recipes')
    .upsert(toRow(recipe, settings.syncCode), { onConflict: 'id' });
  if (error) throw new Error(error.message);
}

export async function deleteRecipeFromCloud(recipeId: string, settings: AppSettings): Promise<void> {
  const client = getSupabaseClient(settings);
  if (!client) return;
  const { error } = await client
    .from('creami_recipes')
    .delete()
    .eq('id', recipeId)
    .eq('sync_code', settings.syncCode || 'default');
  if (error) throw new Error(error.message);
}

export async function syncAllWithCloud(
  localRecipes: Recipe[],
  settings: AppSettings
): Promise<{ merged: Recipe[]; pushed: number; pulled: number }> {
  const client = getSupabaseClient(settings);
  if (!client) {
    throw new Error('Configura tu URL y Anon Key de Supabase en Ajustes primero.');
  }

  const syncCode = settings.syncCode.trim() || 'default';
  const { data, error } = await client
    .from('creami_recipes')
    .select('*')
    .eq('sync_code', syncCode);

  if (error) throw new Error(error.message);

  const remoteRows = (data || []) as SupabaseRecipeRow[];
  const remoteMap = new Map<string, Recipe>(remoteRows.map((r) => [r.id, fromRow(r)]));
  const localMap = new Map<string, Recipe>(localRecipes.map((r) => [r.id, r]));

  const mergedMap = new Map<string, Recipe>();
  const toPush: Recipe[] = [];
  let pulled = 0;

  // Merge by latest updatedAt
  const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);
  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);
    if (local && !remote) {
      mergedMap.set(id, local);
      toPush.push(local);
    } else if (!local && remote) {
      mergedMap.set(id, remote);
      pulled++;
    } else if (local && remote) {
      if (new Date(local.updatedAt).getTime() >= new Date(remote.updatedAt).getTime()) {
        mergedMap.set(id, local);
        if (local.updatedAt !== remote.updatedAt) {
          toPush.push(local);
        }
      } else {
        mergedMap.set(id, remote);
        pulled++;
      }
    }
  }

  if (toPush.length > 0) {
    const { error: upsertErr } = await client
      .from('creami_recipes')
      .upsert(
        toPush.map((r) => toRow(r, syncCode)),
        { onConflict: 'id' }
      );
    if (upsertErr) throw new Error(upsertErr.message);
  }

  const merged = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  saveLocalRecipes(merged);
  return { merged, pushed: toPush.length, pulled };
}

export function exportRecipesJSON(recipes: Recipe[]): void {
  const blob = new Blob([JSON.stringify(recipes, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `creami-atelier-recetas-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
