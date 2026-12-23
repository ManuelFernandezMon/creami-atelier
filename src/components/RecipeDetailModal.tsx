import { useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  RefreshCw,
  Snowflake,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { Recipe } from '../types/recipe';
import { ImagePickerModal } from './ImagePickerModal';
import { ConfirmDialog } from './ConfirmDialog';
import { useDismiss } from '../hooks';

interface RecipeDetailModalProps {
  recipe: Recipe;
  onClose: () => void;
  onEdit: (recipe: Recipe) => void;
  onDelete: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onRate: (id: string, rating: number) => void;
  onUpdateImage: (id: string, imageUrl: string) => void;
  onRecalculateMacros: (recipe: Recipe) => Promise<void>;
  isCalculatingMacros: boolean;
}

export function RecipeDetailModal({
  recipe,
  onClose,
  onEdit,
  onDelete,
  onToggleFavorite,
  onRate,
  onUpdateImage,
  onRecalculateMacros,
  isCalculatingMacros,
}: RecipeDetailModalProps) {
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [macroMode, setMacroMode] = useState<'pint' | 'serving'>('pint');
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  useDismiss(onClose);

  const toggleIngredient = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const baseIngredients = recipe.ingredients.filter((i) => i.group === 'base');
  const respinIngredients = recipe.ingredients.filter((i) => i.group === 'respin');
  const mixInIngredients = recipe.ingredients.filter((i) => i.group === 'mix-in');

  const divisor = macroMode === 'serving' ? Math.max(1, recipe.servings) : 1;
  const displayMacros = {
    calories: Math.round(recipe.macros.calories / divisor),
    protein: Math.round(recipe.macros.protein / divisor),
    carbs: Math.round(recipe.macros.carbs / divisor),
    fat: Math.round(recipe.macros.fat / divisor),
    sugar: Math.round(recipe.macros.sugar / divisor),
  };

  const handleDelete = () => {
    setShowDeleteConfirm(true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={recipe.title}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="mini-tag ai">{recipe.program}</span>
            <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
              Deluxe 24 oz · {recipe.servings} porciones
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onToggleFavorite(recipe.id)}
              title="Favorito"
            >
              <Heart
                size={16}
                fill={recipe.isFavorite ? 'var(--accent-berry)' : 'none'}
                color={recipe.isFavorite ? 'var(--accent-berry)' : 'currentColor'}
              />
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(recipe)}>
              <Edit3 size={15} /> Editar
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete} title="Eliminar">
              <Trash2 size={15} />
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="detail-hero">
            {recipe.imageUrl && <img src={recipe.imageUrl} alt={recipe.title} />}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowImagePicker(true)}
              style={{
                position: 'absolute',
                bottom: 12,
                right: 12,
                background: 'rgba(255, 255, 255, 0.92)',
                backdropFilter: 'blur(6px)',
              }}
            >
              <ImageIcon size={14} /> Cambiar foto (IA / Gratis)
            </button>
          </div>

          {showImagePicker && (
            <ImagePickerModal
              initialQuery={recipe.title}
              program={recipe.program}
              currentImageUrl={recipe.imageUrl}
              onSelect={(url) => onUpdateImage(recipe.id, url)}
              onClose={() => setShowImagePicker(false)}
            />
          )}

          <div style={{ marginBottom: 18 }}>
            <h2
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '1.75rem',
                fontWeight: 600,
                letterSpacing: '-0.02em',
                margin: '0 0 6px',
                lineHeight: 1.15,
              }}
            >
              {recipe.title}
            </h2>
            {recipe.subtitle && (
              <p style={{ margin: '0 0 12px', color: 'var(--ink-secondary)', fontSize: '0.96rem' }}>
                {recipe.subtitle}
              </p>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }} aria-label="Calificación">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => onRate(recipe.id, star)}
                    style={{ background: 'none', border: 'none', padding: 2 }}
                    title={`Calificar ${star} estrellas`}
                  >
                    <Star
                      size={18}
                      fill={star <= recipe.rating ? '#D48A29' : 'none'}
                      color={star <= recipe.rating ? '#D48A29' : '#C5B8AA'}
                    />
                  </button>
                ))}
              </div>
              <div className="tag-row">
                {recipe.tags.map((tag) => (
                  <span key={tag} className={`mini-tag ${tag.includes('Proteína') ? 'protein' : ''}`}>
                    {tag}
                  </span>
                ))}
              </div>
              {recipe.sourceUrl && (
                <a
                  href={recipe.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm"
                  style={{ textDecoration: 'none' }}
                >
                  <ExternalLink size={14} /> Ver video original en TikTok
                </a>
              )}
            </div>
          </div>

          <div className="detail-specs">
            <div className="spec-box">
              <div className="spec-label">Programa</div>
              <div className="spec-value">{recipe.program}</div>
            </div>
            <div className="spec-box">
              <div className="spec-label">Modo Deluxe</div>
              <div className="spec-value">
                <Snowflake size={14} style={{ display: 'inline', marginRight: 5, verticalAlign: '-2px' }} />
                {recipe.spinMode === 'Full' ? 'Full (Completo)' : recipe.spinMode === 'Top' ? 'Top (Mitad sup.)' : 'Bottom (Mitad inf.)'}
              </div>
            </div>
            <div className="spec-box">
              <div className="spec-label">Congelado</div>
              <div className="spec-value">
                <Clock size={14} style={{ display: 'inline', marginRight: 5, verticalAlign: '-2px' }} />
                {recipe.freezeHours} horas
              </div>
            </div>
            <div className="spec-box">
              <div className="spec-label">Re-spin</div>
              <div className="spec-value">
                <RefreshCw size={14} style={{ display: 'inline', marginRight: 5, verticalAlign: '-2px' }} />
                {recipe.respinCount > 0 ? `${recipe.respinCount}x` : 'No requiere'}
              </div>
            </div>
          </div>

          <div className="detail-columns">
            <div>
              <h3 className="section-heading">Ingredientes (Base 24 oz)</h3>
              <ul className="ingredient-list">
                {baseIngredients.map((ing) => {
                  const isChecked = checkedIds.has(ing.id);
                  return (
                    <li
                      key={ing.id}
                      className={`ingredient-item ${isChecked ? 'checked' : ''}`}
                      onClick={() => toggleIngredient(ing.id)}
                    >
                      <span
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 5,
                          border: '1.5px solid var(--border-strong)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: 2,
                          background: isChecked ? 'var(--accent-pistachio)' : 'transparent',
                          borderColor: isChecked ? 'var(--accent-pistachio)' : 'var(--border-strong)',
                          color: '#fff',
                        }}
                      >
                        {isChecked && <Check size={12} />}
                      </span>
                      <span className="ingredient-qty">
                        {ing.amount} {ing.unit}
                      </span>
                      <span>{ing.item}</span>
                    </li>
                  );
                })}
              </ul>

              {respinIngredients.length > 0 && (
                <>
                  <h4 style={{ fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)', margin: '0 0 8px' }}>
                    Para Re-spin / Pour-in
                  </h4>
                  <ul className="ingredient-list">
                    {respinIngredients.map((ing) => (
                      <li
                        key={ing.id}
                        className={`ingredient-item ${checkedIds.has(ing.id) ? 'checked' : ''}`}
                        onClick={() => toggleIngredient(ing.id)}
                      >
                        <span className="ingredient-qty">
                          {ing.amount} {ing.unit}
                        </span>
                        <span>{ing.item}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {mixInIngredients.length > 0 && (
                <>
                  <h4 style={{ fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--ink-muted)', margin: '0 0 8px' }}>
                    Mix-Ins (Toppings)
                  </h4>
                  <ul className="ingredient-list">
                    {mixInIngredients.map((ing) => (
                      <li
                        key={ing.id}
                        className={`ingredient-item ${checkedIds.has(ing.id) ? 'checked' : ''}`}
                        onClick={() => toggleIngredient(ing.id)}
                      >
                        <span className="ingredient-qty">
                          {ing.amount} {ing.unit}
                        </span>
                        <span>{ing.item}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            <div>
              <h3 className="section-heading">Preparación Paso a Paso</h3>
              <ol className="step-list">
                {recipe.steps.map((step, idx) => (
                  <li key={idx} className="step-item">
                    <span className="step-num">{idx + 1}</span>
                    <span style={{ color: 'var(--ink-primary)', fontSize: '0.93rem' }}>{step}</span>
                  </li>
                ))}
              </ol>

              {recipe.notes && (
                <div
                  style={{
                    marginTop: 18,
                    padding: '13px 15px',
                    background: 'var(--bg-linen)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '0.88rem',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <strong style={{ color: 'var(--ink-primary)', display: 'block', marginBottom: 4 }}>
                    Notas de textura &amp; trucos Deluxe
                  </strong>
                  {recipe.notes}
                </div>
              )}
            </div>
          </div>

          <div className="macro-panel">
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: '0.92rem' }}>Información Nutricional</strong>
                <div style={{ display: 'inline-flex', background: 'var(--bg-linen)', borderRadius: 999, padding: 3 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${macroMode === 'pint' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={() => setMacroMode('pint')}
                  >
                    Vaso 24 oz
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${macroMode === 'serving' ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    onClick={() => setMacroMode('serving')}
                  >
                    1 porción (1/{recipe.servings})
                  </button>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRecalculateMacros(recipe)}
                disabled={isCalculatingMacros}
              >
                <Sparkles size={14} className={isCalculatingMacros ? 'spin' : ''} />
                {isCalculatingMacros ? 'Calculando...' : 'Recalcular con IA'}
              </button>
            </div>

            <div className="macro-grid">
              <div className="macro-cell">
                <div className="macro-num">{displayMacros.calories}</div>
                <div className="macro-lbl">kcal</div>
              </div>
              <div className="macro-cell">
                <div className="macro-num" style={{ color: 'var(--accent-pistachio)' }}>
                  {displayMacros.protein} g
                </div>
                <div className="macro-lbl">Proteína</div>
              </div>
              <div className="macro-cell">
                <div className="macro-num">{displayMacros.carbs} g</div>
                <div className="macro-lbl">Carbos</div>
              </div>
              <div className="macro-cell">
                <div className="macro-num">{displayMacros.fat} g</div>
                <div className="macro-lbl">Grasas</div>
              </div>
              <div className="macro-cell">
                <div className="macro-num">{displayMacros.sugar} g</div>
                <div className="macro-lbl">Azúcar</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={showDeleteConfirm}
        variant="danger"
        title="Eliminar receta"
        message={`¿Seguro que quieres eliminar "${recipe.title}" de tu recetario? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={() => {
          setShowDeleteConfirm(false);
          onDelete(recipe.id);
        }}
      />
    </div>
  );
}
