import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AtSign, MessageCircle, Trash2, UserMinus, Users } from 'lucide-react';
import { createChatGroup, openDirect, type ChatPerson } from '../../lib/inbox.api';
import { ChatPeoplePicker, PersonAvatar, personName } from '../Messages/ChatPeoplePicker';
import './channelMemberActions.css';

export interface MemberRemovalAction {
  run: () => void;
  disabled?: boolean;
  pending?: boolean;
}
export interface MemberRemovalActions {
  removeGroup?: MemberRemovalAction;
  removeChannel?: MemberRemovalAction;
}
type Props = MemberRemovalActions & {
  person: ChatPerson;
  currentUserId: string | null;
  avatarSize?: number;
  avatar?: ReactNode;
  label?: ReactNode;
};

export function ChannelMemberActions({ person, currentUserId, avatarSize = 34, avatar, label, removeGroup, removeChannel }: Props) {
  const navigate = useNavigate();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [pending, setPending] = useState(false);
  const [group, setGroup] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const name = personName(person);
  const username = person.username?.trim();
  const isOpen = !!position;

  function close(restore = false) {
    setPosition(null);
    if (restore) trigger.current?.focus();
  }

  function open() {
    if (!trigger.current || pendingRef.current) return;
    if (isOpen) { close(); return; }
    const bounds = trigger.current.getBoundingClientRect();
    const width = Math.min(272, window.innerWidth - 16);
    setError('');
    setStatus('');
    setPosition({
      left: Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8)),
      top: bounds.bottom + 6,
    });
  }

  useEffect(() => {
    if (!isOpen || !menu.current) return;
    const node = menu.current;
    const bounds = node.getBoundingClientRect();
    if (bounds.bottom > window.innerHeight - 8 && trigger.current) {
      const triggerTop = trigger.current.getBoundingClientRect().top;
      node.style.top = Math.max(8, Math.min(triggerTop - bounds.height - 6, window.innerHeight - bounds.height - 8)) + 'px';
    }
    node.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !node.contains(event.target) && !trigger.current?.contains(event.target) && !pendingRef.current) {
        setPosition(null);
      }
    };
    const relocate = (event: Event) => {
      if (event.target instanceof Node && node.contains(event.target)) return;
      if (!pendingRef.current) {
        if (node.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
        setPosition(null);
      }
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', relocate);
    window.addEventListener('scroll', relocate, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', relocate);
      window.removeEventListener('scroll', relocate, true);
    };
  }, [isOpen]);

  async function startDirect() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError('');
    setStatus('');
    try {
      const target = await openDirect(person.id);
      if (!mountedRef.current) return;
      close();
      navigate('/messages/' + encodeURIComponent(target.id));
    } catch {
      if (mountedRef.current) setError('Không thể mở cuộc trò chuyện. Vui lòng thử lại.');
    } finally {
      pendingRef.current = false;
      if (mountedRef.current) setPending(false);
    }
  }

  async function copyUsername() {
    if (!username || pendingRef.current) return;
    setError('');
    setStatus('');
    try {
      await navigator.clipboard.writeText('@' + username.replace(/^@/, ''));
      setStatus('Đã sao chép tên đăng nhập.');
    } catch {
      setError('Không thể sao chép tên đăng nhập.');
    }
  }

  const face = <span className="channel-member-avatar" aria-hidden="true">{avatar ?? <PersonAvatar person={person} size={avatarSize} />}</span>;
  if (!currentUserId || person.id === currentUserId) {
    return label ? <div className="channel-member-row-identity">{face}{label}</div> : face;
  }

  const removalItem = (action: MemberRemovalAction, text: string, Icon: typeof Trash2) => {
    const disabled = pending || !!action.disabled || !!action.pending;
    return <button type="button" role="menuitem" tabIndex={-1} aria-disabled={disabled} className="channel-member-menu__danger"
      onClick={() => { if (!disabled && !pendingRef.current) { close(true); action.run(); } }}>
      <Icon size={17} aria-hidden="true" /> {action.pending ? 'Đang xóa...' : text}
    </button>;
  };
  return <>
    <button type="button" ref={trigger} className={'channel-member-trigger' + (label ? ' channel-member-trigger--row channel-member-row-identity' : '')} aria-label={'Tùy chọn cho ' + name}
      aria-haspopup="menu" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined}
      onClick={event => { event.stopPropagation(); open(); }}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !isOpen) { event.preventDefault(); open(); } }}>
      {face}{label}
    </button>
    {position && createPortal(
      <div ref={menu} id={id} role="menu" className="ui-popover channel-member-menu" aria-label={'Tùy chọn cho ' + name}
        style={position} onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (!pendingRef.current) close(true);
          } else if (event.key === 'Tab') {
            if (!pendingRef.current) close(true);
          } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([aria-disabled="true"])'));
            if (!items.length) return;
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
              : event.key === 'ArrowDown' ? (index + 1) % items.length : (index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length);
            items[next]?.focus();
          }
        }}>
        <div className="channel-member-menu__identity" role="presentation">
          <strong>{name}</strong>
          {username && <span>@{username.replace(/^@/, '')}</span>}
        </div>
        <button type="button" role="menuitem" tabIndex={-1} aria-disabled={pending} onClick={() => void startDirect()}>
          <MessageCircle size={17} aria-hidden="true" /> {pending ? 'Đang mở tin nhắn…' : 'Nhắn riêng'}
        </button>
        <button type="button" role="menuitem" tabIndex={-1} aria-disabled={pending}
          onClick={() => { if (!pendingRef.current) { close(true); setGroup(true); } }}>
          <Users size={17} aria-hidden="true" /> Tạo nhóm chat
        </button>
        {username && <button type="button" role="menuitem" tabIndex={-1} aria-disabled={pending} onClick={() => void copyUsername()}>
          <AtSign size={17} aria-hidden="true" /> Sao chép tên đăng nhập
        </button>}
        {(removeGroup || removeChannel) && <>
          <div className="channel-member-menu__separator" role="separator" />
          {removeChannel && removalItem(removeChannel, 'Xóa khỏi kênh', UserMinus)}
          {removeGroup && removalItem(removeGroup, 'Xóa khỏi nhóm', Trash2)}
        </>}
        {error && <p className="channel-member-menu__error" role="alert">{error}</p>}
        {status && <p className="channel-member-menu__status" role="status">{status}</p>}
      </div>,
      document.body,
    )}
    {group && <ChatPeoplePicker mode="group" initialPeople={[person]} excludedIds={[currentUserId]}
      availableSlots={49} onClose={() => setGroup(false)}
      onSubmit={async (name, people) => {
        const created = await createChatGroup(name, people.map(member => member.id));
        if (!mountedRef.current) return;
        setGroup(false);
        navigate('/messages/' + encodeURIComponent(created.id));
      }} />}
  </>;
}
