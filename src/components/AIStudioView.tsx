import { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Calculator,
  CheckCircle2,
  Dices,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Scale,
  Sparkles,
  Stethoscope,
  Video,
  Wand2,
} from 'lucide-react';
import type {
  AppSettings,
  DeluxeProgram,
  MacroEstimateResult,
  Recipe,
  RecipeComplexity,
  TextureDiagnosis,
} from '../types/recipe';
import { DELUXE_PROGRAMS, DELUXE_PROGRAM_DESCRIPTIONS, DIETARY_TAGS } from '../types/recipe';
import {
  adaptRecipeToDeluxe,
  calculateMacros,
  diagnoseTexture,
  generateDeluxeRecipe,
  generateRandomDeluxeRecipe,
  getDemoDiagnosis,
  getDemoMacros,
  getDemoRecipe,
  importRecipeFromTikTok,
  RANDOM_RECIPE_STYLES,
  type PromptMode,
  type RandomRecipeStyle,
} from '../services/geminiService';
import { ImagePickerModal } from './ImagePickerModal';
import { CustomSelect } from './CustomSelect';

type AIToolTab = 'create' | 'adapt' | 'tiktok' | 'texture' | 'macros';

const COMPLEXITY_OPTIONS: Array<{
  value: RecipeComplexity;
  label: string;
  desc: string;
}> = [
  { value: 'simple', label: 'Básico', desc: '3–5 ing. comunes' },
  { value: 'intermediate', label: 'Intermedio', desc: '5–7 ing. + mix-ins' },
  { value: 'gourmet', label: 'Gourmet', desc: 'Estilo heladería' },
];

const PROMPT_MODE_OPTIONS: Array<{
  value: PromptMode;
  label: string;
  desc: string;
}> = [
  { value: 'recipe', label: 'Receta que quiero crear', desc: 'Un sabor o postre específico' },
  { value: 'ingredients', label: 'Ingrediente(s) que tengo', desc: 'Crea una receta con lo que tengo' },
];

interface AIStudioViewProps {
  settings: AppSettings;
  existingRecipeTitles?: string[];
  initialPrompt?: string;
  onClearInitialPrompt?: () => void;
  onSaveRecipe: (recipe: Recipe) => void;
  onOpenSettings: () => void;
}

const SYMPTOMS = [
  'Quedó polvoroso o arenoso',
  'Tiene cristales de hielo',
  'Quedó demasiado líquido / sopa',
  'Pared helada dura en los bordes',
  'Poco sabor / muy frío en boca',
];

export function AIStudioView({
  settings,
  existingRecipeTitles = [],
  initialPrompt,
  onClearInitialPrompt,
  onSaveRecipe,
}: AIStudioViewProps) {
  const [activeTab, setActiveTab] = useState<AIToolTab>('create');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showImagePicker, setShowImagePicker] = useState(false);

  // Create state
  const [promptMode, setPromptMode] = useState<PromptMode>('recipe');
  const [prompt, setPrompt] = useState('');
  const [preferredProgram, setPreferredProgram] = useState<DeluxeProgram | 'Auto'>('Auto');
  const [complexity, setComplexity] = useState<RecipeComplexity>('simple');
  const [randomStyle, setRandomStyle] = useState<RandomRecipeStyle>('any');
  const [randomProgram, setRandomProgram] = useState<DeluxeProgram | 'Auto'>('Auto');
  const [recentRandomTitles, setRecentRandomTitles] = useState<string[]>([]);
  const [dietGoals, setDietGoals] = useState<string[]>([]);
  const [maxCalories, setMaxCalories] = useState('');
  const [minProtein, setMinProtein] = useState('');
  const [generatedRecipe, setGeneratedRecipe] = useState<Recipe | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  // Adapt state
  const [rawRecipe, setRawRecipe] = useState('');

  // TikTok import state
  const [tiktokUrl, setTiktokUrl] = useState('');
  const [scaleToDeluxe, setScaleToDeluxe] = useState(true);
  const [tiktokInfo, setTiktokInfo] = useState<{
    author: string;
    originalUrl: string;
    analysisMode: 'video' | 'audio' | 'caption';
  } | null>(null);

  // Texture state
  const [symptom, setSymptom] = useState(SYMPTOMS[0]);
  const [textureDetails, setTextureDetails] = useState('');
  const [diagnosis, setDiagnosis] = useState<TextureDiagnosis | null>(null);

  // Macros state
  const [macroIngredients, setMacroIngredients] = useState('');
  const [macroServings, setMacroServings] = useState(2);
  const [macroResult, setMacroResult] = useState<MacroEstimateResult | null>(null);

  // Shared Vercel /api/gemini proxy is always available for every user
  const hasApiKey = true;

  useEffect(() => {
    if (initialPrompt) {
      setActiveTab('create');
      setPromptMode('recipe');
      setPrompt(initialPrompt);
      onClearInitialPrompt?.();
    }
  }, [initialPrompt, onClearInitialPrompt]);

  const toggleGoal = (goal: string) => {
    setDietGoals((prev) => (prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]));
  };

  const handleGenerate = async (demoMode = false) => {
    if (!prompt.trim()) {
      setError(
        promptMode === 'ingredients'
          ? 'Escribe uno o más ingredientes que tengas a mano (ej. bananas, fresas, rompope).'
          : 'Escribe el sabor o la receta de helado que quieres crear.'
      );
      return;
    }
    setError(null);
    setSavedNotice(false);
    setTiktokInfo(null);
    setLoading(true);
    try {
      const result = demoMode
        ? getDemoRecipe(prompt)
        : await generateDeluxeRecipe(settings.geminiApiKey, settings.geminiModel, {
            prompt,
            promptMode,
            program: preferredProgram,
            complexity,
            dietaryGoals: dietGoals,
            maxCalories,
            minProtein,
          });
      setGeneratedRecipe(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo generar la receta.';
      setError(msg === 'NO_API_KEY' ? 'Configura tu clave gratuita de Google Gemini en Ajustes o prueba el modo demo.' : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleRandomGenerate = async () => {
    setError(null);
    setSavedNotice(false);
    setTiktokInfo(null);
    setLoading(true);
    try {
      const excludeTitles = Array.from(new Set([...recentRandomTitles, ...existingRecipeTitles]));
      const result = await generateRandomDeluxeRecipe(settings.geminiApiKey, settings.geminiModel, {
        style: randomStyle,
        program: randomProgram,
        complexity,
        dietaryGoals: dietGoals,
        maxCalories,
        minProtein,
        excludeTitles,
      });
      setGeneratedRecipe(result);
      setRecentRandomTitles((prev) => [result.title, ...prev].slice(0, 20));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo generar la receta aleatoria.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleAdapt = async (demoMode = false) => {
    if (!rawRecipe.trim()) {
      setError('Pega la receta que quieres adaptar al vaso Ninja Creami Deluxe (24 oz).');
      return;
    }
    setError(null);
    setSavedNotice(false);
    setTiktokInfo(null);
    setLoading(true);
    try {
      const result = demoMode
        ? getDemoRecipe(rawRecipe)
        : await adaptRecipeToDeluxe(settings.geminiApiKey, settings.geminiModel, rawRecipe, complexity);
      setGeneratedRecipe(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo adaptar la receta.';
      setError(msg === 'NO_API_KEY' ? 'Configura tu clave gratuita de Google Gemini en Ajustes o prueba el modo demo.' : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleImportTikTok = async () => {
    if (!tiktokUrl.trim()) {
      setError('Pega el enlace de un video de TikTok (ej. https://vm.tiktok.com/...).');
      return;
    }
    setError(null);
    setSavedNotice(false);
    setTiktokInfo(null);
    setLoading(true);
    try {
      const res = await importRecipeFromTikTok(tiktokUrl, settings.geminiModel, scaleToDeluxe);
      setGeneratedRecipe(res.recipe);
      setTiktokInfo({
        author: res.author,
        originalUrl: res.originalUrl,
        analysisMode: res.analysisMode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo importar la receta desde TikTok.');
    } finally {
      setLoading(false);
    }
  };

  const handleDiagnose = async (demoMode = false) => {
    setError(null);
    setLoading(true);
    try {
      const result = demoMode
        ? getDemoDiagnosis(symptom)
        : await diagnoseTexture(settings.geminiApiKey, settings.geminiModel, symptom, textureDetails);
      setDiagnosis(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo realizar el diagnóstico.';
      setError(msg === 'NO_API_KEY' ? 'Configura tu clave gratuita de Google Gemini en Ajustes o prueba el modo demo.' : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCalcMacros = async (demoMode = false) => {
    if (!macroIngredients.trim()) {
      setError('Escribe o pega los ingredientes de tu vaso para calcular los macros.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = demoMode
        ? getDemoMacros(macroServings)
        : await calculateMacros(settings.geminiApiKey, settings.geminiModel, macroIngredients, macroServings);
      setMacroResult(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudieron calcular los macros.';
      setError(msg === 'NO_API_KEY' ? 'Configura tu clave gratuita de Google Gemini en Ajustes o prueba el modo demo.' : msg);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveGenerated = () => {
    if (!generatedRecipe) return;
    onSaveRecipe(generatedRecipe);
    setSavedNotice(true);
  };

  return (
    <section aria-label="Chef IA con Google Gemini">
      <div className="page-header">
        <div>
          <h1 className="page-title">Chef IA · Ninja Creami Deluxe</h1>
          <p className="page-lead">
            Impulsado por <strong>Google Gemini</strong>, calibrado para vasos de 24 oz (710 ml) y listo para usar sin configurar nada.
          </p>
        </div>
      </div>

      <div className="ai-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'create'}
          className={`ai-tab-card ${activeTab === 'create' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('create');
            setError(null);
          }}
        >
          <Wand2 size={20} />
          <div>
            <div className="ai-tab-title">Crear Receta</div>
            <div className="ai-tab-sub">Desde ingredientes o macros</div>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'adapt'}
          className={`ai-tab-card ${activeTab === 'adapt' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('adapt');
            setError(null);
          }}
        >
          <Scale size={20} />
          <div>
            <div className="ai-tab-title">Adaptar a 24 oz</div>
            <div className="ai-tab-sub">De receta normal o 16 oz</div>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'texture'}
          className={`ai-tab-card ${activeTab === 'texture' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('texture');
            setError(null);
          }}
        >
          <Stethoscope size={20} />
          <div>
            <div className="ai-tab-title">Doctor de Texturas</div>
            <div className="ai-tab-sub">Polvoroso, hielo o líquido</div>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'macros'}
          className={`ai-tab-card ${activeTab === 'macros' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('macros');
            setError(null);
          }}
        >
          <Calculator size={20} />
          <div>
            <div className="ai-tab-title">Calcular Macros</div>
            <div className="ai-tab-sub">Calorías, proteína y swaps</div>
          </div>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tiktok'}
          className={`ai-tab-card span-mobile-2 ${activeTab === 'tiktok' ? 'active' : ''}`}
          onClick={() => {
            setActiveTab('tiktok');
            setError(null);
          }}
        >
          <Video size={20} />
          <div>
            <div className="ai-tab-title">Importar TikTok</div>
            <div className="ai-tab-sub">Pega un link y copia la receta</div>
          </div>
        </button>
      </div>

      {error && <div className="callout error">{error}</div>}

      {/* TAB 1: CREATE RECIPE */}
      {activeTab === 'create' && (
        <div className="surface-panel">
          {/* RANDOM RECIPE GENERATOR STRIP */}
          <div
            style={{
              padding: '14px 16px',
              background: 'var(--bg-linen)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              marginBottom: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, fontSize: '0.96rem' }}>
                  <Dices size={17} color="var(--accent-terracotta)" />
                  Receta Random
                </div>
                <span style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                  Elige el <strong>sabor</strong> abajo y el <strong>modo de la máquina</strong> para definir la textura.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleRandomGenerate}
                disabled={loading || !hasApiKey}
              >
                {loading ? <Loader2 size={15} className="spin" /> : <Dices size={15} />}
                {loading ? 'Creando...' : 'Random'}
              </button>
            </div>

            <div className="field" style={{ gap: 6 }}>
              <span className="field-label">Sabor</span>
              <div className="tag-row" role="group" aria-label="Sabor de receta random">
                {RANDOM_RECIPE_STYLES.map((styleOpt) => (
                  <button
                    key={styleOpt.value}
                    type="button"
                    className={`chip ${randomStyle === styleOpt.value ? 'active' : ''}`}
                    onClick={() => setRandomStyle(styleOpt.value)}
                  >
                    {styleOpt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="random-prog">
                Modo / Textura (Programa Deluxe)
              </label>
              <CustomSelect<DeluxeProgram | 'Auto'>
                id="random-prog"
                title="Modo / Textura (Programa Deluxe)"
                value={randomProgram}
                onChange={(val) => setRandomProgram(val)}
                options={[
                  {
                    value: 'Auto',
                    label: 'Automático (según el sabor)',
                    description: 'La IA elige la mejor textura para el sabor elegido',
                  },
                  ...DELUXE_PROGRAMS.map((p) => ({
                    value: p,
                    label: p,
                    description: DELUXE_PROGRAM_DESCRIPTIONS[p],
                  })),
                ]}
              />
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <span className="field-label">¿Qué vas a escribir?</span>
              <div className="form-grid form-grid-2" style={{ gap: 8 }}>
                {PROMPT_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`ai-tab-card ${promptMode === opt.value ? 'active' : ''}`}
                    style={{ padding: '10px 12px', justifyContent: 'center', textAlign: 'center' }}
                    onClick={() => setPromptMode(opt.value)}
                  >
                    <div>
                      <div className="ai-tab-title">{opt.label}</div>
                      <div className="ai-tab-sub">{opt.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="ai-prompt">
                {promptMode === 'ingredients'
                  ? '¿Qué ingrediente o ingredientes tienes a mano?'
                  : '¿Qué receta o sabor de helado quieres crear?'}
              </label>
              <textarea
                id="ai-prompt"
                className="textarea"
                placeholder={
                  promptMode === 'ingredients'
                    ? 'Ej. Bananas maduras — o leche de almendra, yogurt griego y fresas — o rompope...'
                    : 'Ej. Helado de Key Lime Pie con galletas Graham, Gelato de pistacho, o Helado de banana y dulce de leche...'
                }
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </div>

            <div className="form-grid form-grid-3">
              <div className="field">
                <label className="field-label" htmlFor="ai-prog">
                  Programa Deluxe
                </label>
                <CustomSelect<DeluxeProgram | 'Auto'>
                  id="ai-prog"
                  title="Programa Deluxe"
                  value={preferredProgram}
                  onChange={(val) => setPreferredProgram(val)}
                  options={[
                    {
                      value: 'Auto',
                      label: 'Automático (recomendado)',
                      description: 'La IA elige el mejor programa según la receta',
                    },
                    ...DELUXE_PROGRAMS.map((p) => ({
                      value: p,
                      label: p,
                      description: DELUXE_PROGRAM_DESCRIPTIONS[p],
                    })),
                  ]}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="ai-cal">
                  Máx. calorías (vaso 24 oz)
                </label>
                <input
                  id="ai-cal"
                  type="number"
                  className="input"
                  placeholder="Ej. 400 (opcional)"
                  value={maxCalories}
                  onChange={(e) => setMaxCalories(e.target.value)}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="ai-pro">
                  Mín. proteína (g)
                </label>
                <input
                  id="ai-pro"
                  type="number"
                  className="input"
                  placeholder="Ej. 35 (opcional)"
                  value={minProtein}
                  onChange={(e) => setMinProtein(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <span className="field-label">Nivel de complejidad</span>
              <div className="form-grid form-grid-3" style={{ gap: 8 }}>
                {COMPLEXITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`ai-tab-card ${complexity === opt.value ? 'active' : ''}`}
                    style={{ padding: '10px 12px', justifyContent: 'center', textAlign: 'center' }}
                    onClick={() => setComplexity(opt.value)}
                  >
                    <div>
                      <div className="ai-tab-title">{opt.label}</div>
                      <div className="ai-tab-sub">{opt.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="field-label">Preferencias</span>
              <div className="tag-row">
                {DIETARY_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`chip ${dietGoals.includes(tag) ? 'active' : ''}`}
                    onClick={() => toggleGoal(tag)}
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => handleGenerate(false)}
                disabled={loading || !hasApiKey}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
                {loading ? 'Creando receta Deluxe...' : 'Crear receta con Gemini'}
              </button>
              {!hasApiKey && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleGenerate(true)}
                  disabled={loading}
                >
                  Probar en modo Demo
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ADAPT TO 24 OZ */}
      {activeTab === 'adapt' && (
        <div className="surface-panel">
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="ai-adapt-text">
                Pega aquí cualquier receta de helado tradicional o de Ninja Creami normal (16 oz)
              </label>
              <textarea
                id="ai-adapt-text"
                className="textarea"
                rows={5}
                placeholder="Ej. 1 taza de leche, 1/2 taza de crema, 2 cdas de cacao, 3 cdas de azúcar, 1 cdta de vainilla..."
                value={rawRecipe}
                onChange={(e) => setRawRecipe(e.target.value)}
              />
            </div>

            <div className="field">
              <span className="field-label">Nivel de complejidad deseado</span>
              <div className="form-grid form-grid-3" style={{ gap: 8 }}>
                {COMPLEXITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`ai-tab-card ${complexity === opt.value ? 'active' : ''}`}
                    style={{ padding: '10px 12px', justifyContent: 'center', textAlign: 'center' }}
                    onClick={() => setComplexity(opt.value)}
                  >
                    <div>
                      <div className="ai-tab-title">{opt.label}</div>
                      <div className="ai-tab-sub">{opt.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => handleAdapt(false)}
                disabled={loading || !hasApiKey}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Scale size={16} />}
                {loading ? 'Escalando a 24 oz...' : 'Adaptar a Deluxe 24 oz'}
              </button>
              {!hasApiKey && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleAdapt(true)}
                  disabled={loading}
                >
                  Probar en modo Demo
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: IMPORT FROM TIKTOK */}
      {activeTab === 'tiktok' && (
        <div className="surface-panel">
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="ai-tiktok-url">
                Pega el enlace del video de TikTok
              </label>
              <input
                id="ai-tiktok-url"
                type="url"
                className="input"
                placeholder="https://vm.tiktok.com/... o https://www.tiktok.com/@usuario/video/..."
                value={tiktokUrl}
                onChange={(e) => setTiktokUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleImportTikTok();
                  }
                }}
              />
              <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                Gemini analiza el <strong>video, audio y descripción</strong> para replicar exactamente los ingredientes y pasos, incluso si no están escritos en el texto.
              </span>
            </div>

            <div className="field">
              <span className="field-label">Tamaño del vaso</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`chip ${scaleToDeluxe ? 'active' : ''}`}
                  onClick={() => setScaleToDeluxe(true)}
                >
                  Escalar a Deluxe 24 oz (Recomendado)
                </button>
                <button
                  type="button"
                  className={`chip ${!scaleToDeluxe ? 'active' : ''}`}
                  onClick={() => setScaleToDeluxe(false)}
                >
                  Cantidades exactas del video
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-accent"
                onClick={handleImportTikTok}
                disabled={loading}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Video size={16} />}
                {loading ? 'Viendo el TikTok y extrayendo receta...' : 'Imitar receta de TikTok'}
              </button>
            </div>

            {tiktokInfo && (
              <div className="callout success" style={{ marginBottom: 0 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%' }}>
                  <span>
                    Receta extraída de <strong>@{tiktokInfo.author}</strong> (analizada por{' '}
                    <strong>
                      {tiktokInfo.analysisMode === 'video'
                        ? 'video + audio'
                        : tiktokInfo.analysisMode === 'audio'
                        ? 'audio + descripción'
                        : 'descripción'}
                    </strong>
                    ).
                  </span>
                  <a
                    href={tiktokInfo.originalUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      color: 'var(--accent-pistachio)',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    Abrir TikTok <ExternalLink size={13} />
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* GENERATED, ADAPTED OR TIKTOK RECIPE PREVIEW */}
      {(activeTab === 'create' || activeTab === 'adapt' || activeTab === 'tiktok') && generatedRecipe && (
        <div className="surface-panel" style={{ marginTop: 22 }}>
          {generatedRecipe.imageUrl && (
            <div className="detail-hero" style={{ height: 220, marginBottom: 16 }}>
              <img src={generatedRecipe.imageUrl} alt={generatedRecipe.title} />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowImagePicker(true)}
                style={{
                  position: 'absolute',
                  bottom: 10,
                  right: 10,
                  background: 'rgba(255, 255, 255, 0.92)',
                  backdropFilter: 'blur(6px)',
                }}
              >
                <ImageIcon size={14} /> Cambiar / Regenerar foto
              </button>
            </div>
          )}

          {showImagePicker && (
            <ImagePickerModal
              initialQuery={generatedRecipe.title}
              program={generatedRecipe.program}
              currentImageUrl={generatedRecipe.imageUrl}
              onSelect={(url) => {
                setGeneratedRecipe({ ...generatedRecipe, imageUrl: url });
                setSavedNotice(false);
              }}
              onClose={() => setShowImagePicker(false)}
            />
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 16,
              paddingBottom: 14,
              borderBottom: '1px solid var(--border-subtle)',
            }}
          >
            <div>
              <span className="mini-tag ai" style={{ marginBottom: 6, display: 'inline-block' }}>
                {generatedRecipe.program} · Deluxe 24 oz
              </span>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', margin: '2px 0' }}>
                {generatedRecipe.title}
              </h2>
              <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.9rem' }}>
                {generatedRecipe.subtitle}
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {activeTab === 'create' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleRandomGenerate}
                  disabled={loading}
                >
                  {loading ? <Loader2 size={15} className="spin" /> : <Dices size={15} />}
                  Otro Random
                </button>
              )}
              <button
                type="button"
                className={`btn ${savedNotice ? 'btn-secondary' : 'btn-primary'}`}
                onClick={handleSaveGenerated}
                disabled={savedNotice}
              >
                {savedNotice ? <CheckCircle2 size={16} /> : <BookmarkPlus size={16} />}
                {savedNotice ? 'Guardada en tu recetario' : 'Guardar en mi Recetario'}
              </button>
            </div>
          </div>

          <div className="detail-columns">
            <div>
              <h3 className="section-heading">Ingredientes (24 oz)</h3>
              <ul className="ingredient-list">
                {generatedRecipe.ingredients.map((ing) => (
                  <li key={ing.id} className="ingredient-item" style={{ cursor: 'default' }}>
                    <span className="ingredient-qty">
                      {ing.amount} {ing.unit}
                    </span>
                    <span>
                      {ing.item}
                      {ing.group !== 'base' && (
                        <em style={{ marginLeft: 6, color: 'var(--ink-muted)', fontSize: '0.78rem' }}>
                          ({ing.group})
                        </em>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="section-heading">Pasos Deluxe</h3>
              <ol className="step-list">
                {generatedRecipe.steps.map((s, idx) => (
                  <li key={idx} className="step-item">
                    <span className="step-num">{idx + 1}</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
              {generatedRecipe.notes && (
                <p
                  style={{
                    marginTop: 14,
                    padding: '12px 14px',
                    background: 'var(--bg-linen)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.86rem',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <strong>Nota del Chef:</strong> {generatedRecipe.notes}
                </p>
              )}
            </div>
          </div>

          <div className="macro-grid" style={{ marginTop: 16 }}>
            <div className="macro-cell">
              <div className="macro-num">{generatedRecipe.macros.calories}</div>
              <div className="macro-lbl">kcal (vaso)</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num" style={{ color: 'var(--accent-pistachio)' }}>
                {generatedRecipe.macros.protein} g
              </div>
              <div className="macro-lbl">Proteína</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num">{generatedRecipe.macros.carbs} g</div>
              <div className="macro-lbl">Carbos</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num">{generatedRecipe.macros.fat} g</div>
              <div className="macro-lbl">Grasas</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num">{generatedRecipe.macros.sugar} g</div>
              <div className="macro-lbl">Azúcar</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TEXTURE DOCTOR */}
      {activeTab === 'texture' && (
        <div className="surface-panel">
          <div className="form-grid">
            <div className="field">
              <span className="field-label">¿Qué le pasó a tu helado?</span>
              <div className="tag-row">
                {SYMPTOMS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`chip ${symptom === s ? 'active' : ''}`}
                    onClick={() => setSymptom(s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tex-details">
                Cuéntanos qué ingredientes usaste y qué programa corriste (opcional)
              </label>
              <textarea
                id="tex-details"
                className="textarea"
                placeholder="Ej. Usé leche de almendra, 1 scoop de proteína whey y edulcorante. Lo corrí en Ice Cream."
                value={textureDetails}
                onChange={(e) => setTextureDetails(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => handleDiagnose(false)}
                disabled={loading || !hasApiKey}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Stethoscope size={16} />}
                {loading ? 'Analizando textura...' : 'Diagnosticar con Gemini'}
              </button>
              {!hasApiKey && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleDiagnose(true)}
                  disabled={loading}
                >
                  Ver diagnóstico Demo
                </button>
              )}
            </div>
          </div>

          {diagnosis && (
            <div style={{ marginTop: 22, paddingTop: 20, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ marginBottom: 16 }}>
                <span className="mini-tag ai">Causa probable</span>
                {diagnosis.recommendedProgram && (
                  <span className="mini-tag protein" style={{ marginLeft: 8 }}>
                    Programa ideal: {diagnosis.recommendedProgram}
                  </span>
                )}
                <p style={{ marginTop: 8, marginBottom: 0 }}>{diagnosis.cause}</p>
              </div>

              <div className="detail-columns">
                <div>
                  <h3 className="section-heading">Cómo salvarlo AHORA MISMO</h3>
                  <ol className="step-list">
                    {diagnosis.immediateFix.map((fix, i) => (
                      <li key={i} className="step-item">
                        <span className="step-num">{i + 1}</span>
                        <span>{fix}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div>
                  <h3 className="section-heading">Para que salga perfecto la próxima vez</h3>
                  <ul className="ingredient-list">
                    {diagnosis.nextBatchTips.map((tip, i) => (
                      <li key={i} className="ingredient-item" style={{ cursor: 'default' }}>
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: MACRO CALCULATOR */}
      {activeTab === 'macros' && (
        <div className="surface-panel">
          <div className="form-grid">
            <div className="field">
              <label className="field-label" htmlFor="macro-list">
                Lista de ingredientes de tu vaso Ninja Creami Deluxe
              </label>
              <textarea
                id="macro-list"
                className="textarea"
                rows={4}
                placeholder={'400 ml leche descremada\n35 g proteína whey vainilla\n15 g cacao sin azúcar\n2 galletas Oreo'}
                value={macroIngredients}
                onChange={(e) => setMacroIngredients(e.target.value)}
              />
            </div>

            <div className="field" style={{ maxWidth: 220 }}>
              <label className="field-label" htmlFor="macro-serv">
                ¿En cuántas porciones lo divides?
              </label>
              <input
                id="macro-serv"
                type="number"
                min={1}
                max={8}
                className="input"
                value={macroServings}
                onChange={(e) => setMacroServings(Math.max(1, Number(e.target.value)))}
              />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => handleCalcMacros(false)}
                disabled={loading || !hasApiKey}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Calculator size={16} />}
                {loading ? 'Calculando...' : 'Calcular Macros con Gemini'}
              </button>
              {!hasApiKey && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => handleCalcMacros(true)}
                  disabled={loading}
                >
                  Ver cálculo Demo
                </button>
              )}
            </div>
          </div>

          {macroResult && (
            <div style={{ marginTop: 22, paddingTop: 20, borderTop: '1px solid var(--border-subtle)' }}>
              <h3 className="section-heading">Total del Vaso Completo (24 oz)</h3>
              <div className="macro-grid" style={{ marginBottom: 16 }}>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.totalPint.calories}</div>
                  <div className="macro-lbl">kcal</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num" style={{ color: 'var(--accent-pistachio)' }}>
                    {macroResult.totalPint.protein} g
                  </div>
                  <div className="macro-lbl">Proteína</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.totalPint.carbs} g</div>
                  <div className="macro-lbl">Carbos</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.totalPint.fat} g</div>
                  <div className="macro-lbl">Grasas</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.totalPint.sugar} g</div>
                  <div className="macro-lbl">Azúcar</div>
                </div>
              </div>

              <h3 className="section-heading">Por Porción (1 / {macroResult.servings} del vaso)</h3>
              <div className="macro-grid" style={{ marginBottom: 16 }}>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.perServing.calories}</div>
                  <div className="macro-lbl">kcal</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num" style={{ color: 'var(--accent-pistachio)' }}>
                    {macroResult.perServing.protein} g
                  </div>
                  <div className="macro-lbl">Proteína</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.perServing.carbs} g</div>
                  <div className="macro-lbl">Carbos</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.perServing.fat} g</div>
                  <div className="macro-lbl">Grasas</div>
                </div>
                <div className="macro-cell">
                  <div className="macro-num">{macroResult.perServing.sugar} g</div>
                  <div className="macro-lbl">Azúcar</div>
                </div>
              </div>

              <div className="callout success" style={{ marginBottom: 0 }}>
                <div>
                  <strong>Tip para mejorar tus macros:</strong> {macroResult.healthierSwap}
                  <div style={{ fontSize: '0.8rem', marginTop: 4, opacity: 0.85 }}>{macroResult.notes}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
