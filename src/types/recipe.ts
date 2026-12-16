export type DeluxeProgram =
  | 'Ice Cream'
  | 'Lite Ice Cream'
  | 'Gelato'
  | 'Sorbet'
  | 'Frozen Yogurt'
  | 'Creamiccino'
  | 'Slushi'
  | 'Italian Ice'
  | 'Frozen Drink'
  | 'Milkshake';

export type SpinMode = 'Full' | 'Top' | 'Bottom';

export type RecipeComplexity = 'simple' | 'intermediate' | 'gourmet';

export interface Ingredient {
  id: string;
  amount: string;
  unit: string;
  item: string;
  group: 'base' | 'mix-in' | 'respin';
}

export interface RecipeMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  sugar: number;
}

export interface Recipe {
  id: string;
  title: string;
  subtitle: string;
  program: DeluxeProgram;
  spinMode: SpinMode;
  freezeHours: number;
  respinCount: number;
  respinLiquid?: string;
  servings: number;
  ingredients: Ingredient[];
  steps: string[];
  macros: RecipeMacros; // Total for the full 24 oz Deluxe pint
  tags: string[];
  rating: number;
  isFavorite: boolean;
  notes?: string;
  imageUrl?: string;
  source: 'curated' | 'user' | 'ai';
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  geminiApiKey: string;
  geminiModel: string;
  firebaseProjectId: string;
  firebaseApiKey: string;
  syncCode: string;
  autoSync: boolean;
}

export interface TextureDiagnosis {
  cause: string;
  immediateFix: string[];
  nextBatchTips: string[];
  recommendedProgram?: DeluxeProgram;
}

export interface MacroEstimateResult {
  totalPint: RecipeMacros;
  perServing: RecipeMacros;
  servings: number;
  healthierSwap: string;
  notes: string;
}

export const DELUXE_PROGRAMS: DeluxeProgram[] = [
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

export const DIETARY_TAGS = [
  'Alto en Proteína',
  'Sin Azúcar',
  'Bajo en Calorías',
  'Clásico',
  'Vegano',
  'Sin Lactosa',
  'Café',
  'Frutal',
];

export const PRESET_IMAGES = [
  { label: 'Pistacho Gelato', url: '/images/pistachio-gelato.jpg' },
  { label: 'Sorbete de Mango', url: '/images/mango-sorbet.jpg' },
  { label: 'Chocolate Proteico', url: '/images/chocolate-protein.jpg' },
  { label: 'Cheesecake de Fresa', url: '/images/strawberry-cheesecake.jpg' },
  { label: 'Creamiccino Café', url: '/images/creamiccino-coffee.jpg' },
];
