import { useCallback, useId, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useNotifications } from '../../contexts/notification-context';
import { CountBadge } from '../ui/CountBadge';
import { NotificationDropdownModal } from './NotificationDropdownModal';
import './notificationPopover.css';

interface Props {
  placement?: 'below' | 'above';
  variant?: 'icon' | 'tab';
}

export function NotificationBell({ placement = 'below', variant = 'icon' }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { unreadCounts } = useNotifications();
  return (
    <div className={'notification-trigger notification-trigger--' + variant}>
      <button ref={trigger} type="button" onClick={() => setIsOpen((previous) => !previous)}
        aria-label="Thông báo" title="Thông báo" aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined} className="notification-trigger__button">
        <span className="notification-trigger__icon">
          <Bell aria-hidden="true" size={21} strokeWidth={2.2} />
          <CountBadge count={unreadCounts.total} style={{ top: -3, right: -7, background: 'var(--ui-danger)', color: 'var(--ui-surface)' }} />
        </span>
        {variant === 'tab' && <span aria-hidden="true" className="notification-trigger__label">Thông báo</span>}
      </button>
      <NotificationDropdownModal isOpen={isOpen} onClose={close} triggerRef={trigger}
        panelId={panelId} placement={placement} />
    </div>
  );
}
