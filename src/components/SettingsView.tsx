import { useState, type ChangeEvent } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { AppSettings, Recipe } from '../types/recipe';
import { testGeminiConnection } from '../services/geminiService';
import {
  exportRecipesJSON,
  isCloudConfigured,
  type CloudUser,
} from '../services/storageService';
import { APP_VERSION } from '../version';
import { CustomSelect } from './CustomSelect';

interface SettingsViewProps {
  settings: AppSettings;
  recipes: Recipe[];
  currentUser: CloudUser | null;
  onSaveSettings: (next: AppSettings) => void;
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onRegisterEmail: (email: string, password: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onCheckUpdates: () => Promise<string>;
  onImportRecipes: (imported: unknown[]) => void;
  isSyncing: boolean;
}

const FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/recipes/{recipeId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}`;

export function SettingsView({
  settings,
  recipes,
  currentUser,
  onSaveSettings,
  onSignInGoogle,
  onSignInEmail,
  onRegisterEmail,
  onSignOut,
  onSyncNow,
  onCheckUpdates,
  onImportRecipes,
  isSyncing,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [testingAI, setTestingAI] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateStatusMsg(null);
    try {
      const msg = await onCheckUpdates();
      setUpdateStatusMsg(msg);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleSave = () => {
    onSaveSettings(draft);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2200);
  };

  const handleTestAI = async () => {
    setTestingAI(true);
    setAiStatus(null);
    onSaveSettings(draft);
    const res = await testGeminiConnection(draft.geminiApiKey, draft.geminiModel);
    setAiStatus(res);
    setTestingAI(false);
  };

  const handleCopyRules = async () => {
    await navigator.clipboard.writeText(FIRESTORE_RULES);
    setCopiedRules(true);
    setTimeout(() => setCopiedRules(false), 2000);
  };

  const handlePasteFirebaseConfig = (raw: string) => {
    const apiKeyMatch = raw.match(/apiKey["']?\s*:\s*["']([^"']+)["']/);
    const projectIdMatch = raw.match(/projectId["']?\s*:\s*["']([^"']+)["']/);
    if (apiKeyMatch || projectIdMatch) {
      const next = {
        ...draft,
        firebaseApiKey: apiKeyMatch ? apiKeyMatch[1] : draft.firebaseApiKey,
        firebaseProjectId: projectIdMatch ? projectIdMatch[1] : draft.firebaseProjectId,
      };
      setDraft(next);
      onSaveSettings(next);
      setPasteFeedback('¡Listo! Se guardaron Project ID y API Key automáticamente.');
      setTimeout(() => setPasteFeedback(null), 3200);
    }
  };

  const handleGoogleClick = async () => {
    setAuthError(null);
    setAuthLoading(true);
    onSaveSettings(draft);
    try {
      await onSignInGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEmailSubmit = async () => {
    if (!email.trim() || password.length < 6) {
      setAuthError('Ingresa un correo válido y una contraseña de al menos 6 caracteres.');
      return;
    }
    setAuthError(null);
    setAuthLoading(true);
    onSaveSettings(draft);
    try {
      if (authMode === 'login') {
        await onSignInEmail(email, password);
      } else {
        await onRegisterEmail(email, password);
      }
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error al iniciar sesión.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) {
          onImportRecipes(parsed);
        } else {
          setImportError('El archivo debe contener una lista de recetas.');
        }
      } catch {
        setImportError('El archivo JSON no es válido.');
      }
    };
    reader.readAsText(file);
    e.target.value = ''; // allow choosing the same file again
  };

  const cloudReady = isCloudConfigured(draft);

  return (
    <section aria-label="Ajustes, Cuenta, IA gratuita y nube">
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title" style={{ margin: 0 }}>Ajustes &amp; Cuenta</h1>
            <span className="mini-tag" style={{ fontWeight: 700 }}>v{APP_VERSION}</span>
          </div>
          <p className="page-lead">
            Inicia sesión para guardar tus recetas de forma privada en la nube y conecta Google Gemini IA gratis.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={handleSave}>
          {savedToast ? <Check size={16} /> : null}
          {savedToast ? 'Guardado' : 'Guardar configuración'}
        </button>
      </div>

      <div className="form-grid" style={{ gap: 22 }}>
        {/* ACCOUNT + FIREBASE */}
        <div className="surface-panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <Cloud size={20} color="var(--accent-pistachio)" style={{ flexShrink: 0 }} />
            <h2 className="section-heading" style={{ margin: 0 }}>
              1. Tu Cuenta &amp; Nube Privada
            </h2>
          </div>

          {currentUser ? (
            <div
              className="callout success"
              style={{ alignItems: 'center', marginBottom: 16 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                {currentUser.photoURL && (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName}
                    style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                  />
                )}
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', overflowWrap: 'anywhere' }}>{currentUser.displayName}</strong>
                  <span style={{ fontSize: '0.82rem', opacity: 0.85, overflowWrap: 'anywhere' }}>
                    {currentUser.email} · Recetas sincronizadas
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onSyncNow}
                  disabled={isSyncing}
                >
                  <RefreshCw size={14} className={isSyncing ? 'spin' : ''} />
                  {isSyncing ? 'Sincronizando...' : 'Sincronizar'}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onSignOut}>
                  <LogOut size={14} /> Cerrar sesión
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{
                padding: '16px',
                background: 'var(--bg-linen)',
                borderRadius: 'var(--radius-md)',
                marginBottom: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                <strong style={{ color: 'var(--ink-primary)', display: 'block', marginBottom: 2 }}>
                  Guarda y sincroniza tus recetas en la nube
                </strong>
                Inicia sesión en tu celular y computadora con la misma cuenta.
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ alignSelf: 'flex-start' }}
                onClick={handleGoogleClick}
                disabled={!cloudReady || authLoading}
              >
                {authLoading ? <Loader2 size={15} className="spin" /> : <LogIn size={15} />}
                {authLoading ? 'Conectando...' : 'Iniciar sesión con Google'}
              </button>

              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`chip ${authMode === 'login' ? 'active' : ''}`}
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError(null);
                    }}
                  >
                    Entrar con correo
                  </button>
                  <button
                    type="button"
                    className={`chip ${authMode === 'register' ? 'active' : ''}`}
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                    }}
                  >
                    Crear cuenta nueva
                  </button>
                </div>

                <div className="form-grid form-grid-2">
                  <input
                    type="email"
                    className="input"
                    placeholder="tu-correo@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <input
                    type="password"
                    className="input"
                    placeholder="Contraseña (mín. 6 caracteres)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                {authError && (
                  <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent-berry)' }}>
                    {authError}
                  </div>
                )}

                <div>
                  <button
                    type="button"
                    className="btn btn-accent btn-sm"
                    onClick={handleEmailSubmit}
                    disabled={!cloudReady || authLoading}
                  >
                    {authLoading ? <Loader2 size={14} className="spin" /> : <LogIn size={14} />}
                    {authMode === 'login' ? 'Iniciar sesión' : 'Crear cuenta y sincronizar'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <details>
            <summary
              style={{
                cursor: 'pointer',
                fontSize: '0.88rem',
                fontWeight: 700,
                color: 'var(--ink-primary)',
                marginBottom: 12,
              }}
            >
              Configuración de Firebase (Plan Spark 100% gratis, sin tarjeta)
            </summary>

            <ol style={{ margin: '8px 0 16px', paddingLeft: 20, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              <li>
                En{' '}
                <a
                  href="https://console.firebase.google.com"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--accent-terracotta)', fontWeight: 600 }}
                >
                  Firebase Console <ExternalLink size={12} style={{ display: 'inline' }} />
                </a>
                , activa <strong>Build → Authentication → Sign-in method → Google → Enable</strong>.
              </li>
              <li>
                En <strong>Authentication → Settings → Authorized domains</strong>, agrega tu dominio de Vercel (ej. <code>creami-atelier-...vercel.app</code>).
              </li>
              <li>
                En <strong>Build → Firestore Database → Rules</strong>, pega las reglas privadas de abajo y pulsa <strong>Publish</strong>.
              </li>
              <li>
                Pega tu <code>firebaseConfig</code> aquí abajo (o agrega <code>VITE_FIREBASE_PROJECT_ID</code> y <code>VITE_FIREBASE_API_KEY</code> en Vercel para que todos entren directo sin configurar nada).
              </li>
            </ol>

            <div className="field" style={{ marginBottom: 14 }}>
              <label className="field-label" htmlFor="set-fb-paste">
                Pegado rápido (pega el bloque firebaseConfig completo aquí)
              </label>
              <textarea
                id="set-fb-paste"
                className="textarea"
                style={{ minHeight: 60 }}
                placeholder={'const firebaseConfig = {\n  apiKey: "AIza...",\n  projectId: "creami-app"\n};'}
                onChange={(e) => handlePasteFirebaseConfig(e.target.value)}
              />
              {pasteFeedback && (
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent-pistachio)' }}>
                  {pasteFeedback}
                </span>
              )}
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="set-fb-project">
                  Firebase Project ID
                </label>
                <input
                  id="set-fb-project"
                  className="input"
                  placeholder="creami-app"
                  value={draft.firebaseProjectId}
                  onChange={(e) => setDraft({ ...draft, firebaseProjectId: e.target.value })}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-fb-key">
                  Firebase Web API Key
                </label>
                <input
                  id="set-fb-key"
                  type="password"
                  className="input"
                  placeholder="AIzaSy..."
                  value={draft.firebaseApiKey}
                  onChange={(e) => setDraft({ ...draft, firebaseApiKey: e.target.value })}
                />
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 14 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.88rem' }}>
                <input
                  type="checkbox"
                  checked={draft.autoSync}
                  onChange={(e) => setDraft({ ...draft, autoSync: e.target.checked })}
                />
                Sincronizar automáticamente al guardar recetas
              </label>

              <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyRules}>
                {copiedRules ? <Check size={14} /> : <Copy size={14} />}
                {copiedRules ? 'Reglas copiadas' : 'Copiar Reglas Privadas de Firestore'}
              </button>
            </div>

            <pre className="code-block" style={{ marginTop: 12 }}>
              {FIRESTORE_RULES}
            </pre>
          </details>
        </div>

        {/* GEMINI FREE API */}
        <div className="surface-panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <KeyRound size={20} color="var(--accent-terracotta)" style={{ flexShrink: 0 }} />
            <h2 className="section-heading" style={{ margin: 0 }}>
              2. Chef IA (Google Gemini)
            </h2>
          </div>

          <div className="callout success" style={{ marginBottom: 14 }}>
            <div>
              <strong>Chef IA incluido y listo para usar.</strong> No necesitas sacar ni pegar ninguna clave API — funciona automáticamente para todos los usuarios.
            </div>
          </div>

          <div className="field" style={{ marginBottom: 14, maxWidth: 420 }}>
            <label className="field-label" htmlFor="set-gemini-model">
              Motor / Modelo de IA
            </label>
            <CustomSelect
              id="set-gemini-model"
              title="Motor / Modelo de IA"
              value={draft.geminiModel}
              onChange={(val) => {
                const next = { ...draft, geminiModel: val };
                setDraft(next);
                onSaveSettings(next);
              }}
              options={[
                {
                  value: 'auto-race',
                  label: 'Automático (Recomendado)',
                  description: 'Groq + Gemini + OpenRouter · El más rápido disponible',
                },
                {
                  value: 'gemini-3.5-flash-lite',
                  label: 'Google Gemini 3.5 Flash-Lite',
                  description: 'Directo · Ultra rápido',
                },
                {
                  value: 'gemini-4-hydrogen',
                  label: 'Google Gemini 4 Hydrogen',
                  description: 'Directo · Avanzado',
                },
                {
                  value: 'google/gemma-4-26b-a4b-it:free',
                  label: 'OpenRouter — Gemma 4 26B',
                  description: 'Gratis · Rápido',
                },
                {
                  value: 'google/gemma-4-31b-it:free',
                  label: 'OpenRouter — Gemma 4 31B',
                  description: 'Gratis · Detallado',
                },
                {
                  value: 'openrouter/free',
                  label: 'OpenRouter — Auto Gratis',
                  description: 'Selección automática (openrouter/free)',
                },
              ]}
            />
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              Se guarda al instante. Si el modelo elegido llega a saturarse, el servidor cambia automáticamente a otro disponible.
            </span>
          </div>

          <details>
            <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
              Opciones avanzadas: usar mi propia clave de Google Gemini (opcional)
            </summary>
            <div style={{ marginTop: 12 }}>
              <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.85rem' }}>
                Solo si deseas usar tu propia cuota personal de{' '}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--accent-terracotta)', fontWeight: 600 }}
                >
                  aistudio.google.com/apikey <ExternalLink size={12} style={{ display: 'inline' }} />
                </a>
                . Déjalo vacío para usar el servidor compartido de la app.
              </p>

              <div className="field" style={{ maxWidth: 420 }}>
                <label className="field-label" htmlFor="set-gemini-key">
                  Gemini API Key personal (opcional)
                </label>
                <input
                  id="set-gemini-key"
                  type="password"
                  className="input"
                  placeholder="Dejar vacío para usar la IA incluida"
                  value={draft.geminiApiKey}
                  onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleTestAI}
                  disabled={testingAI}
                >
                  {testingAI ? <Loader2 size={14} className="spin" /> : null}
                  {testingAI ? 'Probando...' : 'Probar conexión'}
                </button>
                {aiStatus && (
                  <span
                    style={{
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      color: aiStatus.ok ? 'var(--accent-pistachio)' : 'var(--accent-berry)',
                    }}
                  >
                    {aiStatus.message}
                  </span>
                )}
              </div>
            </div>
          </details>
        </div>

        {/* BACKUP & APK / PWA INFO */}
        <div className="form-grid form-grid-2">
          <div className="surface-panel">
            <h3 className="section-heading">Respaldo Local (JSON)</h3>
            <p style={{ marginTop: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
              Tus {recipes.length} recetas siempre están guardadas offline en tu dispositivo. Puedes exportarlas o importarlas en cualquier momento.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => exportRecipesJSON(recipes)}>
                <Download size={14} /> Exportar JSON
              </button>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Importar JSON
                <input type="file" accept=".json" style={{ display: 'none' }} onChange={handleImportFile} />
              </label>
            </div>
            {importError && (
              <div className="callout warn" style={{ marginTop: 12 }}>
                {importError}
              </div>
            )}
          </div>

          <div className="surface-panel">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Smartphone size={18} color="var(--accent-terracotta)" />
                <h3 className="section-heading" style={{ margin: 0 }}>
                  App, PWA &amp; Actualizaciones
                </h3>
              </div>
              <span className="mini-tag">v{APP_VERSION}</span>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              <strong>Versión instalada:</strong> v{APP_VERSION}
            </p>
            <p style={{ margin: '0 0 10px', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              La app detecta automáticamente nuevas versiones en Vercel (PWA) y en GitHub Releases (APK Android) con un banner de actualización.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleCheckUpdates}
                disabled={checkingUpdate}
              >
                <RefreshCw size={14} className={checkingUpdate ? 'spin' : ''} />
                {checkingUpdate ? 'Buscando...' : 'Buscar actualizaciones'}
              </button>
              {updateStatusMsg && (
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  {updateStatusMsg}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
