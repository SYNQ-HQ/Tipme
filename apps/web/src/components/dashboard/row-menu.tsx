'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { menuMove } from './row-menu-keys';

// A row's "More" menu: one button that opens the row's less-used actions. The same menu-button
// pattern as the hat switcher (arrows move, Escape closes and returns focus, a click outside
// closes). The caller passes every word; nothing here is specific to one page.

export type RowMenuItem = {
  id: string;
  label: string;
  disabled?: boolean;
  onSelect: () => void;
};

export function RowMenu({
  text,
  label,
  items,
  disabled = false,
  buttonRef,
}: {
  /** The button's visible text. */
  text: string;
  /** The button's accessible name, and the menu's. */
  label: string;
  items: RowMenuItem[];
  disabled?: boolean;
  /** For a caller that returns focus to the button (after a confirmation, say). */
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // Which item takes focus on opening: the first for a click or ArrowDown, the last for ArrowUp.
  const [land, setLand] = useState<'first' | 'last'>('first');
  const own = useRef<HTMLButtonElement | null>(null);
  const button = buttonRef ?? own;
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const offs = items.map((item) => item.disabled === true);

  const elements = () =>
    Array.from(
      menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
  useEffect(() => {
    if (!open) return;
    const to = menuMove(
      offs,
      land === 'first' ? -1 : 0,
      land === 'first' ? 'ArrowDown' : 'ArrowUp',
    );
    if (to !== null) elements()[to]?.focus();
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
    // Focus lands once per opening, not on every render of the row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, land]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === 'Tab') {
      close(false);
      return;
    }
    const at = elements().indexOf(document.activeElement as HTMLElement);
    const to = menuMove(offs, at, event.key);
    if (to !== null) {
      event.preventDefault();
      elements()[to]?.focus();
    }
  };
  const onButtonKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setLand(event.key === 'ArrowUp' ? 'last' : 'first');
      setOpen(true);
    }
  };

  return (
    <div className="row-menu" ref={root}>
      <button
        ref={button}
        type="button"
        className="tm-button tm-button--quiet row-menu__button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `${id}-menu` : undefined}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          setLand('first');
          setOpen((was) => !was);
        }}
        onKeyDown={onButtonKey}
      >
        {text}
      </button>
      {open && (
        <div
          ref={menu}
          id={`${id}-menu`}
          role="menu"
          aria-label={label}
          className="row-menu__list"
          onKeyDown={onMenuKey}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="row-menu__item"
              aria-disabled={item.disabled ? 'true' : undefined}
              onClick={() => {
                if (item.disabled) return;
                close(true);
                item.onSelect();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
