import { useState, type ChangeEvent } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Smartphone,
  Upload,
} from 'lucide-react';
import type { AppSettings, Recipe } from '../types/recipe';
import { testGeminiConnection } from '../services/geminiService';
import { exportRecipesJSON, isCloudConfigured } from '../services/storageService';

interface SettingsViewProps {
  settings: AppSettings;
  recipes: Recipe[];
  onSaveSettings: (next: AppSettings) => void;
  onSyncNow: () => Promise<void>;
  onImportRecipes: (imported: Recipe[]) => void;
  isSyncing: boolean;
}

const SUPABASE_SQL = `create table if not exists public.creami_recipes (
  id text primary key,
  sync_code text not null default 'default',
  title text not null,
  subtitle text,
  program text not null,
  spin_mode text not null default 'Full',
  freeze_hours integer not null default 24,
  respin_count integer not null default 1,
  respin_liquid text,
  servings integer not null default 2,
  ingredients jsonb not null default '[]'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  macros jsonb not null default '{}'::jsonb,
  tags jsonb not null default '[]'::jsonb,
  rating integer not null default 0,
  is_favorite boolean not null default false,
  notes text,
  image_url text,
  source text not null default 'user',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.creami_recipes enable row level security;

drop policy if exists "Allow sync_code read/write" on public.creami_recipes;
create policy "Allow sync_code read/write"
  on public.creami_recipes for all using (true) with check (true);`;

export function SettingsView({
  settings,
  recipes,
  onSaveSettings,
  onSyncNow,
  onImportRecipes,
  isSyncing,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [testingAI, setTestingAI] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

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

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(SUPABASE_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) {
          onImportRecipes(parsed);
        }
      } catch {
        alert('El archivo JSON no es válido.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <section aria-label="Ajustes, IA gratuita y sincronización en la nube">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ajustes &amp; Nube</h1>
          <p className="page-lead">
            Conecta tu clave gratuita de Google Gemini y sincroniza tus recetas entre celular y computadora con Supabase gratis.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={handleSave}>
          {savedToast ? <Check size={16} /> : null}
          {savedToast ? 'Guardado' : 'Guardar configuración'}
        </button>
      </div>

      <div className="form-grid" style={{ gap: 22 }}>
        {/* GEMINI FREE API */}
        <div className="surface-panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <KeyRound size={20} color="var(--accent-terracotta)" />
            <h2 className="section-heading" style={{ margin: 0 }}>
              1. Google Gemini IA (100% Gratis)
            </h2>
          </div>

          <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
            Google AI Studio ofrece un plan gratuito generoso sin tarjeta de crédito. Tu clave se guarda solo en tu dispositivo.
          </p>

          <ol style={{ margin: '0 0 16px', paddingLeft: 20, fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            <li>
              Abre{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent-terracotta)', fontWeight: 600 }}
              >
                aistudio.google.com/apikey <ExternalLink size={12} style={{ display: 'inline' }} />
              </a>{' '}
              con tu cuenta de Google.
            </li>
            <li>Haz clic en <strong>Create API key</strong> y copia la clave generada.</li>
            <li>Pégala aquí abajo y pulsa <strong>Probar conexión</strong>.</li>
          </ol>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="set-gemini-key">
                Gemini API Key
              </label>
              <input
                id="set-gemini-key"
                type="password"
                className="input"
                placeholder="AIzaSy..."
                value={draft.geminiApiKey}
                onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-gemini-model">
                Modelo gratuito
              </label>
              <select
                id="set-gemini-model"
                className="select"
                value={draft.geminiModel}
                onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value })}
              >
                <option value="gemini-3.8-flash">Gemini 3.8 Flash (Recomendado)</option>
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Gratis · Nuevo)</option>
                <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite (Ultra rápido)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleTestAI}
              disabled={testingAI || !draft.geminiApiKey.trim()}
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

        {/* SUPABASE CLOUD SYNC */}
        <div className="surface-panel">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <Cloud size={20} color="var(--accent-pistachio)" />
            <h2 className="section-heading" style={{ margin: 0 }}>
              2. Sincronización en la Nube (Supabase Gratis)
            </h2>
          </div>

          <p style={{ marginTop: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
            Crea un proyecto gratuito en{' '}
            <a
              href="https://supabase.com"
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--accent-terracotta)', fontWeight: 600 }}
            >
              supabase.com <ExternalLink size={12} style={{ display: 'inline' }} />
            </a>
            , ejecuta el SQL de abajo en el <strong>SQL Editor</strong> y pega tu <strong>Project URL</strong> y{' '}
            <strong>anon public key</strong> (en Settings → API). Usa el mismo <em>Código de Cocina</em> en tu celular y PC.
          </p>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="set-sb-url">
                Supabase Project URL
              </label>
              <input
                id="set-sb-url"
                className="input"
                placeholder="https://tuproyecto.supabase.co"
                value={draft.supabaseUrl}
                onChange={(e) => setDraft({ ...draft, supabaseUrl: e.target.value })}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-sb-key">
                Supabase Anon Public Key
              </label>
              <input
                id="set-sb-key"
                type="password"
                className="input"
                placeholder="eyJhbGciOi..."
                value={draft.supabaseAnonKey}
                onChange={(e) => setDraft({ ...draft, supabaseAnonKey: e.target.value })}
              />
            </div>
          </div>

          <div className="form-grid form-grid-2" style={{ marginTop: 14 }}>
            <div className="field">
              <label className="field-label" htmlFor="set-sync-code">
                Código de Cocina (para vincular celular y PC)
              </label>
              <input
                id="set-sync-code"
                className="input"
                placeholder="mi-cocina-creami"
                value={draft.syncCode}
                onChange={(e) => setDraft({ ...draft, syncCode: e.target.value })}
              />
            </div>

            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={draft.autoSync}
                  onChange={(e) => setDraft({ ...draft, autoSync: e.target.checked })}
                />
                Sincronizar automáticamente al guardar recetas
              </label>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                onSaveSettings(draft);
                setTimeout(() => onSyncNow(), 50);
              }}
              disabled={isSyncing || !isCloudConfigured(draft)}
            >
              <RefreshCw size={14} className={isSyncing ? 'spin' : ''} />
              {isSyncing ? 'Sincronizando...' : 'Sincronizar ahora'}
            </button>

            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopySql}>
              {copiedSql ? <Check size={14} /> : <Copy size={14} />}
              {copiedSql ? 'SQL copiado' : 'Copiar SQL para Supabase'}
            </button>
          </div>

          <details style={{ marginTop: 14 }}>
            <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
              Ver tabla SQL de Supabase (supabase/schema.sql)
            </summary>
            <pre className="code-block" style={{ marginTop: 10 }}>
              {SUPABASE_SQL}
            </pre>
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
          </div>

          <div className="surface-panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Smartphone size={18} color="var(--accent-terracotta)" />
              <h3 className="section-heading" style={{ margin: 0 }}>
                Instalar como PWA o APK Android
              </h3>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              <strong>PWA:</strong> Abre la app en Chrome o Safari y elige <em>"Añadir a pantalla de inicio"</em> para usarla sin internet.
            </p>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              <strong>Android APK:</strong> Proyecto configurado con Capacitor. Ejecuta <code>npm run build &amp;&amp; npx cap sync android</code> y abre <code>android/</code> en Android Studio.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
