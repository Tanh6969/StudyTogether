import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface StudyOption { value: string; label: string; disabled?: boolean }
interface StudySelectProps {
  label: string;
  value: string;
  options: StudyOption[];
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  className?: string;
  style?: CSSProperties;
  title?: string;
  disabled?: boolean;
}

const comparable = (text: string) => text.toLocaleLowerCase('vi').normalize('NFD')
  .replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');

/** Select-only combobox. Focus stays on the trigger; a body portal avoids clipping in tables and dialogs. */
export function StudySelect({ label, value, options, onChange, id, name, className = '', style, title, disabled }: StudySelectProps) {
  const uid = useId();
  const listId = uid + '-list';
  const optionId = (index: number) => uid + '-option-' + index;
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLUListElement>(null);
  const recentKeys = useRef({ value: '', at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState<CSSProperties>({ visibility: 'hidden' });
  const selected = options.findIndex(option => option.value === value);
  const enabled = options.flatMap((option, index) => option.disabled ? [] : [index]);
  const shown = open && !disabled && enabled.length > 0;

  const move = (step: number) => {
    const index = enabled.indexOf(active);
    setActive(enabled[Math.min(enabled.length - 1, Math.max(0, index + step))] ?? -1);
  };
  const openList = (fromEnd = false) => {
    if (!enabled.length) return;
    setActive(enabled.includes(selected) ? selected : enabled[fromEnd ? enabled.length - 1 : 0]);
    setOpen(true);
  };
  const choose = (index: number) => {
    if (!options[index] || options[index].disabled) return;
    if (value !== options[index].value) onChange(options[index].value);
    setOpen(false);
    trigger.current?.focus();
  };
  const handleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    switch (event.key) {
      case 'Escape':
        if (shown) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
        return;
      case 'Tab':
        setOpen(false);
        return;
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        if (shown) move(event.key === 'ArrowDown' ? 1 : -1);
        else openList(event.key === 'ArrowUp');
        return;
      case 'Home':
      case 'End':
        event.preventDefault();
        setOpen(true);
        setActive(enabled[event.key === 'Home' ? 0 : enabled.length - 1] ?? -1);
        return;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (shown) choose(active);
        else openList();
        return;
      default: {
        if (!/^[\p{L}\p{N}]$/u.test(event.key) || event.ctrlKey || event.altKey || event.metaKey) return;
        const now = Date.now();
        const key = comparable(event.key);
        const previous = now - recentKeys.current.at < 700 ? recentKeys.current.value : '';
        const letters = previous + key;
        const query = [...letters].every(ch => ch === key) ? key : letters;
        recentKeys.current = { value: letters, at: now };
        const start = previous.length && query.length > 1 ? 0 : Math.max(0, enabled.indexOf(shown ? active : selected) + 1);
        const rotated = [...enabled.slice(start), ...enabled.slice(0, start)];
        const found = rotated.find(index => comparable(options[index].label).startsWith(query));
        if (found !== undefined) {
          event.preventDefault();
          setOpen(true);
          setActive(found);
        }
      }
    }
  };

  useLayoutEffect(() => {
    if (!shown) return;
    const update = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const viewport = window.visualViewport;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const width = viewport?.width ?? document.documentElement.clientWidth ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const right = viewportLeft + (width || window.innerWidth);
      const bottom = viewportTop + height;
      const gap = 7;
      const margin = 8;
      const availableBelow = bottom - rect.bottom - gap - margin;
      const availableAbove = rect.top - viewportTop - gap - margin;
      const above = availableBelow < Math.min(260, options.length * 44 + 16) && availableAbove > availableBelow;
      const menuWidth = Math.min(Math.max(rect.width, 184), right - viewportLeft - margin * 2);
      setPlacement({
        width: menuWidth,
        left: Math.min(Math.max(rect.left, viewportLeft + margin), right - margin - menuWidth),
        top: above ? undefined : rect.bottom + gap,
        bottom: above ? window.innerHeight - rect.top + gap : undefined,
        maxHeight: Math.max(30, Math.min(320, above ? availableAbove : availableBelow)),
      });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [shown, options.length]);

  useEffect(() => {
    if (!shown) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !popup.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [shown]);

  useEffect(() => {
    if (!shown || active < 0 || !popup.current) return;
    const option = document.getElementById(uid + '-option-' + active);
    if (!option) return;
    const view = popup.current.getBoundingClientRect();
    const box = option.getBoundingClientRect();
    if (box.bottom > view.bottom) popup.current.scrollTop += box.bottom - view.bottom + 4;
    if (box.top < view.top) popup.current.scrollTop -= view.top - box.top + 4;
  }, [shown, active, uid]);

  return (
    <>
      {name && <input type="hidden" name={name} value={value} disabled={disabled} />}
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={shown}
        aria-controls={shown ? listId : undefined}
        aria-activedescendant={shown && active >= 0 ? optionId(active) : undefined}
        title={title}
        disabled={disabled || !enabled.length}
        className={'ui-select-trigger ' + className}
        style={style}
        onBlur={() => setOpen(false)}
        onClick={() => {
          if (shown) setOpen(false);
          else { trigger.current?.focus({ preventScroll: true }); openList(); }
        }}
        onKeyDown={handleKey}
      >
        <span>{options[selected]?.label ?? label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {shown && createPortal(
        <ul ref={popup} id={listId} role="listbox" aria-label={label} className="ui-popover ui-select-menu" style={placement}>
          {options.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={index === selected}
              aria-disabled={option.disabled || undefined}
              data-active={index === active ? 'true' : undefined}
              className="ui-select-option"
              onPointerMove={() => { if (!option.disabled) setActive(index); }}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              <span>{option.label}</span>
              {index === selected && <Check size={17} aria-hidden="true" />}
            </li>
          ))}
        </ul>, document.body)}
    </>
  );
}
