import { registerPlugin } from '@capacitor/core';
import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import type { AppSettings, Recipe } from '../types/recipe';
import { STARTER_RECIPES } from '../data/starterRecipes';
import { isNativeAndroid } from './updateService';
import { sanitizeRecipe, sanitizeRecipes } from './recipeSanitizer';

interface GoogleAuthNativePlugin {
  signIn(options: { clientId: string }): Promise<{
    idToken: string;
    email?: string;
    displayName?: string;
  }>;
}

const GoogleAuthNative = registerPlugin<GoogleAuthNativePlugin>('GoogleAuth');

const RECIPES_KEY = 'creami_atelier_recipes_v1';
const SETTINGS_KEY = 'creami_atelier_settings_v1';
const OWNER_KEY = 'creami_atelier_owner_v1';
const DELETED_KEY = 'creami_atelier_deleted_v1';

/** recipeId -> ISO date of deletion */
type Tombstones = Record<string, string>;

/** localStorage writes throw when the quota is full; report it instead of crashing. */
function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export interface CloudUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}

// Public Firebase Web client config for creami-app (secured by Firestore per-user rules)
const DEFAULT_FIREBASE_PROJECT_ID =
  import.meta.env.VITE_FIREBASE_PROJECT_ID || 'creami-app';
const DEFAULT_FIREBASE_API_KEY =
  import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDMjxITJP27CCj6uGh4GIKvnQ6sh6oDEc4';
const GOOGLE_WEB_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ||
  '556100389603-ur63btq34n0oi2tseu1ebc7cid9lgpth.apps.googleusercontent.com';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: import.meta.env.VITE_GEMINI_API_KEY || '',
  geminiModel: 'auto-race',
  firebaseProjectId: DEFAULT_FIREBASE_PROJECT_ID,
  firebaseApiKey: DEFAULT_FIREBASE_API_KEY,
  syncCode: 'mi-cocina-creami',
  autoSync: true,
};

const RETIRED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
  'gemini-3.8-flash',
]);

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      firebaseProjectId: parsed.firebaseProjectId?.trim() || DEFAULT_FIREBASE_PROJECT_ID,
      firebaseApiKey: parsed.firebaseApiKey?.trim() || DEFAULT_FIREBASE_API_KEY,
    };
    if (!merged.geminiModel || RETIRED_MODELS.has(merged.geminiModel)) {
      merged.geminiModel = 'auto-race';
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  safeSetItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadLocalRecipes(): Recipe[] {
  const raw = localStorage.getItem(RECIPES_KEY);
  if (raw === null) {
    safeSetItem(RECIPES_KEY, JSON.stringify(STARTER_RECIPES));
    return STARTER_RECIPES;
  }
  try {
    const parsed = JSON.parse(raw);
    // An empty list is valid: the user deleted everything on purpose.
    if (Array.isArray(parsed)) return sanitizeRecipes(parsed);
  } catch {
    // fall through to the backup below
  }
  safeSetItem(`${RECIPES_KEY}:corrupt-backup`, raw);
  return STARTER_RECIPES;
}

export function saveLocalRecipes(recipes: Recipe[]): boolean {
  return safeSetItem(RECIPES_KEY, JSON.stringify(recipes));
}

function loadTombstones(): Tombstones {
  try {
    const parsed = JSON.parse(localStorage.getItem(DELETED_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Tombstones) : {};
  } catch {
    return {};
  }
}

function saveTombstones(deleted: Tombstones): void {
  safeSetItem(DELETED_KEY, JSON.stringify(deleted));
}

/** Remember a deletion, even when signed out or offline, so sync does not bring it back. */
export function rememberDeletedRecipe(recipeId: string): void {
  saveTombstones({ ...loadTombstones(), [recipeId]: new Date().toISOString() });
}

/**
 * Keeps each account's recipes apart on a shared device. Recipes created before anyone
 * signed in are adopted by the first account. When a different account signs in, the
 * previous list is set aside (and restored when that account returns).
 * Returns the list that belongs to `userId`, or null if nothing changed.
 */
export function switchLocalOwner(userId: string): Recipe[] | null {
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner === userId) return null;
  if (!owner) {
    safeSetItem(OWNER_KEY, userId);
    return null;
  }

  const current = loadLocalRecipes();
  const stored =
    safeSetItem(`${RECIPES_KEY}:${owner}`, JSON.stringify(current)) &&
    safeSetItem(`${DELETED_KEY}:${owner}`, JSON.stringify(loadTombstones()));
  if (!stored) {
    throw new Error(
      'No hay espacio para guardar las recetas de la otra cuenta. Exporta un respaldo y libera espacio antes de cambiar de cuenta.'
    );
  }

  let next: Recipe[] = STARTER_RECIPES;
  const saved = localStorage.getItem(`${RECIPES_KEY}:${userId}`);
  if (saved !== null) {
    try {
      next = sanitizeRecipes(JSON.parse(saved));
    } catch {
      next = STARTER_RECIPES;
    }
    localStorage.removeItem(`${RECIPES_KEY}:${userId}`);
  }
  saveLocalRecipes(next);
  safeSetItem(DELETED_KEY, localStorage.getItem(`${DELETED_KEY}:${userId}`) || '{}');
  localStorage.removeItem(`${DELETED_KEY}:${userId}`);
  safeSetItem(OWNER_KEY, userId);
  return next;
}

/* Firebase App + Auth (Google + Email/Password) + Firestore (Plan Spark 100% Gratis) */
let cachedFirebase: {
  projectId: string;
  apiKey: string;
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} | null = null;

function getFirebaseServices(settings: AppSettings) {
  const projectId = settings.firebaseProjectId.trim();
  const apiKey = settings.firebaseApiKey.trim();
  if (!projectId || !apiKey) return null;

  if (cachedFirebase && cachedFirebase.projectId === projectId && cachedFirebase.apiKey === apiKey) {
    return cachedFirebase;
  }

  if (cachedFirebase) {
    deleteApp(cachedFirebase.app).catch(() => {});
    cachedFirebase = null;
  }

  const appName = `creami-${projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  const app =
    existing ||
    initializeApp(
      {
        apiKey,
        projectId,
        authDomain: `${projectId}.firebaseapp.com`,
      },
      appName
    );

  let auth: Auth;
  try {
    auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    auth = getAuth(app);
  }

  const db = getFirestore(app);
  cachedFirebase = { projectId, apiKey, app, auth, db };
  return cachedFirebase;
}

function mapUser(u: User | null): CloudUser | null {
  if (!u) return null;
  return {
    uid: u.uid,
    displayName: u.displayName || u.email?.split('@')[0] || 'Usuario',
    email: u.email || '',
    photoURL: u.photoURL || undefined,
  };
}

export function isCloudConfigured(settings: AppSettings): boolean {
  return Boolean(settings.firebaseProjectId.trim() && settings.firebaseApiKey.trim());
}

export function subscribeToAuth(
  settings: AppSettings,
  onChange: (user: CloudUser | null) => void
): () => void {
  const fb = getFirebaseServices(settings);
  if (!fb) {
    onChange(null);
    return () => {};
  }
  return onAuthStateChanged(fb.auth, (user) => {
    onChange(mapUser(user));
  });
}

export async function signInWithGoogle(settings: AppSettings): Promise<CloudUser> {
  const fb = getFirebaseServices(settings);
  if (!fb) {
    throw new Error('Primero configura tu Project ID y API Key de Firebase en Ajustes.');
  }

  if (isNativeAndroid()) {
    const result = await GoogleAuthNative.signIn({ clientId: GOOGLE_WEB_CLIENT_ID });
    if (!result?.idToken) {
      throw new Error('Google no devolvió un token de sesión.');
    }
    const credential = GoogleAuthProvider.credential(result.idToken);
    const cred = await signInWithCredential(fb.auth, credential);
    const mapped = mapUser(cred.user);
    if (!mapped) throw new Error('No se pudo iniciar sesión con Google.');
    return mapped;
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(fb.auth, provider);
  const mapped = mapUser(cred.user);
  if (!mapped) throw new Error('No se pudo iniciar sesión con Google.');
  return mapped;
}

export async function signInWithEmail(
  settings: AppSettings,
  email: string,
  password: string
): Promise<CloudUser> {
  const fb = getFirebaseServices(settings);
  if (!fb) {
    throw new Error('Firebase no está configurado.');
  }
  const cred = await signInWithEmailAndPassword(fb.auth, email.trim(), password);
  const mapped = mapUser(cred.user);
  if (!mapped) throw new Error('No se pudo iniciar sesión.');
  return mapped;
}

export async function registerWithEmail(
  settings: AppSettings,
  email: string,
  password: string
): Promise<CloudUser> {
  const fb = getFirebaseServices(settings);
  if (!fb) {
    throw new Error('Firebase no está configurado.');
  }
  const cred = await createUserWithEmailAndPassword(fb.auth, email.trim(), password);
  const mapped = mapUser(cred.user);
  if (!mapped) throw new Error('No se pudo crear la cuenta.');
  return mapped;
}

export async function signOutUser(settings: AppSettings): Promise<void> {
  const fb = getFirebaseServices(settings);
  if (!fb) return;
  await signOut(fb.auth);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function assertOwner(userId: string): void {
  const owner = localStorage.getItem(OWNER_KEY);
  if (owner && owner !== userId) {
    throw new Error('Las recetas de este dispositivo pertenecen a otra cuenta. Vuelve a iniciar sesión.');
  }
}

export async function pushRecipeToCloud(
  recipe: Recipe,
  settings: AppSettings,
  userId?: string | null
): Promise<void> {
  const fb = getFirebaseServices(settings);
  if (!fb || !userId) return;
  assertOwner(userId);
  const ref = doc(fb.db, 'users', userId, 'recipes', recipe.id);
  await setDoc(ref, stripUndefined(recipe as unknown as Record<string, unknown>), { merge: true });
}

/** A deletion is stored as a small marker so other devices learn about it. */
function tombstoneDoc(id: string, deletedAt: string) {
  return { id, deletedAt, updatedAt: deletedAt };
}

export async function deleteRecipeFromCloud(
  recipeId: string,
  settings: AppSettings,
  userId?: string | null
): Promise<void> {
  const fb = getFirebaseServices(settings);
  if (!fb || !userId) return;
  assertOwner(userId);
  const deletedAt = loadTombstones()[recipeId] || new Date().toISOString();
  await setDoc(doc(fb.db, 'users', userId, 'recipes', recipeId), tombstoneDoc(recipeId, deletedAt));
}

const time = (value?: string) => new Date(value || 0).getTime() || 0;

export async function syncAllWithCloud(
  settings: AppSettings,
  userId?: string | null
): Promise<{ merged: Recipe[]; pushed: number; pulled: number }> {
  const fb = getFirebaseServices(settings);
  if (!fb) {
    throw new Error('Configura tu Project ID y API Key de Firebase en Ajustes primero.');
  }
  if (!userId) {
    throw new Error('Inicia sesión con tu cuenta de Google para sincronizar tus recetas.');
  }

  const colRef = collection(fb.db, 'users', userId, 'recipes');
  const snapshot = await getDocs(colRef);

  // Read local data only after the network call, so edits made while waiting are kept.
  assertOwner(userId);
  const localMap = new Map<string, Recipe>(loadLocalRecipes().map((r) => [r.id, r]));
  const deleted = loadTombstones();

  const remoteMap = new Map<string, Recipe>();
  const remoteDeleted: Tombstones = {};
  snapshot.forEach((docSnap) => {
    const data = docSnap.data() as Partial<Recipe> & { deletedAt?: string };
    // An edit made after the deletion brings the recipe back.
    if (data?.deletedAt && time(data.updatedAt) <= time(data.deletedAt)) {
      remoteDeleted[docSnap.id] = data.deletedAt;
      return;
    }
    const recipe = sanitizeRecipe({ ...data, id: docSnap.id });
    if (recipe) remoteMap.set(docSnap.id, recipe);
  });

  const mergedMap = new Map<string, Recipe>();
  const toPush: Recipe[] = [];
  const toDelete: string[] = [];
  let pulled = 0;

  const allIds = new Set([...localMap.keys(), ...remoteMap.keys(), ...Object.keys(deleted)]);
  for (const id of allIds) {
    const local = localMap.get(id);
    const remote = remoteMap.get(id);
    const newest = local && remote
      ? (time(local.updatedAt) >= time(remote.updatedAt) ? local : remote)
      : local || remote;
    const deletedAt =
      time(deleted[id]) >= time(remoteDeleted[id]) ? deleted[id] : remoteDeleted[id];

    if (deletedAt && (!newest || time(newest.updatedAt) <= time(deletedAt))) {
      deleted[id] = deletedAt;
      if (!remoteDeleted[id]) toDelete.push(id);
      continue;
    }
    if (!newest) continue;

    delete deleted[id];
    mergedMap.set(id, newest);
    if (newest === local && (!remote || local.updatedAt !== remote.updatedAt)) {
      toPush.push(local);
    } else if (newest === remote) {
      pulled++;
    }
  }

  const merged = Array.from(mergedMap.values()).sort(
    (a, b) => time(b.updatedAt) - time(a.updatedAt)
  );
  saveLocalRecipes(merged);
  saveTombstones(deleted);

  await Promise.all([
    ...toPush.map((r) =>
      // No merge: this also clears the deletion marker of a recipe that was brought back.
      setDoc(
        doc(fb.db, 'users', userId, 'recipes', r.id),
        stripUndefined(r as unknown as Record<string, unknown>)
      )
    ),
    ...toDelete.map((id) =>
      setDoc(doc(fb.db, 'users', userId, 'recipes', id), tombstoneDoc(id, deleted[id]))
    ),
  ]);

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
