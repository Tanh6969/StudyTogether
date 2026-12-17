import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SmilePlus } from 'lucide-react';
import type { MessageReactionSummary } from '../../lib/message.types';
import { placeWorkspacePopover } from '../groups/workspacePopover';
import './chatOverlays.css';

/** Keep fixed emoji in sync with the backend and DB allowlists. */
const QUICK_REACTIONS = [
  ['👍', 'Thích'], ['❤️', 'Yêu thích'], ['😆', 'Haha'],
  ['😮', 'Ngạc nhiên'], ['😢', 'Buồn'], ['😡', 'Phẫn nộ'],
] as const;
const labels = new Map<string, string>(QUICK_REACTIONS);

interface Props {
  reactions: MessageReactionSummary[];
  isSelf: boolean;
  onSelect: (emoji: string) => void;
  dark?: boolean;
}

export function MessageReactions({ reactions, isSelf, onSelect, dark = false }: Props) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<ReturnType<typeof placeWorkspacePopover> | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const measure = (event?: Event) => {
      if (event?.target instanceof Node && panel.current?.contains(event.target)) return;
      const anchor = trigger.current?.getBoundingClientRect();
      if (!anchor) return;
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? (document.documentElement.clientHeight || innerHeight);
      if (anchor.bottom < top || anchor.top > top + height) { setOpen(false); return; }
      setPosition(placeWorkspacePopover(anchor, {
        left: viewport?.offsetLeft ?? 0, top,
        width: viewport?.width ?? (document.documentElement.clientWidth || innerWidth), height,
      }, { maxWidth: 246, maxHeight: 112, preferAbove: true }));
    };
    measure();
    const frame = requestAnimationFrame(() => panel.current?.querySelector('button')?.focus({ preventScroll: true }));
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && !panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  const dismiss = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
  const select = (emoji: string) => { onSelect(emoji); dismiss(); };
  const palette = dark ? ' chat-overlay--dark' : '';
  return (
    <div className={'chat-reactions' + palette} data-self={isSelf}>
      {reactions.map((reaction) => (
        <button key={reaction.emoji} type="button" className="chat-reactions__pill"
          aria-label={`${labels.get(reaction.emoji) ?? reaction.emoji}, ${reaction.count}`}
          aria-pressed={reaction.reacted_by_me} onClick={() => onSelect(reaction.emoji)}>
          <span aria-hidden="true">{reaction.emoji}</span><span aria-hidden="true">{reaction.count}</span>
        </button>
      ))}
      <button ref={trigger} type="button" className="chat-reactions__trigger" aria-label="Thêm cảm xúc" title="Thêm cảm xúc"
        aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.stopPropagation(); dismiss(); } }}>
        <SmilePlus aria-hidden="true" size={16} />
      </button>
      {open && createPortal(
        <div ref={panel} id={panelId} role="group" aria-label="Chọn cảm xúc" className={'ui-popover chat-reaction-picker' + palette}
          style={position ?? { visibility: 'hidden' }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
            const buttons = Array.from(panel.current?.querySelectorAll('button') ?? []);
            if (!buttons.length) return;
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
              : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[next]?.focus();
          }}>
          {QUICK_REACTIONS.map(([emoji, label]) => (
            <button key={emoji} type="button" aria-label={label} title={label} onClick={() => select(emoji)}>{emoji}</button>
          ))}
        </div>, document.body
      )}
    </div>
  );
}
