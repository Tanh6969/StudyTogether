import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { CheckCheck, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { NotificationCategory } from '../../types/notification';
import { useNotifications } from '../../contexts/notification-context';
import { NotificationTabContent } from './NotificationTabContent';
import { placeWorkspacePopover } from '../groups/workspacePopover';
import './notificationPopover.css';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  panelId: string;
  placement?: 'below' | 'above';
}
const CATEGORIES: { key: NotificationCategory; label: string }[] = [
  { key: 'all', label: 'Tất cả' }, { key: 'unread', label: 'Chưa đọc' },
  { key: 'group', label: 'Nhóm học' }, { key: 'goal', label: 'Mục tiêu' },
];

export function NotificationDropdownModal({ isOpen, onClose, triggerRef, panelId, placement = 'below' }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<ReturnType<typeof placeWorkspacePopover> | null>(null);
  const { notifications, unreadCounts, isLoading, activeCategory, setActiveCategory, markAsRead, markAllAsRead } = useNotifications();

  useLayoutEffect(() => {
    if (!isOpen) return;
    const viewport = window.visualViewport;
    const measure = (event?: Event) => {
      if (event?.target instanceof Node && panelRef.current?.contains(event.target)) return;
      const anchor = triggerRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? (document.documentElement.clientHeight || innerHeight);
      if (anchor.bottom < top || anchor.top > top + height) { onClose(); return; }
      setPosition(placeWorkspacePopover(anchor, {
        left: viewport?.offsetLeft ?? 0,
        top,
        width: viewport?.width ?? (document.documentElement.clientWidth || innerWidth),
        height,
      }, { maxWidth: 420, maxHeight: 540, preferAbove: placement === 'above' }));
    };
    measure();
    const focusFrame = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    return () => {
      cancelAnimationFrame(focusFrame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
    };
  }, [isOpen, onClose, placement, triggerRef]);

  useEffect(() => {
    if (!isOpen) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && !panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) onClose();
    };
    const keyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const focus = document.activeElement;
      if (!panelRef.current?.contains(focus) && !triggerRef.current?.contains(focus)) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', keyDown, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', keyDown, true);
    };
  }, [isOpen, onClose, triggerRef]);

  if (!isOpen) return null;
  const categoryUnread = (category: NotificationCategory) =>
    category === 'all' || category === 'unread' ? unreadCounts.total : (unreadCounts[category] ?? 0);
  const categoryName = CATEGORIES.find((entry) => entry.key === activeCategory)?.label;
  const dismiss = () => { onClose(); triggerRef.current?.focus({ preventScroll: true }); };

  return createPortal(
    <div id={panelId} aria-labelledby={panelId + '-title'} ref={panelRef} role="region" tabIndex={-1}
      className="ui-popover notification-popover" style={position ?? { visibility: 'hidden' }}>
      <header className="notification-popover__header">
        <div>
          <h2 id={panelId + '-title'}>Thông báo</h2>
          <p>{unreadCounts.total > 0 ? `${unreadCounts.total} chưa đọc` : 'Đã đọc hết'}</p>
        </div>
        <div className="notification-popover__actions">
          {unreadCounts.total > 0 && (
            <button type="button" className="notification-popover__button" onClick={() => markAllAsRead()}
              title="Đánh dấu tất cả đã đọc" aria-label="Đánh dấu tất cả đã đọc">
              <CheckCheck aria-hidden="true" size={18} /><span>Đọc tất cả</span>
            </button>
          )}
          <button type="button" className="notification-popover__button" aria-label="Đóng thông báo" title="Đóng thông báo" onClick={dismiss}>
            <X aria-hidden="true" size={18} />
          </button>
        </div>
      </header>
      <div className="notification-popover__filters" role="group" aria-label="Lọc thông báo">
        {CATEGORIES.map(({ key, label }) => (
          <button key={key} type="button" className="notification-popover__filter" aria-pressed={activeCategory === key}
            onClick={() => setActiveCategory(key)}>
            {label}{categoryUnread(key) > 0 && <span className="notification-popover__count">{categoryUnread(key)}</span>}
          </button>
        ))}
      </div>
      <div className="notification-popover__body">
        <NotificationTabContent notifications={notifications} activeCategory={activeCategory} isLoading={isLoading}
          onMarkAsRead={markAsRead} onCloseModal={onClose} />
      </div>
      {activeCategory !== 'all' && categoryName && categoryUnread(activeCategory) > 0 && (
        <div className="notification-popover__footer">
          <button type="button" className="notification-popover__button" onClick={() => markAllAsRead(activeCategory)}>
            Đánh dấu đã đọc mục {categoryName}
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
