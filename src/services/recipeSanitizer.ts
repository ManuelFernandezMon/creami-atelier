import type { Recipe } from '../types/recipe';
import { DELUXE_PROGRAMS } from '../types/recipe';

const text = (v: unknown, fallback = '') =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : fallback;
const num = (v: unknown, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Turns untrusted data (imported file, localStorage, cloud) into a complete Recipe,
 * so a missing field can never crash the UI. Returns null if it is not a recipe.
 */
export function sanitizeRecipe(input: unknown): Recipe | null {
  const r = obj(input);
  const id = text(r.id).trim();
  const title = text(r.title).trim();
  if (!id || id.includes('/') || !title) return null;

  const macros = obj(r.macros);
  const now = new Date(0).toISOString();

  return {
    ...(r as Partial<Recipe>),
    id,
    title,
    subtitle: text(r.subtitle),
    program: DELUXE_PROGRAMS.find((p) => p === r.program) || 'Lite Ice Cream',
    spinMode: r.spinMode === 'Top' || r.spinMode === 'Bottom' ? r.spinMode : 'Full',
    freezeHours: num(r.freezeHours, 24),
    respinCount: num(r.respinCount, 1),
    servings: Math.max(1, num(r.servings, 2)),
    ingredients: list(r.ingredients).map((raw, i) => {
      const ing = obj(raw);
      return {
        id: text(ing.id) || `${id}-ing-${i}`,
        amount: text(ing.amount),
        unit: text(ing.unit),
        item: text(ing.item),
        group: ing.group === 'mix-in' || ing.group === 'respin' ? ing.group : 'base',
      };
    }),
    steps: list(r.steps).map((s) => text(s)).filter(Boolean),
    macros: {
      calories: num(macros.calories),
      protein: num(macros.protein),
      carbs: num(macros.carbs),
      fat: num(macros.fat),
      sugar: num(macros.sugar),
    },
    tags: list(r.tags).map((t) => text(t)).filter(Boolean),
    rating: num(r.rating),
    isFavorite: Boolean(r.isFavorite),
    imageUrl: typeof r.imageUrl === 'string' ? r.imageUrl : undefined,
    notes: typeof r.notes === 'string' ? r.notes : undefined,
    sourceUrl:
      typeof r.sourceUrl === 'string' && /^https?:\/\//i.test(r.sourceUrl) ? r.sourceUrl : undefined,
    createdAt: text(r.createdAt) || now,
    updatedAt: text(r.updatedAt) || now,
  } as Recipe;
}

export function sanitizeRecipes(input: unknown): Recipe[] {
  return list(input)
    .map(sanitizeRecipe)
    .filter((r): r is Recipe => r !== null);
}
