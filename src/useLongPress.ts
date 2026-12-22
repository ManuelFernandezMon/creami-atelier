import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 450;
const MOVE_TOLERANCE = 10; // px: beyond this the finger is scrolling, not holding

/**
 * Long press (touch/pen/mouse) or right click on a list item.
 * A normal tap still calls `onTap`.
 */
export function useLongPress(onLongPress: (id: string) => void, onTap: (id: string) => void) {
  const timer = useRef<number | undefined>(undefined);
  const origin = useRef({ x: 0, y: 0 });
  const fired = useRef(false);

  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);

  const open = (id: string) => {
    cancel();
    if (fired.current) return;
    fired.current = true;
    navigator.vibrate?.(15);
    onLongPress(id);
  };

  return (id: string) => ({
    onPointerDown: (e: PointerEvent) => {
      fired.current = false;
      // Buttons inside the card (favorite) keep their own behavior.
      if (e.button !== 0 || (e.target as Element).closest('button')) return;
      origin.current = { x: e.clientX, y: e.clientY };
      cancel();
      timer.current = window.setTimeout(() => open(id), HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      const dx = e.clientX - origin.current.x;
      const dy = e.clientY - origin.current.y;
      if (Math.hypot(dx, dy) > MOVE_TOLERANCE) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      open(id);
    },
    onClick: () => {
      // The click that ends a long press must not also open the recipe.
      if (fired.current) fired.current = false;
      else onTap(id);
    },
  });
}
