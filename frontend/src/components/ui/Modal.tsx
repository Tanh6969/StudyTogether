import { useEffect, useId, useRef, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './responsive-dialog.css';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

const openDialogs: HTMLElement[] = [];
function tabStops(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]'))
    .filter(el => el.tabIndex >= 0 && !el.matches(':disabled, input[type="hidden"]') && !el.closest('[hidden], [inert]'));
}

export function DialogSurface({ isOpen = true, onClose, dismissible = true, labelledBy, label, className, tone = 'default', style, children }: Omit<ModalProps, 'isOpen' | 'title'> & {
  isOpen?: boolean; dismissible?: boolean; labelledBy?: string; label?: string; className?: string; tone?: 'default' | 'room'; style?: CSSProperties;
}) {  const panelRef = useRef<HTMLDivElement>(null);
  const callback = useRef(onClose);
  callback.current = () => { if (dismissible) onClose(); };

  useEffect(() => {
    const panel = panelRef.current;
    if (!isOpen || !panel) return;
    const previous = document.activeElement;
    openDialogs.push(panel);
    const initial = panel.querySelector<HTMLElement>('[data-dialog-initial-focus]') ?? panel;
    initial.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (openDialogs.at(-1) !== panel || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        callback.current();
      } else if (event.key === 'Tab') {
        const items = tabStops(panel);
        const current = document.activeElement as HTMLElement;
        const index = items.indexOf(current);
        if (!items.length || index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
          event.preventDefault();
          (items[event.shiftKey ? items.length - 1 : 0] ?? panel).focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      const wasTop = openDialogs.at(-1) === panel;
      openDialogs.splice(openDialogs.indexOf(panel), 1);
      document.removeEventListener('keydown', onKey);
      if (wasTop && previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;
  return createPortal(
    <div className="responsive-dialog-backdrop app-dialog-backdrop"
      onMouseDown={event => { if (event.target === event.currentTarget && dismissible) onClose(); }}
      onClick={event => event.stopPropagation()}>
      <div ref={panelRef} tabIndex={-1} style={style} className={['responsive-dialog dialog-surface', className].filter(Boolean).join(' ')} data-dialog-tone={tone} role="dialog" aria-modal="true"
        aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : label ?? 'Hộp thoại'}>        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Modal({ isOpen, onClose, title, children }: ModalProps) {
  const titleId = useId();
  return (
    <DialogSurface isOpen={isOpen} onClose={onClose} labelledBy={title ? titleId : undefined} className="app-dialog">
      <div className="app-dialog-header">
        {title && <h2 id={titleId}>{title}</h2>}
        <button className="app-dialog-close" type="button" aria-label="Đóng hộp thoại" onClick={onClose}><X aria-hidden size={18} /></button>
      </div>
      {children}
    </DialogSurface>
  );
}