import { useState, type FormEvent } from 'react';
import { Image as ImageIcon, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { DeluxeProgram, Ingredient, Recipe, SpinMode } from '../types/recipe';
import { DELUXE_PROGRAMS, DIETARY_TAGS, PRESET_IMAGES } from '../types/recipe';
import { ImagePickerModal, type ImagePickerTab } from './ImagePickerModal';
import { CustomSelect } from './CustomSelect';
import { ConfirmDialog } from './ConfirmDialog';
import { useDismiss } from '../hooks';

interface RecipeEditorModalProps {
  initialRecipe?: Recipe | null;
  onSave: (recipe: Recipe) => void;
  onClose: () => void;
  onEstimateMacros: (ingredientsText: string, servings: number) => Promise<Recipe['macros'] | null>;
}

export function RecipeEditorModal({
  initialRecipe,
  onSave,
  onClose,
  onEstimateMacros,
}: RecipeEditorModalProps) {
  const [title, setTitle] = useState(initialRecipe?.title || '');
  const [subtitle, setSubtitle] = useState(initialRecipe?.subtitle || '');
  const [program, setProgram] = useState<DeluxeProgram>(initialRecipe?.program || 'Lite Ice Cream');
  const [spinMode, setSpinMode] = useState<SpinMode>(initialRecipe?.spinMode || 'Full');
  const [freezeHours, setFreezeHours] = useState(initialRecipe?.freezeHours ?? 24);
  const [respinCount, setRespinCount] = useState(initialRecipe?.respinCount ?? 1);
  const [servings, setServings] = useState(initialRecipe?.servings ?? 2);
  const [imageUrl, setImageUrl] = useState(initialRecipe?.imageUrl || PRESET_IMAGES[0].url);
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<ImagePickerTab>('gallery');
  const [notes, setNotes] = useState(initialRecipe?.notes || '');
  const [tags, setTags] = useState<string[]>(initialRecipe?.tags || []);

  const [ingredients, setIngredients] = useState<Ingredient[]>(
    initialRecipe?.ingredients.length
      ? initialRecipe.ingredients
      : [
          { id: 'ing-1', amount: '450', unit: 'ml', item: 'Leche', group: 'base' },
          { id: 'ing-2', amount: '35', unit: 'g', item: 'Proteína en polvo', group: 'base' },
        ]
  );

  const [stepsText, setStepsText] = useState(
    initialRecipe?.steps.length
      ? initialRecipe.steps.join('\n')
      : 'Mezcla todos los ingredientes de la base hasta disolver.\nVierte en el vaso Deluxe sin pasar de MAX FILL y congela plano 24 horas.\nProcesa en el programa seleccionado y haz 1 Re-spin si es necesario.'
  );

  const [calories, setCalories] = useState(initialRecipe?.macros.calories ?? 0);
  const [protein, setProtein] = useState(initialRecipe?.macros.protein ?? 0);
  const [carbs, setCarbs] = useState(initialRecipe?.macros.carbs ?? 0);
  const [fat, setFat] = useState(initialRecipe?.macros.fat ?? 0);
  const [sugar, setSugar] = useState(initialRecipe?.macros.sugar ?? 0);
  const [estimating, setEstimating] = useState(false);

  // Snapshot of every editable value, to know whether closing would lose work.
  const formState = JSON.stringify([
    title, subtitle, program, spinMode, freezeHours, respinCount, servings, imageUrl,
    notes, tags, ingredients, stepsText, calories, protein, carbs, fat, sugar,
  ]);
  const [initialState] = useState(formState);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const requestClose = () => {
    if (formState === initialState) {
      onClose();
    } else {
      setShowDiscardConfirm(true);
    }
  };
  useDismiss(requestClose);

  const addIngredient = () => {
    setIngredients((prev) => [
      ...prev,
      { id: `ing-${Date.now()}-${prev.length}`, amount: '', unit: 'g', item: '', group: 'base' },
    ]);
  };

  const updateIngredient = (id: string, field: keyof Ingredient, value: string) => {
    setIngredients((prev) => prev.map((ing) => (ing.id === id ? { ...ing, [field]: value } : ing)));
  };

  const removeIngredient = (id: string) => {
    setIngredients((prev) => prev.filter((ing) => ing.id !== id));
  };

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleEstimateWithAI = async () => {
    const lines = ingredients
      .filter((i) => i.item.trim())
      .map((i) => `${i.amount} ${i.unit} ${i.item}`)
      .join('\n');
    if (!lines) return;
    setEstimating(true);
    try {
      const result = await onEstimateMacros(lines, servings);
      if (result) {
        setCalories(result.calories);
        setProtein(result.protein);
        setCarbs(result.carbs);
        setFat(result.fat);
        setSugar(result.sugar);
      }
    } finally {
      setEstimating(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = new Date().toISOString();
    const cleanedIngredients = ingredients.filter((i) => i.item.trim());
    const cleanedSteps = stepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const recipe: Recipe = {
      id: initialRecipe?.id || `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      subtitle: subtitle.trim(),
      program,
      spinMode,
      freezeHours: Number(freezeHours) || 24,
      respinCount: Math.max(0, Number(respinCount) || 0),
      servings: Math.max(1, Number(servings) || 2),
      ingredients: cleanedIngredients,
      steps: cleanedSteps,
      macros: {
        calories: Number(calories) || 0,
        protein: Number(protein) || 0,
        carbs: Number(carbs) || 0,
        fat: Number(fat) || 0,
        sugar: Number(sugar) || 0,
      },
      tags,
      rating: initialRecipe?.rating || 0,
      isFavorite: initialRecipe?.isFavorite || false,
      notes: notes.trim() || undefined,
      imageUrl,
      source: initialRecipe?.source || 'user',
      createdAt: initialRecipe?.createdAt || now,
      updatedAt: now,
    };

    onSave(recipe);
  };

  return (
    <div className="modal-backdrop" onClick={requestClose} role="dialog" aria-modal="true" aria-label="Editor de receta">
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: 0 }}>
            {initialRecipe ? 'Editar Receta' : 'Nueva Receta Deluxe 24 oz'}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={requestClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="rec-title">
                  Nombre de la receta *
                </label>
                <input
                  id="rec-title"
                  className="input"
                  required
                  placeholder="Ej. Helado de Vainilla y Dulce de Leche"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="rec-program">
                  Programa Ninja Creami Deluxe
                </label>
                <CustomSelect<DeluxeProgram>
                  id="rec-program"
                  title="Programa Ninja Creami Deluxe"
                  value={program}
                  onChange={(val) => setProgram(val)}
                  options={DELUXE_PROGRAMS.map((p) => ({ value: p, label: p }))}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="rec-sub">
                Descripción corta
              </label>
              <input
                id="rec-sub"
                className="input"
                placeholder="Ej. Súper cremoso, sin azúcar añadida, listo con 1 re-spin"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </div>

            <div className="form-grid form-grid-3">
              <div className="field">
                <label className="field-label" htmlFor="rec-mode">
                  Zona de giro
                </label>
                <CustomSelect<SpinMode>
                  id="rec-mode"
                  title="Zona de giro"
                  value={spinMode}
                  onChange={(val) => setSpinMode(val)}
                  options={[
                    { value: 'Full', label: 'Full (Todo el vaso)', description: 'Procesa los 24 oz completos' },
                    { value: 'Top', label: 'Top (Mitad superior)', description: 'Solo la mitad superior del vaso' },
                    { value: 'Bottom', label: 'Bottom (Mitad inferior)', description: 'Para terminar la mitad restante' },
                  ]}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="rec-respin">
                  Re-spins recomendados
                </label>
                <input
                  id="rec-respin"
                  type="number"
                  min={0}
                  max={5}
                  className="input"
                  value={respinCount}
                  onChange={(e) => setRespinCount(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="rec-servings">
                  Porciones por vaso
                </label>
                <input
                  id="rec-servings"
                  type="number"
                  min={1}
                  max={8}
                  className="input"
                  value={servings}
                  onChange={(e) => setServings(Number(e.target.value))}
                />
              </div>
            </div>

            {/* Image selector */}
            <div className="field">
              <span className="field-label">Foto de portada</span>
              {imageUrl && (
                <div
                  style={{
                    height: 150,
                    borderRadius: 12,
                    overflow: 'hidden',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-linen)',
                    marginBottom: 8,
                  }}
                >
                  <img
                    src={imageUrl}
                    alt="Portada"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setPickerTab('gallery');
                    setShowImagePicker(true);
                  }}
                >
                  <Sparkles size={14} /> Galería Creami
                </button>
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={() => {
                    setPickerTab('pexels');
                    setShowImagePicker(true);
                  }}
                >
                  <ImageIcon size={14} /> Pexels Pro
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setPickerTab('camera');
                    setShowImagePicker(true);
                  }}
                >
                  Cámara / Subir
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setPickerTab('url');
                    setShowImagePicker(true);
                  }}
                >
                  Pegar URL
                </button>
              </div>
              {showImagePicker && (
                <ImagePickerModal
                  initialQuery={title || 'ice cream'}
                  initialTab={pickerTab}
                  program={program}
                  currentImageUrl={imageUrl}
                  onSelect={(url) => setImageUrl(url)}
                  onClose={() => setShowImagePicker(false)}
                />
              )}
            </div>

            {/* Ingredients */}
            <div className="field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="field-label">Ingredientes</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={addIngredient}>
                  <Plus size={14} /> Añadir ingrediente
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {ingredients.map((ing) => (
                  <div
                    key={ing.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '76px 76px 1fr 98px 34px',
                      gap: 6,
                      alignItems: 'center',
                    }}
                  >
                    <input
                      className="input"
                      placeholder="Cant."
                      value={ing.amount}
                      onChange={(e) => updateIngredient(ing.id, 'amount', e.target.value)}
                    />
                    <input
                      className="input"
                      placeholder="ml / g"
                      value={ing.unit}
                      onChange={(e) => updateIngredient(ing.id, 'unit', e.target.value)}
                    />
                    <input
                      className="input"
                      placeholder="Ingrediente"
                      value={ing.item}
                      onChange={(e) => updateIngredient(ing.id, 'item', e.target.value)}
                    />
                    <CustomSelect<Ingredient['group']>
                      ariaLabel="Grupo de ingrediente"
                      title="Momento del ingrediente"
                      variant="compact"
                      value={ing.group}
                      onChange={(val) => updateIngredient(ing.id, 'group', val)}
                      options={[
                        { value: 'base', label: 'Base', description: 'Se congela 24 h en el vaso' },
                        { value: 'mix-in', label: 'Mix-In', description: 'Trozos o toppings al final' },
                        { value: 'respin', label: 'Re-spin', description: 'Líquido extra para cremosidad' },
                      ]}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: 6 }}
                      onClick={() => removeIngredient(ing.id)}
                      aria-label="Eliminar ingrediente"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Steps */}
            <div className="field">
              <label className="field-label" htmlFor="rec-steps">
                Pasos (un paso por línea)
              </label>
              <textarea
                id="rec-steps"
                className="textarea"
                rows={4}
                value={stepsText}
                onChange={(e) => setStepsText(e.target.value)}
              />
            </div>

            {/* Macros with AI helper */}
            <div className="macro-panel" style={{ marginTop: 0 }}>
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
                <span className="field-label" style={{ margin: 0 }}>
                  Macros aproximados (todo el vaso de 24 oz)
                </span>
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={handleEstimateWithAI}
                  disabled={estimating}
                >
                  <Sparkles size={14} className={estimating ? 'spin' : ''} />
                  {estimating ? 'Calculando...' : 'Estimar con Gemini IA'}
                </button>
              </div>
              <div className="macro-grid">
                <div className="field">
                  <label className="macro-lbl" htmlFor="m-cal">Kcal</label>
                  <input id="m-cal" type="number" className="input" value={calories} onChange={(e) => setCalories(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label className="macro-lbl" htmlFor="m-pro">Proteína (g)</label>
                  <input id="m-pro" type="number" className="input" value={protein} onChange={(e) => setProtein(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label className="macro-lbl" htmlFor="m-car">Carbos (g)</label>
                  <input id="m-car" type="number" className="input" value={carbs} onChange={(e) => setCarbs(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label className="macro-lbl" htmlFor="m-fat">Grasas (g)</label>
                  <input id="m-fat" type="number" className="input" value={fat} onChange={(e) => setFat(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label className="macro-lbl" htmlFor="m-sug">Azúcar (g)</label>
                  <input id="m-sug" type="number" className="input" value={sugar} onChange={(e) => setSugar(Number(e.target.value))} />
                </div>
              </div>
            </div>

            {/* Tags */}
            <div className="field">
              <span className="field-label">Etiquetas</span>
              <div className="tag-row">
                {DIETARY_TAGS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`chip ${tags.includes(t) ? 'active' : ''}`}
                    onClick={() => toggleTag(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="rec-freeze">
                  Horas de congelación
                </label>
                <input
                  id="rec-freeze"
                  type="number"
                  min={12}
                  max={48}
                  className="input"
                  value={freezeHours}
                  onChange={(e) => setFreezeHours(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="rec-notes">
                  Notas personales
                </label>
                <input
                  id="rec-notes"
                  className="input"
                  placeholder="Ej. Quedó perfecto con leche de almendra"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={requestClose}>
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary">
                {initialRecipe ? 'Guardar cambios' : 'Guardar en mi Recetario'}
              </button>
            </div>
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={showDiscardConfirm}
        variant="warning"
        title="¿Descartar cambios?"
        message="Tienes cambios sin guardar en esta receta. Si sales ahora, se perderán."
        confirmLabel="Descartar"
        cancelLabel="Seguir editando"
        onCancel={() => setShowDiscardConfirm(false)}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onClose();
        }}
      />
    </div>
  );
}
