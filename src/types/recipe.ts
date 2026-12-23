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
  sourceUrl?: string;
  source: 'curated' | 'user' | 'ai' | 'tiktok';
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

export const DELUXE_PROGRAM_DESCRIPTIONS: Record<DeluxeProgram, string> = {
  'Lite Ice Cream': 'Cremoso y ligero · bajo en grasa, sin azúcar o proteico',
  'Ice Cream': 'Helado clásico de heladería · rico y muy cremoso',
  Gelato: 'Denso, sedoso e intenso · estilo italiano',
  Sorbet: '100% frutal o ligero · refrescante y sin lácteos',
  'Frozen Yogurt': 'Yogurt helado suave con toque ácido equilibrado',
  Creamiccino: 'Bebible cremoso tipo frappé de cafetería',
  Slushi: 'Granizado helado bebible y súper refrescante',
  'Italian Ice': 'Raspado fino, suave y ligero sin lácteos',
  'Frozen Drink': 'Bebida frozen helada y espumosa',
  Milkshake: 'Batido espeso y cremoso listo para tomar',
};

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
  { label: 'Vainilla', url: '/images/vanilla-bean.jpg' },
  { label: 'Cookies & Cream', url: '/images/cookies-cream.jpg' },
  { label: 'Chocolate Fudge', url: '/images/chocolate-protein.jpg' },
  { label: 'Cheesecake Fresa', url: '/images/strawberry-cheesecake.jpg' },
  { label: 'Pistacho Gelato', url: '/images/pistachio-gelato.jpg' },
  { label: 'Matcha Gelato', url: '/images/matcha-gelato.jpg' },
  { label: 'Maní y Caramelo', url: '/images/peanut-butter-caramel.jpg' },
  { label: 'Tiramisú', url: '/images/tiramisu-gelato.jpg' },
  { label: 'Menta Chocolate', url: '/images/mint-choc-chip.jpg' },
  { label: 'Sorbete Mango', url: '/images/mango-sorbet.jpg' },
  { label: 'Frutos Rojos', url: '/images/berries-sorbet.jpg' },
  { label: 'Piña y Limón', url: '/images/lemon-pineapple.jpg' },
  { label: 'Creamiccino Café', url: '/images/creamiccino-coffee.jpg' },
];
