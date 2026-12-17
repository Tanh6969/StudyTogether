import { ThemeToggle } from '../../../components/ui/ThemeToggle';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Clock3, Ellipsis, PanelRight, Trash2, UserPlus, UsersRound } from 'lucide-react';

interface RoomHeaderProps {
  name: string;
  roomStatus: string;
  role: string;
  elapsed: ReactNode;
  switcher: ReactNode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onInvite?: () => void;
  onPermissions?: () => void;
  onDelete?: () => void;
}

export function RoomWorkspaceHeader({
  name, roomStatus, role, elapsed, switcher, sidebarOpen, onToggleSidebar, onInvite, onPermissions, onDelete,
}: RoomHeaderProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const hasActions = !!(onInvite || onPermissions || onDelete);

  useEffect(() => {
    if (!open) return;
    const pointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !root.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', pointer);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', pointer);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    trigger.current?.focus();
    action();
  };

  return (
    <header className="room-workspace-header">
      <div className="room-workspace-identity">
        <h1 title={name}>{name}</h1>
        <div className="room-workspace-meta">
          <span className="room-workspace-kicker"><span />Phòng học</span>
          <span>{roomStatus}</span>
          <span className="room-workspace-role">{role}</span>
        </div>
      </div>
      <div className="room-workspace-actions">
        <ThemeToggle />
        <div className="room-workspace-clock" title="Thời gian bạn đã học trong phòng lần này">
          <Clock3 size={16} aria-hidden="true" />{elapsed}
        </div>
        {switcher}
        <button type="button" className="room-workspace-icon" aria-pressed={sidebarOpen}
          aria-controls={sidebarOpen ? 'room-workspace-sidepanel' : undefined}
          aria-label={sidebarOpen ? 'Ẩn tiện ích phòng' : 'Mở tiện ích phòng'}
          title={sidebarOpen ? 'Ẩn tiện ích phòng' : 'Mở tiện ích phòng'} onClick={onToggleSidebar}>
          <PanelRight size={18} aria-hidden="true" /><span>Tiện ích</span>
        </button>
        {hasActions && (
          <div className="room-workspace-menu-anchor" ref={root}>
            <button type="button" ref={trigger} className="room-workspace-icon" aria-label="Tùy chọn phòng"
              title="Tùy chọn phòng" aria-expanded={open} aria-controls={open ? panelId : undefined}
              onClick={() => setOpen(value => !value)}><Ellipsis size={20} aria-hidden="true" /></button>
            {open && (
              <div className="room-workspace-menu ui-popover" id={panelId} role="group" aria-label="Tùy chọn phòng">
                <span className="room-workspace-menu-label">Quản lý phòng</span>
                {onInvite && <button type="button" onClick={() => run(onInvite)}><UserPlus size={17} aria-hidden="true" />Mời thêm người</button>}
                {onPermissions && <button type="button" onClick={() => run(onPermissions)}><UsersRound size={17} aria-hidden="true" />Quyền trong phòng</button>}
                {onDelete && <button type="button" data-danger onClick={() => run(onDelete)}><Trash2 size={17} aria-hidden="true" />Xóa phòng học</button>}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
