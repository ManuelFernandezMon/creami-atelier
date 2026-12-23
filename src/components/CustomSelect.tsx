import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, X } from 'lucide-react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
}

interface CustomSelectProps<T extends string = string> {
  id?: string;
  ariaLabel?: string;
  title?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  variant?: 'default' | 'pill' | 'compact';
  className?: string;
}

export function CustomSelect<T extends string = string>({
  id,
  ariaLabel,
  title,
  value,
  options,
  onChange,
  variant = 'default',
  className = '',
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const selected = options.find((o) => o.value === value) || options[0];

  const openMenu = () => {
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (!mobile && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const menuWidth = Math.max(rect.width, 220);
      const maxLeft = window.innerWidth - menuWidth - 12;
      const estimatedHeight = Math.min(options.length * 46 + 16, 320);
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const top =
        spaceBelow < estimatedHeight && rect.top > estimatedHeight
          ? rect.top - estimatedHeight - 6
          : rect.bottom + 6;
      setPopoverPos({
        top: Math.max(12, top),
        left: Math.max(12, Math.min(rect.left, maxLeft)),
        width: menuWidth,
      });
    } else {
      setPopoverPos(null);
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onResize = () => setOpen(false);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const triggerClass =
    variant === 'pill'
      ? `custom-select-trigger pill ${open ? 'open' : ''} ${className}`
      : variant === 'compact'
      ? `custom-select-trigger compact ${open ? 'open' : ''} ${className}`
      : `custom-select-trigger ${open ? 'open' : ''} ${className}`;

  const menuContent = open
    ? createPortal(
        <div
          className={`custom-select-backdrop ${isMobile ? 'sheet' : 'popover'}`}
          onClick={() => setOpen(false)}
          role="presentation"
        >
          <div
            id={listId}
            role="listbox"
            aria-label={title || ariaLabel || 'Opciones'}
            className={isMobile ? 'custom-select-sheet' : 'custom-select-popover'}
            style={
              !isMobile && popoverPos
                ? {
                    top: popoverPos.top,
                    left: popoverPos.left,
                    width: popoverPos.width,
                  }
                : undefined
            }
            onClick={(e) => e.stopPropagation()}
          >
            {isMobile && (
              <div className="custom-select-sheet-header">
                <div className="custom-select-handle" />
                <div className="custom-select-sheet-title-row">
                  <span className="custom-select-sheet-title">
                    {title || ariaLabel || 'Seleccionar'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setOpen(false)}
                    aria-label="Cerrar"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
            )}

            <div className="custom-select-options">
              {options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`custom-select-option ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <div className="custom-select-option-text">
                      <span className="custom-select-option-label">{opt.label}</span>
                      {opt.description && (
                        <span className="custom-select-option-desc">{opt.description}</span>
                      )}
                    </div>
                    <span className="custom-select-check" aria-hidden="true">
                      {isSelected && <Check size={16} strokeWidth={2.6} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={triggerClass}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={openMenu}
      >
        <span className="custom-select-value">{selected?.label ?? ''}</span>
        <ChevronDown size={16} className="custom-select-chevron" />
      </button>
      {menuContent}
    </>
  );
}
