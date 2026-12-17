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
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import type { AppSettings, Recipe } from '../types/recipe';
import { STARTER_RECIPES } from '../data/starterRecipes';
import { isNativeAndroid } from './updateService';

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
  geminiModel: 'gemini-3.5-flash-lite',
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
      merged.geminiModel = 'gemini-3.5-flash-lite';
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

export async function pushRecipeToCloud(
  recipe: Recipe,
  settings: AppSettings,
  userId?: string | null
): Promise<void> {
  const fb = getFirebaseServices(settings);
  if (!fb || !userId) return;
  const ref = doc(fb.db, 'users', userId, 'recipes', recipe.id);
  await setDoc(ref, stripUndefined(recipe as unknown as Record<string, unknown>), { merge: true });
}

export async function deleteRecipeFromCloud(
  recipeId: string,
  settings: AppSettings,
  userId?: string | null
): Promise<void> {
  const fb = getFirebaseServices(settings);
  if (!fb || !userId) return;
  const ref = doc(fb.db, 'users', userId, 'recipes', recipeId);
  await deleteDoc(ref);
}

export async function syncAllWithCloud(
  localRecipes: Recipe[],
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
          doc(fb.db, 'users', userId, 'recipes', r.id),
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
