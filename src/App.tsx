import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CloudOff,
  Compass,
  Dices,
  Heart,
  LogIn,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
} from 'lucide-react';
import type { AppSettings, DeluxeProgram, Recipe } from './types/recipe';
import { DELUXE_PROGRAMS } from './types/recipe';
import { DISCOVERY_IDEAS } from './data/starterRecipes';
import {
  deleteRecipeFromCloud,
  isCloudConfigured,
  loadLocalRecipes,
  loadSettings,
  pushRecipeToCloud,
  registerWithEmail,
  saveLocalRecipes,
  saveSettings,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  syncAllWithCloud,
  rememberDeletedRecipe,
  switchLocalOwner,
  type CloudUser,
} from './services/storageService';
import { calculateMacros } from './services/geminiService';
import { sanitizeRecipes } from './services/recipeSanitizer';
import {
  checkGitHubReleaseUpdate,
  isNativeAndroid,
  watchPWAUpdates,
  type ReleaseUpdateInfo,
} from './services/updateService';
import { RecipeDetailModal } from './components/RecipeDetailModal';
import { RecipeEditorModal } from './components/RecipeEditorModal';
import { AIStudioView } from './components/AIStudioView';
import { SettingsView } from './components/SettingsView';
import { UpdateBanner } from './components/UpdateBanner';
import { RecipeActionMenu } from './components/RecipeActionMenu';
import { useLongPress } from './useLongPress';
import { CustomSelect } from './components/CustomSelect';
import { ConfirmDialog } from './components/ConfirmDialog';

type ActiveTab = 'library' | 'explore' | 'ai' | 'settings';
type SortOption = 'recent' | 'rating' | 'protein' | 'calories';

/** Lowercase without accents, so "proteina" finds "Proteína". */
const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('library');
  const [recipes, setRecipes] = useState<Recipe[]>(() => loadLocalRecipes());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  // Library filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProgram, setSelectedProgram] = useState<DeluxeProgram | 'Todos'>('Todos');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyHighProtein, setOnlyHighProtein] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('recent');

  // Modals & AI handoff
  const [viewingRecipeId, setViewingRecipeId] = useState<string | null>(null);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);

  const [menuRecipeId, setMenuRecipeId] = useState<string | null>(null);
  const [deletingRecipe, setDeletingRecipe] = useState<Recipe | null>(null);
  const cardPress = useLongPress(setMenuRecipeId, setViewingRecipeId);

  // Auth, sync & update status
  const [currentUser, setCurrentUser] = useState<CloudUser | null>(null);
  const [syncState, setSyncState] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [isCalculatingMacros, setIsCalculatingMacros] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pwaUpdateReady, setPwaUpdateReady] = useState(false);
  const [releaseUpdate, setReleaseUpdate] = useState<ReleaseUpdateInfo | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  // Watch for PWA Service Worker updates & check GitHub Releases for newer APK/app versions
  useEffect(() => {
    const stopWatchingPWA = watchPWAUpdates(() => {
      setPwaUpdateReady(true);
      setUpdateDismissed(false);
    });
    checkGitHubReleaseUpdate().then((info) => {
      if (info.hasUpdate) {
        setReleaseUpdate(info);
        setUpdateDismissed(false);
      }
    });
    return () => stopWatchingPWA();
  }, []);

  const handleCheckUpdates = async (): Promise<string> => {
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
        if (reg?.waiting) {
          setPwaUpdateReady(true);
          setUpdateDismissed(false);
          return '¡Nueva actualización lista! Pulsa el banner superior para aplicar.';
        }
      } catch {
        // continue to GitHub check
      }
    }
    const info = await checkGitHubReleaseUpdate();
    if (info.hasUpdate) {
      setReleaseUpdate(info);
      setUpdateDismissed(false);
      return `¡Nueva versión v${info.latestVersion} disponible!`;
    }
    return `Ya tienes la última versión (v${info.currentVersion}).`;
  };

  // Persist locally whenever recipes change
  useEffect(() => {
    if (!saveLocalRecipes(recipes)) {
      showToast('Sin espacio: este cambio no se guardó. Exporta un respaldo y borra algunas fotos.');
    }
  }, [recipes]);

  // Show the signed-in account's own recipes, never another account's.
  const adoptAccount = (uid: string) => {
    const switched = switchLocalOwner(uid);
    if (switched) setRecipes(switched);
  };

  // Subscribe to Firebase Google Authentication whenever Firebase settings change
  useEffect(() => {
    if (!isCloudConfigured(settings)) {
      setCurrentUser(null);
      setSyncState('local');
      return;
    }
    const unsub = subscribeToAuth(settings, (user) => {
      try {
        if (user) adoptAccount(user.uid);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'No se pudo cambiar de cuenta.');
        signOutUser(settings).catch(() => {});
        return;
      }
      setCurrentUser(user);
      if (user && settings.autoSync) {
        setSyncState('syncing');
        syncAllWithCloud(settings, user.uid)
          .then(({ merged }) => {
            setRecipes(merged);
            setSyncState('synced');
          })
          .catch(() => setSyncState('error'));
      } else {
        setSyncState('local');
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.firebaseProjectId, settings.firebaseApiKey]);

  const handleSignInGoogle = async () => {
    try {
      const user = await signInWithGoogle(settings);
      adoptAccount(user.uid);
      setCurrentUser(user);
      showToast(`¡Hola, ${user.displayName}! Sincronizando tus recetas...`);
      setSyncState('syncing');
      const { merged, pushed, pulled } = await syncAllWithCloud(settings, user.uid);
      setRecipes(merged);
      setSyncState('synced');
      showToast(`Cuenta conectada (${pushed} subidas, ${pulled} descargadas)`);
    } catch (err) {
      setSyncState('error');
      showToast(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
      throw err;
    }
  };

  const handleSignInEmail = async (email: string, password: string) => {
    try {
      const user = await signInWithEmail(settings, email, password);
      adoptAccount(user.uid);
      setCurrentUser(user);
      setSyncState('syncing');
      const { merged, pushed, pulled } = await syncAllWithCloud(settings, user.uid);
      setRecipes(merged);
      setSyncState('synced');
      showToast(`¡Hola, ${user.displayName}! (${pushed} subidas, ${pulled} descargadas)`);
    } catch (err) {
      setSyncState('error');
      throw err;
    }
  };

  const handleRegisterEmail = async (email: string, password: string) => {
    try {
      const user = await registerWithEmail(settings, email, password);
      adoptAccount(user.uid);
      setCurrentUser(user);
      setSyncState('syncing');
      const { merged, pushed, pulled } = await syncAllWithCloud(settings, user.uid);
      setRecipes(merged);
      setSyncState('synced');
      showToast(`Cuenta creada (${pushed} subidas, ${pulled} descargadas)`);
    } catch (err) {
      setSyncState('error');
      throw err;
    }
  };

  const handleSignOut = async () => {
    await signOutUser(settings);
    setCurrentUser(null);
    setSyncState('local');
    showToast('Sesión cerrada (tus recetas siguen guardadas localmente)');
  };

  const handleSyncNow = async (silent = false) => {
    if (!isCloudConfigured(settings) || !currentUser) return;
    setSyncState('syncing');
    try {
      const { merged, pushed, pulled } = await syncAllWithCloud(settings, currentUser.uid);
      setRecipes(merged);
      setSyncState('synced');
      if (!silent) {
        showToast(`Sincronizado con tu cuenta (${pushed} subidas, ${pulled} descargadas)`);
      }
    } catch (err) {
      setSyncState('error');
      if (!silent) {
        showToast(err instanceof Error ? `Error de nube: ${err.message}` : 'Error al sincronizar.');
      }
    }
  };

  const handleSaveSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const syncSingleRecipe = async (recipe: Recipe) => {
    if (isCloudConfigured(settings) && settings.autoSync && currentUser) {
      setSyncState('syncing');
      try {
        await pushRecipeToCloud(recipe, settings, currentUser.uid);
        setSyncState('synced');
      } catch {
        setSyncState('error');
      }
    }
  };

  const handleSaveRecipe = (recipe: Recipe) => {
    setRecipes((prev) => {
      const exists = prev.some((r) => r.id === recipe.id);
      return exists ? prev.map((r) => (r.id === recipe.id ? recipe : r)) : [recipe, ...prev];
    });
    setIsEditorOpen(false);
    setEditingRecipe(null);
    showToast(`"${recipe.title}" guardada en tu recetario`);
    syncSingleRecipe(recipe);
  };

  const handleDeleteRecipe = async (id: string) => {
    rememberDeletedRecipe(id);
    setRecipes((prev) => prev.filter((r) => r.id !== id));
    setViewingRecipeId(null);
    showToast('Receta eliminada');
    if (isCloudConfigured(settings) && settings.autoSync && currentUser) {
      try {
        await deleteRecipeFromCloud(id, settings, currentUser.uid);
      } catch {
        setSyncState('error');
      }
    }
  };

  // Build the new recipe outside setState so the same object can be sent to the cloud.
  const patchRecipe = (id: string, patch: (r: Recipe) => Partial<Recipe>) => {
    const current = recipes.find((r) => r.id === id);
    if (!current) return false;
    const updated: Recipe = { ...current, ...patch(current), updatedAt: new Date().toISOString() };
    setRecipes((prev) => prev.map((r) => (r.id === id ? updated : r)));
    syncSingleRecipe(updated);
    return true;
  };

  const handleToggleFavorite = (id: string) => {
    patchRecipe(id, (r) => ({ isFavorite: !r.isFavorite }));
  };

  const handleRateRecipe = (id: string, rating: number) => {
    patchRecipe(id, () => ({ rating }));
  };

  const handleUpdateRecipeImage = (id: string, imageUrl: string) => {
    if (patchRecipe(id, () => ({ imageUrl }))) showToast('Foto de receta actualizada');
  };

  const handleEstimateMacrosForEditor = async (ingredientsText: string, servings: number) => {
    try {
      const res = await calculateMacros(
        settings.geminiApiKey,
        settings.geminiModel,
        ingredientsText,
        servings
      );
      showToast('Macros estimados con Gemini IA');
      return res.totalPint;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al estimar macros');
      return null;
    }
  };

  const handleRecalculateMacros = async (recipe: Recipe) => {
    const lines = recipe.ingredients.map((i) => `${i.amount} ${i.unit} ${i.item}`).join('\n');
    setIsCalculatingMacros(true);
    try {
      const res = await calculateMacros(
        settings.geminiApiKey,
        settings.geminiModel,
        lines,
        recipe.servings
      );
      const updated: Recipe = {
        ...recipe,
        macros: res.totalPint,
        updatedAt: new Date().toISOString(),
      };
      setRecipes((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      showToast('Macros actualizados con Gemini IA');
      syncSingleRecipe(updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al recalcular macros');
    } finally {
      setIsCalculatingMacros(false);
    }
  };

  const handleImportRecipes = (imported: unknown[]) => {
    const valid = sanitizeRecipes(imported).map((r) => ({
      ...r,
      // Importing is a fresh edit, so it wins over an earlier deletion.
      updatedAt: new Date().toISOString(),
    }));
    setRecipes((prev) => {
      const byId = new Map(prev.map((r) => [r.id, r]));
      for (const rec of valid) byId.set(rec.id, rec);
      return Array.from(byId.values());
    });
    const skipped = imported.length - valid.length;
    showToast(
      `${valid.length} recetas importadas${skipped ? ` (${skipped} omitidas por estar incompletas)` : ''}`
    );
  };

  const filteredRecipes = useMemo(() => {
    const q = fold(searchQuery.trim());
    return recipes
      .filter((r) => {
        if (selectedProgram !== 'Todos' && r.program !== selectedProgram) return false;
        if (onlyFavorites && !r.isFavorite) return false;
        if (onlyHighProtein && r.macros.protein < 25 && !r.tags.includes('Alto en Proteína')) return false;
        if (!q) return true;
        const inTitle = fold(r.title).includes(q) || fold(r.subtitle).includes(q);
        const inTags = r.tags.some((t) => fold(t).includes(q));
        const inIngredients = r.ingredients.some((i) => fold(i.item).includes(q));
        return inTitle || inTags || inIngredients || fold(r.program).includes(q);
      })
      .sort((a, b) => {
        if (sortBy === 'rating') return b.rating - a.rating;
        if (sortBy === 'protein') return b.macros.protein - a.macros.protein;
        if (sortBy === 'calories') return a.macros.calories - b.macros.calories;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [recipes, searchQuery, selectedProgram, onlyFavorites, onlyHighProtein, sortBy]);

  const viewingRecipe = useMemo(
    () => recipes.find((r) => r.id === viewingRecipeId) || null,
    [recipes, viewingRecipeId]
  );

  const menuRecipe = recipes.find((r) => r.id === menuRecipeId) || null;

  const handleEditRecipe = (recipe: Recipe) => {
    setViewingRecipeId(null);
    setEditingRecipe(recipe);
    setIsEditorOpen(true);
  };

  const handleDuplicateRecipe = (recipe: Recipe) => {
    const now = new Date().toISOString();
    const copy: Recipe = {
      ...recipe,
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${recipe.title} (copia)`,
      isFavorite: false,
      rating: 0,
      createdAt: now,
      updatedAt: now,
    };
    setRecipes((prev) => [copy, ...prev]);
    showToast('Receta duplicada');
    syncSingleRecipe(copy);
  };

  const handleShareRecipe = async (recipe: Recipe) => {
    const text = [
      `${recipe.title} (Ninja Creami Deluxe, ${recipe.program})`,
      '',
      'Ingredientes:',
      ...recipe.ingredients.map((i) => `- ${[i.amount, i.unit, i.item].filter(Boolean).join(' ')}`),
      '',
      'Preparación:',
      ...recipe.steps.map((step, n) => `${n + 1}. ${step}`),
    ].join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: recipe.title, text });
      } else {
        await navigator.clipboard.writeText(text);
        showToast('Receta copiada: pégala donde quieras');
      }
    } catch (err) {
      // Closing the share dialog is not an error.
      if (!(err instanceof Error && err.name === 'AbortError')) {
        showToast('No se pudo compartir la receta.');
      }
    }
  };

  const launchIdeaInAI = (ideaPrompt: string) => {
    setAiInitialPrompt(ideaPrompt);
    setActiveTab('ai');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={() => setActiveTab('library')}>
            <img src="/icons/icon-192.png" alt="Creami Atelier" className="brand-mark" />
            <div>
              <div className="brand-name">Creami Atelier</div>
              <div className="brand-sub">Ninja Creami Deluxe · 24 oz</div>
            </div>
          </button>

          <nav className="desktop-nav" aria-label="Navegación principal">
            <button
              type="button"
              id="nav-library"
              className={`nav-tab ${activeTab === 'library' ? 'active' : ''}`}
              onClick={() => setActiveTab('library')}
            >
              <BookOpen size={16} /> Recetario
            </button>
            <button
              type="button"
              id="nav-explore"
              className={`nav-tab ${activeTab === 'explore' ? 'active' : ''}`}
              onClick={() => setActiveTab('explore')}
            >
              <Compass size={16} /> Explorar
            </button>
            <button
              type="button"
              id="nav-ai"
              className={`nav-tab ${activeTab === 'ai' ? 'active' : ''}`}
              onClick={() => setActiveTab('ai')}
            >
              <Sparkles size={16} /> Chef IA
            </button>
            <button
              type="button"
              id="nav-settings"
              className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Settings size={16} /> Ajustes
            </button>
          </nav>

          <div className="topbar-actions">
            {currentUser ? (
              <button
                type="button"
                className={`sync-indicator ${syncState === 'synced' ? 'synced' : syncState === 'error' ? 'error' : ''}`}
                onClick={() => handleSyncNow(false)}
                title={`${currentUser.email} — Clic para sincronizar`}
              >
                {currentUser.photoURL && (
                  <img
                    src={currentUser.photoURL}
                    alt={currentUser.displayName}
                    style={{ width: 18, height: 18, borderRadius: '50%', objectFit: 'cover' }}
                  />
                )}
                <span>
                  {syncState === 'syncing'
                    ? 'Sincronizando...'
                    : syncState === 'error'
                    ? 'Error nube'
                    : currentUser.displayName.split(' ')[0]}
                </span>
              </button>
            ) : isCloudConfigured(settings) ? (
              <button
                type="button"
                className="sync-indicator"
                onClick={() => (isNativeAndroid() ? setActiveTab('settings') : handleSignInGoogle())}
                title="Iniciar sesión"
              >
                <LogIn size={14} />
                <span>Entrar</span>
              </button>
            ) : (
              <button
                type="button"
                className="sync-indicator"
                onClick={() => setActiveTab('settings')}
                title="Configurar cuenta de Google y nube gratis"
              >
                <CloudOff size={14} />
                <span>Local</span>
              </button>
            )}
            <button
              type="button"
              id="btn-new-recipe"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEditingRecipe(null);
                setIsEditorOpen(true);
              }}
            >
              <Plus size={16} /> Nueva
            </button>
          </div>
        </div>
      </header>

      {!updateDismissed && (
        <UpdateBanner
          pwaUpdateReady={pwaUpdateReady}
          releaseUpdate={releaseUpdate}
          onDismiss={() => setUpdateDismissed(true)}
        />
      )}

      <main className="main-content">
        {/* VIEW 1: MY RECIPE LIBRARY */}
        {activeTab === 'library' && (
          <section aria-label="Mi Recetario Ninja Creami Deluxe">
            <div className="page-header">
              <div>
                <h1 className="page-title">Tu Recetario Deluxe</h1>
                <p className="page-lead">
                  {recipes.length} {recipes.length === 1 ? 'receta guardada' : 'recetas guardadas'} para vasos de 24 oz (710 ml). Busca por sabor, ingrediente o programa.
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setActiveTab('ai')}
                >
                  <Dices size={16} /> Random
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  onClick={() => setActiveTab('ai')}
                >
                  <Sparkles size={16} /> Crear con Chef IA
                </button>
              </div>
            </div>

            <div className="toolbar">
              <div className="toolbar-row">
                <div className="search-box">
                  <Search size={17} />
                  <input
                    id="recipe-search"
                    type="search"
                    className="search-input"
                    placeholder="Buscar por sabor, ingrediente (ej. pistacho, proteína, mango)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <CustomSelect<SortOption>
                  ariaLabel="Ordenar recetas"
                  title="Ordenar recetas"
                  variant="pill"
                  value={sortBy}
                  onChange={(val) => setSortBy(val)}
                  options={[
                    { value: 'recent', label: 'Más recientes' },
                    { value: 'rating', label: 'Mejor valoradas' },
                    { value: 'protein', label: 'Más proteína' },
                    { value: 'calories', label: 'Menos calorías' },
                  ]}
                />
              </div>

              <div className="chips-scroll" role="group" aria-label="Filtros por programa y estilo">
                <button
                  type="button"
                  className={`chip ${selectedProgram === 'Todos' && !onlyFavorites && !onlyHighProtein ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedProgram('Todos');
                    setOnlyFavorites(false);
                    setOnlyHighProtein(false);
                  }}
                >
                  Todos ({recipes.length})
                </button>
                <button
                  type="button"
                  className={`chip ${onlyFavorites ? 'active' : ''}`}
                  onClick={() => setOnlyFavorites((v) => !v)}
                >
                  <Heart size={13} /> Favoritos
                </button>
                <button
                  type="button"
                  className={`chip ${onlyHighProtein ? 'active' : ''}`}
                  onClick={() => setOnlyHighProtein((v) => !v)}
                >
                  +25g Proteína
                </button>
                {DELUXE_PROGRAMS.map((prog) => (
                  <button
                    key={prog}
                    type="button"
                    className={`chip ${selectedProgram === prog ? 'active' : ''}`}
                    onClick={() => setSelectedProgram((curr) => (curr === prog ? 'Todos' : prog))}
                  >
                    {prog}
                  </button>
                ))}
              </div>
            </div>

            {filteredRecipes.length === 0 ? (
              <div className="empty-state">
                <p style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', margin: '0 0 8px', color: 'var(--ink-primary)' }}>
                  No encontramos recetas con ese filtro
                </p>
                <p style={{ margin: '0 0 18px', fontSize: '0.9rem' }}>
                  Prueba limpiando la búsqueda o pídele a Google Gemini que invente una nueva para tu Ninja Creami Deluxe.
                </p>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedProgram('Todos');
                      setOnlyFavorites(false);
                      setOnlyHighProtein(false);
                    }}
                  >
                    Limpiar filtros
                  </button>
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={() => launchIdeaInAI(searchQuery ? `Crea una receta Deluxe 24 oz de ${searchQuery}` : '')}
                  >
                    <Sparkles size={15} /> Inventarla con IA
                  </button>
                </div>
              </div>
            ) : (
              <div className="recipe-grid">
                {filteredRecipes.map((recipe) => (
                  <article
                    key={recipe.id}
                    className="recipe-card"
                    {...cardPress(recipe.id)}
                  >
                    <div className="recipe-media">
                      <img
                        src={recipe.imageUrl || '/images/pistachio-gelato.jpg'}
                        alt={recipe.title}
                        loading="lazy"
                      />
                      <span className="recipe-program-tag">{recipe.program}</span>
                      <button
                        type="button"
                        className={`fav-btn ${recipe.isFavorite ? 'is-fav' : ''}`}
                        aria-label="Marcar favorito"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFavorite(recipe.id);
                        }}
                      >
                        <Heart size={16} fill={recipe.isFavorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <div className="recipe-body">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <h2 className="recipe-title">{recipe.title}</h2>
                        {recipe.rating > 0 && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              color: '#B87C24',
                              flexShrink: 0,
                            }}
                          >
                            <Star size={13} fill="#D48A29" color="#D48A29" /> {recipe.rating}
                          </span>
                        )}
                      </div>

                      {recipe.subtitle && <p className="recipe-subtitle">{recipe.subtitle}</p>}

                      <div className="tag-row">
                        {recipe.source === 'ai' && <span className="mini-tag ai">Chef IA</span>}
                        {recipe.tags.slice(0, 2).map((tag) => (
                          <span key={tag} className={`mini-tag ${tag.includes('Proteína') ? 'protein' : ''}`}>
                            {tag}
                          </span>
                        ))}
                      </div>

                      <div className="macro-strip">
                        <span>
                          <strong>{recipe.macros.calories}</strong> kcal
                        </span>
                        <span>
                          <strong>{recipe.macros.protein}g</strong> prot
                        </span>
                        <span style={{ marginLeft: 'auto', fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                          {recipe.servings} porc.
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* VIEW 2: EXPLORE NEW RECIPES */}
        {activeTab === 'explore' && (
          <section aria-label="Explorar nuevas ideas para Ninja Creami Deluxe">
            <div className="page-header">
              <div>
                <h1 className="page-title">Explorar Nuevas Recetas</h1>
                <p className="page-lead">
                  Ideas virales y exclusivas para los {DELUXE_PROGRAMS.length} programas de la Ninja Creami Deluxe. Toca cualquiera para generarla al instante con medidas exactas de 24 oz.
                </p>
              </div>
            </div>

            <div className="idea-grid">
              {DISCOVERY_IDEAS.map((idea) => (
                <div key={idea.id} className="idea-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className="mini-tag ai">{idea.program}</span>
                    <span className="mini-tag protein">{idea.badge}</span>
                  </div>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.22rem', margin: '4px 0 0' }}>
                    {idea.title}
                  </h2>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)', flex: 1 }}>
                    {idea.description}
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'flex-start', marginTop: 6 }}
                    onClick={() => launchIdeaInAI(idea.prompt)}
                  >
                    <Sparkles size={14} /> Generar receta 24 oz
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* VIEW 3: GEMINI AI STUDIO */}
        {/* Stays mounted so an unsaved generated recipe is not lost when changing screens. */}
        <div hidden={activeTab !== 'ai'}>
          <AIStudioView
            settings={settings}
            existingRecipeTitles={recipes.map((r) => r.title)}
            initialPrompt={aiInitialPrompt}
            onClearInitialPrompt={() => setAiInitialPrompt(undefined)}
            onSaveRecipe={handleSaveRecipe}
            onOpenSettings={() => setActiveTab('settings')}
          />
        </div>

        {/* VIEW 4: SETTINGS & CLOUD */}
        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            recipes={recipes}
            currentUser={currentUser}
            onSaveSettings={handleSaveSettings}
            onSignInGoogle={handleSignInGoogle}
            onSignInEmail={handleSignInEmail}
            onRegisterEmail={handleRegisterEmail}
            onSignOut={handleSignOut}
            onSyncNow={() => handleSyncNow(false)}
            onCheckUpdates={handleCheckUpdates}
            onImportRecipes={handleImportRecipes}
            isSyncing={syncState === 'syncing'}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-nav" aria-label="Navegación móvil">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'library' ? 'active' : ''}`}
          onClick={() => setActiveTab('library')}
        >
          <BookOpen size={20} />
          <span>Recetario</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'explore' ? 'active' : ''}`}
          onClick={() => setActiveTab('explore')}
        >
          <Compass size={20} />
          <span>Explorar</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => setActiveTab('ai')}
        >
          <Sparkles size={20} />
          <span>Chef IA</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          <Settings size={20} />
          <span>Ajustes</span>
        </button>
      </nav>

      {/* Modals */}
      {viewingRecipe && (
        <RecipeDetailModal
          recipe={viewingRecipe}
          onClose={() => setViewingRecipeId(null)}
          onEdit={handleEditRecipe}
          onDelete={handleDeleteRecipe}
          onToggleFavorite={handleToggleFavorite}
          onRate={handleRateRecipe}
          onUpdateImage={handleUpdateRecipeImage}
          onRecalculateMacros={handleRecalculateMacros}
          isCalculatingMacros={isCalculatingMacros}
        />
      )}

      {menuRecipe && (
        <RecipeActionMenu
          recipe={menuRecipe}
          onClose={() => setMenuRecipeId(null)}
          onOpen={(r) => setViewingRecipeId(r.id)}
          onToggleFavorite={(r) => handleToggleFavorite(r.id)}
          onEdit={handleEditRecipe}
          onDuplicate={handleDuplicateRecipe}
          onShare={handleShareRecipe}
          onDelete={(r) => setDeletingRecipe(r)}
        />
      )}

      <ConfirmDialog
        open={Boolean(deletingRecipe)}
        variant="danger"
        title="Eliminar receta"
        message={
          deletingRecipe
            ? `¿Seguro que quieres eliminar "${deletingRecipe.title}" de tu recetario? Esta acción no se puede deshacer.`
            : ''
        }
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        onCancel={() => setDeletingRecipe(null)}
        onConfirm={() => {
          if (deletingRecipe) {
            handleDeleteRecipe(deletingRecipe.id);
          }
          setDeletingRecipe(null);
        }}
      />

      {isEditorOpen && (
        <RecipeEditorModal
          initialRecipe={editingRecipe}
          onSave={handleSaveRecipe}
          onClose={() => {
            setIsEditorOpen(false);
            setEditingRecipe(null);
          }}
          onEstimateMacros={handleEstimateMacrosForEditor}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
