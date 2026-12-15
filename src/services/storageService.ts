import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import type { AppSettings, Recipe } from '../types/recipe';
import { STARTER_RECIPES } from '../data/starterRecipes';

const RECIPES_KEY = 'creami_atelier_recipes_v1';
const SETTINGS_KEY = 'creami_atelier_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: import.meta.env.VITE_GEMINI_API_KEY || '',
  geminiModel: 'gemini-3.8-flash',
  firebaseProjectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  firebaseApiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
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

/* Firebase Firestore Cloud Sync (Plan Spark 100% Gratis) */
let cachedFirebase: {
  projectId: string;
  apiKey: string;
  app: FirebaseApp;
  db: Firestore;
} | null = null;

function sanitizeSyncCode(code: string): string {
  const cleaned = code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return cleaned || 'mi-cocina-creami';
}

function getFirestoreDb(settings: AppSettings): Firestore | null {
  const projectId = settings.firebaseProjectId.trim();
  const apiKey = settings.firebaseApiKey.trim();
  if (!projectId || !apiKey) return null;

  if (cachedFirebase && cachedFirebase.projectId === projectId && cachedFirebase.apiKey === apiKey) {
    return cachedFirebase.db;
  }

  if (cachedFirebase) {
    deleteApp(cachedFirebase.app).catch(() => {});
    cachedFirebase = null;
  }

  const app = initializeApp({ apiKey, projectId }, `creami-${projectId}-${Date.now()}`);
  const db = getFirestore(app);
  cachedFirebase = { projectId, apiKey, app, db };
  return db;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

export function isCloudConfigured(settings: AppSettings): boolean {
  return Boolean(settings.firebaseProjectId.trim() && settings.firebaseApiKey.trim());
}

export async function pushRecipeToCloud(recipe: Recipe, settings: AppSettings): Promise<void> {
  const db = getFirestoreDb(settings);
  if (!db) return;
  const kitchen = sanitizeSyncCode(settings.syncCode);
  const ref = doc(db, 'kitchens', kitchen, 'recipes', recipe.id);
  await setDoc(ref, stripUndefined(recipe as unknown as Record<string, unknown>), { merge: true });
}

export async function deleteRecipeFromCloud(recipeId: string, settings: AppSettings): Promise<void> {
  const db = getFirestoreDb(settings);
  if (!db) return;
  const kitchen = sanitizeSyncCode(settings.syncCode);
  const ref = doc(db, 'kitchens', kitchen, 'recipes', recipeId);
  await deleteDoc(ref);
}

export async function syncAllWithCloud(
  localRecipes: Recipe[],
  settings: AppSettings
): Promise<{ merged: Recipe[]; pushed: number; pulled: number }> {
  const db = getFirestoreDb(settings);
  if (!db) {
    throw new Error('Configura tu Project ID y API Key de Firebase en Ajustes primero.');
  }

  const kitchen = sanitizeSyncCode(settings.syncCode);
  const colRef = collection(db, 'kitchens', kitchen, 'recipes');
  const snapshot = await getDocs(colRef);

  const remoteMap = new Map<string, Recipe>();
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() as Recipe;
    if (data && data.title) {
      remoteMap.set(docSnap.id, { ...data, id: docSnap.id });
    }
  });

  const localMap = new Map<string, Recipe>(localRecipes.map((r) => [r.id, r]));
  const mergedMap = new Map<string, Recipe>();
  const toPush: Recipe[] = [];
  let pulled = 0;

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
      const localTime = new Date(local.updatedAt || 0).getTime();
      const remoteTime = new Date(remote.updatedAt || 0).getTime();
      if (localTime >= remoteTime) {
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
    await Promise.all(
      toPush.map((r) =>
        setDoc(
          doc(db, 'kitchens', kitchen, 'recipes', r.id),
          stripUndefined(r as unknown as Record<string, unknown>),
          { merge: true }
        )
      )
    );
  }

  const merged = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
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
