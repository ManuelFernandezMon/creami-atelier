import { useRef, useState, type CSSProperties } from 'react';
import { Copy, Edit3, Eye, Heart, Share2, Trash2 } from 'lucide-react';
import type { Recipe } from '../types/recipe';
import { useDismiss } from '../hooks';

const EXIT_MS = 200;

interface RecipeActionMenuProps {
  recipe: Recipe;
  onClose: () => void;
  onOpen: (recipe: Recipe) => void;
  onToggleFavorite: (recipe: Recipe) => void;
  onEdit: (recipe: Recipe) => void;
  onDuplicate: (recipe: Recipe) => void;
  onShare: (recipe: Recipe) => void;
  onDelete: (recipe: Recipe) => void;
}

export function RecipeActionMenu({
  recipe,
  onClose,
  onOpen,
  onToggleFavorite,
  onEdit,
  onDuplicate,
  onShare,
  onDelete,
}: RecipeActionMenuProps) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  // Releasing the long press must not activate whatever appeared under the finger,
  // so only clicks that also started inside the menu count.
  const pressedInside = useRef(false);

  // Play the exit animation, then run the chosen action.
  const close = (then?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      onClose();
      then?.();
    }, EXIT_MS);
  };
  useDismiss(() => close());

  const actions = [
    { label: 'Ver receta', icon: <Eye size={19} />, run: () => onOpen(recipe) },
    {
      label: recipe.isFavorite ? 'Quitar de favoritos' : 'Añadir a favoritos',
      icon: <Heart size={19} fill={recipe.isFavorite ? 'currentColor' : 'none'} />,
      run: () => onToggleFavorite(recipe),
    },
    { label: 'Editar', icon: <Edit3 size={19} />, run: () => onEdit(recipe) },
    { label: 'Duplicar', icon: <Copy size={19} />, run: () => onDuplicate(recipe) },
    { label: 'Compartir', icon: <Share2 size={19} />, run: () => onShare(recipe) },
    { label: 'Eliminar', icon: <Trash2 size={19} />, run: () => onDelete(recipe), danger: true },
  ];

  return (
    <div
      className={`action-backdrop ${closing ? 'closing' : ''}`}
      onPointerDown={() => {
        pressedInside.current = true;
      }}
      onClickCapture={(e) => {
        const fromKeyboard = e.detail === 0;
        if (!fromKeyboard && !pressedInside.current) e.stopPropagation();
      }}
      onClick={() => close()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="action-sheet"
        role="menu"
        aria-label={`Opciones para ${recipe.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="action-header">
          <img src={recipe.imageUrl || '/images/pistachio-gelato.jpg'} alt="" />
          <div>
            <div className="action-title">{recipe.title}</div>
            <div className="action-sub">
              {recipe.program} · {recipe.macros.calories} kcal
            </div>
          </div>
        </div>

        {actions.map((a, i) => (
          <button
            key={a.label}
            type="button"
            role="menuitem"
            autoFocus={i === 0}
            className={`action-item ${a.danger ? 'danger' : ''}`}
            style={{ '--i': i } as CSSProperties}
            onClick={() => close(a.run)}
          >
            {a.icon}
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}
