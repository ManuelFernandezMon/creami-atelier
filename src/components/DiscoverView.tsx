import { useEffect, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Clock,
  ExternalLink,
  Globe,
  RefreshCw,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react';
import type { Recipe } from '../types/recipe';
import { DELUXE_PROGRAMS } from '../types/recipe';
import { DISCOVERY_IDEAS } from '../data/starterRecipes';
import {
  discoveredToRecipe,
  fetchDailyDiscover,
  getTodayLocalDate,
  loadCachedDailyDiscover,
  type DailyDiscoverFeed,
  type DiscoveredRecipe,
} from '../services/discoverService';
import { useDismiss } from '../hooks';

interface DiscoverViewProps {
  existingTitles: string[];
  onSaveRecipe: (recipe: Recipe) => void;
  onLaunchIdeaInAI: (prompt: string) => void;
}

function formatDateLabel(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 'Hoy';
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}

function DiscoverPreviewModal({
  item,
  isSaved,
  onClose,
  onSave,
  onCustomize,
}: {
  item: DiscoveredRecipe;
  isSaved: boolean;
  onClose: () => void;
  onSave: () => void;
  onCustomize: () => void;
}) {
  useDismiss(onClose);

  const baseIngredients = item.ingredients.filter((i) => i.group === 'base');
  const mixInIngredients = item.ingredients.filter((i) => i.group === 'mix-in');
  const respinIngredients = item.ingredients.filter((i) => i.group === 'respin');

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
    >
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="mini-tag ai">{item.program}</span>
            <span className="mini-tag">{item.sourcePlatform}</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              position: 'relative',
              borderRadius: 'var(--radius-md)',
              overflow: 'hidden',
              aspectRatio: '16 / 9',
              background: 'var(--bg-linen)',
            }}
          >
            <img
              src={item.imageUrl}
              alt={item.title}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          </div>

          <div>
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '1.55rem',
                margin: '0 0 6px',
                lineHeight: 1.2,
              }}
            >
              {item.title}
            </h2>
            <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.94rem' }}>
              {item.subtitle}
            </p>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 10,
                marginTop: 12,
                fontSize: '0.82rem',
                color: 'var(--ink-muted)',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Snowflake size={14} /> {item.freezeHours} h congelación
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Clock size={14} /> {item.respinCount} re-spin{item.respinCount === 1 ? '' : 's'}
              </span>
              {item.sourceUrl ? (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    color: 'var(--accent-terracotta)',
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  <ExternalLink size={13} /> {item.sourceName}
                </a>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Globe size={13} /> {item.sourceName}
                </span>
              )}
            </div>
          </div>

          <div className="macro-grid">
            <div className="macro-cell">
              <div className="macro-num">{item.macros.calories}</div>
              <div className="macro-lbl">kcal</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num" style={{ color: 'var(--accent-pistachio)' }}>
                {item.macros.protein} g
              </div>
              <div className="macro-lbl">Proteína</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num">{item.macros.carbs} g</div>
              <div className="macro-lbl">Carbos</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num">{item.macros.fat} g</div>
              <div className="macro-lbl">Grasas</div>
            </div>
            <div className="macro-cell">
              <div className="macro-num">{item.macros.sugar} g</div>
              <div className="macro-lbl">Azúcar</div>
            </div>
          </div>

          <div>
            <h3 className="section-heading" style={{ marginBottom: 8 }}>
              Ingredientes (vaso Deluxe 24 oz)
            </h3>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {baseIngredients.map((ing) => (
                <li key={ing.id} style={{ fontSize: '0.92rem' }}>
                  <strong>
                    {ing.amount} {ing.unit}
                  </strong>{' '}
                  {ing.item}
                </li>
              ))}
              {mixInIngredients.map((ing) => (
                <li key={ing.id} style={{ fontSize: '0.92rem' }}>
                  <span className="mini-tag ai" style={{ marginRight: 6 }}>
                    Mix-In
                  </span>
                  <strong>
                    {ing.amount} {ing.unit}
                  </strong>{' '}
                  {ing.item}
                </li>
              ))}
              {respinIngredients.map((ing) => (
                <li key={ing.id} style={{ fontSize: '0.92rem' }}>
                  <span className="mini-tag" style={{ marginRight: 6 }}>
                    Re-spin
                  </span>
                  <strong>
                    {ing.amount} {ing.unit}
                  </strong>{' '}
                  {ing.item}
                </li>
              ))}
            </ul>
          </div>

          {item.steps.length > 0 && (
            <div>
              <h3 className="section-heading" style={{ marginBottom: 8 }}>
                Preparación
              </h3>
              <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {item.steps.map((step, i) => (
                  <li key={i} style={{ fontSize: '0.91rem', color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {item.notes && (
            <div className="callout info" style={{ margin: 0 }}>
              <strong>Tip Deluxe:</strong> {item.notes}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end', paddingTop: 4 }}>
            <button type="button" className="btn btn-secondary" onClick={onCustomize}>
              <Sparkles size={15} /> Personalizar con IA
            </button>
            <button type="button" className="btn btn-primary" onClick={onSave} disabled={isSaved}>
              {isSaved ? <BookmarkCheck size={15} /> : <BookmarkPlus size={15} />}
              {isSaved ? 'Ya en tu Recetario' : 'Guardar en mi Recetario'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DiscoverView({
  existingTitles,
  onSaveRecipe,
  onLaunchIdeaInAI,
}: DiscoverViewProps) {
  const [feed, setFeed] = useState<DailyDiscoverFeed | null>(() => loadCachedDailyDiscover());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<DiscoveredRecipe | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());

  const loadFeed = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchDailyDiscover({ forceRefresh });
      setFeed(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el feed diario.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const today = getTodayLocalDate();
    if (!feed || feed.date !== today) {
      loadFeed(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isAlreadySaved = (item: DiscoveredRecipe) =>
    savedIds.has(item.id) ||
    existingTitles.some((t) => t.trim().toLowerCase() === item.title.trim().toLowerCase());

  const handleSave = (item: DiscoveredRecipe) => {
    if (isAlreadySaved(item)) return;
    onSaveRecipe(discoveredToRecipe(item));
    setSavedIds((prev) => new Set(prev).add(item.id));
  };

  return (
    <section aria-label="Explorar nuevas recetas diarias para Ninja Creami Deluxe">
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h1 className="page-title" style={{ margin: 0 }}>
              Explorar
            </h1>
            <span className="mini-tag ai">
              <Globe size={12} style={{ marginRight: 3 }} />
              {feed ? `Hoy · ${formatDateLabel(feed.date)}` : 'Diario online'}
            </span>
          </div>
          <p className="page-lead">
            Recetas reales de Ninja Creami buscadas diariamente en TikTok, Reddit e internet, adaptadas a 24 oz y listas para guardar con un toque.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => loadFeed(true)}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          {loading ? 'Buscando online...' : 'Buscar nuevas'}
        </button>
      </div>

      {/* DAILY ONLINE FEED HEADER */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 14,
        }}
      >
        <div>
          <h2 className="section-heading" style={{ margin: 0 }}>
            Tendencias de Hoy{feed?.theme ? ` · ${feed.theme}` : ''}
          </h2>
          <span style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Se renueva automáticamente cada día · Toca cualquier receta para ver ingredientes y pasos
          </span>
        </div>
      </div>

      {error && (
        <div className="callout warn" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', width: '100%' }}>
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadFeed(true)}>
              Reintentar
            </button>
          </div>
        </div>
      )}

      {/* LOADING SKELETON */}
      {loading && (!feed || feed.recipes.length === 0) ? (
        <div className="recipe-grid" style={{ marginBottom: 28 }}>
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="recipe-card" style={{ pointerEvents: 'none', opacity: 0.72 }}>
              <div
                className="recipe-media"
                style={{
                  background: 'linear-gradient(110deg, var(--bg-linen) 8%, #f8f2e8 18%, var(--bg-linen) 33%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--ink-muted)',
                  fontSize: '0.82rem',
                }}
              >
                {n === 0 ? 'Buscando recetas de hoy...' : ''}
              </div>
              <div className="recipe-body">
                <div style={{ height: 18, width: '75%', borderRadius: 8, background: 'var(--bg-linen)' }} />
                <div style={{ height: 12, width: '92%', borderRadius: 6, background: 'var(--bg-linen)', marginTop: 6 }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        feed &&
        feed.recipes.length > 0 && (
          <div className="recipe-grid" style={{ marginBottom: 32 }}>
            {feed.recipes.map((item) => {
              const saved = isAlreadySaved(item);
              return (
                <article
                  key={item.id}
                  className="recipe-card"
                  onClick={() => setPreviewItem(item)}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="recipe-media">
                    <img src={item.imageUrl} alt={item.title} loading="lazy" />
                    <span className="recipe-program-tag">{item.program}</span>
                    <span
                      style={{
                        position: 'absolute',
                        top: 10,
                        right: 10,
                        padding: '4px 9px',
                        borderRadius: 999,
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: 'rgba(30, 24, 19, 0.72)',
                        color: '#fff',
                        backdropFilter: 'blur(6px)',
                      }}
                    >
                      {item.sourcePlatform}
                    </span>
                  </div>

                  <div className="recipe-body">
                    <h3 className="recipe-title">{item.title}</h3>
                    <p className="recipe-subtitle">{item.subtitle}</p>

                    <div className="tag-row">
                      <span className="mini-tag ai">{item.badge}</span>
                      {item.tags.slice(0, 1).map((tag) => (
                        <span key={tag} className={`mini-tag ${tag.includes('Proteína') ? 'protein' : ''}`}>
                          {tag}
                        </span>
                      ))}
                    </div>

                    <div className="macro-strip">
                      <span>
                        <strong>{item.macros.calories}</strong> kcal
                      </span>
                      <span>
                        <strong>{item.macros.protein}g</strong> prot
                      </span>
                      <span style={{ marginLeft: 'auto', fontSize: '0.74rem', color: 'var(--ink-muted)' }}>
                        {item.ingredients.length} ing.
                      </span>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        marginTop: 10,
                        paddingTop: 10,
                        borderTop: '1px solid var(--border-subtle)',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className={`btn btn-sm ${saved ? 'btn-secondary' : 'btn-primary'}`}
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => handleSave(item)}
                        disabled={saved}
                      >
                        {saved ? <BookmarkCheck size={14} /> : <BookmarkPlus size={14} />}
                        {saved ? 'Guardada' : 'Guardar'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        title="Personalizar con Chef IA"
                        onClick={() => onLaunchIdeaInAI(item.prompt)}
                      >
                        <Sparkles size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {/* CURATED CLASSIC IDEAS */}
      <div style={{ marginTop: 8 }}>
        <h2 className="section-heading" style={{ marginBottom: 4 }}>
          Clásicos para Inspirarte
        </h2>
        <p style={{ margin: '0 0 14px', fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
          Ideas rápidas para los {DELUXE_PROGRAMS.length} programas de la Ninja Creami Deluxe. Toca cualquiera para crearla a tu gusto con Chef IA.
        </p>

        <div className="idea-grid">
          {DISCOVERY_IDEAS.map((idea) => (
            <div key={idea.id} className="idea-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="mini-tag ai">{idea.program}</span>
                <span className="mini-tag protein">{idea.badge}</span>
              </div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.22rem', margin: '4px 0 0' }}>
                {idea.title}
              </h3>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-secondary)', flex: 1 }}>
                {idea.description}
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'flex-start', marginTop: 6 }}
                onClick={() => onLaunchIdeaInAI(idea.prompt)}
              >
                <Sparkles size={14} /> Generar receta 24 oz
              </button>
            </div>
          ))}
        </div>
      </div>

      {previewItem && (
        <DiscoverPreviewModal
          item={previewItem}
          isSaved={isAlreadySaved(previewItem)}
          onClose={() => setPreviewItem(null)}
          onSave={() => handleSave(previewItem)}
          onCustomize={() => {
            const p = previewItem.prompt;
            setPreviewItem(null);
            onLaunchIdeaInAI(p);
          }}
        />
      )}
    </section>
  );
}
