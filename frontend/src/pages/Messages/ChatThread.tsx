import type { ReactNode } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ImagePlus, Pencil, Reply, Search, Send, Trash2, X } from 'lucide-react';
import { ConversationTimestamp } from '../../components/chat/ConversationTimestamp';
import { MessageAttachmentImage } from '../../components/chat/MessageAttachmentImage';
import { MessageReactions } from '../../components/chat/MessageReactions';
import { SelectedImagePreview } from '../../components/chat/SelectedImagePreview';
import { confirmAction } from '../../components/ui/appDialog';
import { useChannelMessagesRealtime } from '../../hooks/useChannelMessagesRealtime';
import { useLiveCollectionRefresh } from '../../hooks/useLiveCollectionRefresh';
import { ALLOWED_IMAGE_ACCEPT, useMessageImageAttachment } from '../../hooks/useMessageImageAttachment';
import { useMessageReactionActions } from '../../hooks/useMessageReactionActions';
import { useMessageReactionsRealtime } from '../../hooks/useMessageReactionsRealtime';
import { ApiError, apiClient } from '../../lib/apiClient';
import { listConversationMessages, sendConversationMessage } from '../../lib/message.api';
import type { Message, MessageCreate, MessageReactionSummary } from '../../lib/message.types';
import { getDisplayName } from '../../utils/userDisplay';
import './chatThread.css';

type ReplyPreview = { id: string; sender_name: string; content?: string | null; has_attachment?: boolean };
type ThreadMessage = Message & { reply_to?: ReplyPreview | null };
const PAGE_SIZE = 40;
const MAX_LENGTH = 4000;
const compare = (a: Message, b: Message) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id);

function mergeMessages(previous: ThreadMessage[], rows: ThreadMessage[]) {
  const messages = new Map(previous.map((message) => [message.id, message]));
  for (const row of rows) {
    const prior = messages.get(row.id);
    if (!prior || prior.updated_at <= row.updated_at) messages.set(row.id, row);
  }
  return [...messages.values()].sort(compare);
}

interface ChatThreadProps {
  conversationId: string;
  currentUserId: string;
  onActivity?: (lastVisibleMessageId?: string) => void;
  variant?: 'inbox' | 'channel';
  channelName?: string;
  canSend?: boolean;
  readOnlyReason?: string;
  toolbarStart?: ReactNode;
  toolbarActions?: ReactNode;
  toolbarPanel?: ReactNode;
  renderSender?: (message: Message) => ReactNode;
  onMessageSent?: (message: Message) => void;
}

export function ChatThread(props: ChatThreadProps) {
  return <ThreadContents key={props.currentUserId + ':' + props.conversationId} {...props} />;
}

function ThreadContents({
  conversationId, currentUserId, onActivity, variant = 'inbox', channelName, canSend = true,
  readOnlyReason, renderSender, onMessageSent, toolbarStart, toolbarActions, toolbarPanel,
}: ChatThreadProps) {
  const channel = variant === 'channel';
  const channelLabel = channelName?.trim().replace(/^#+/, '');
  const accessDenied = useRef(false);
  const canSendRef = useRef(canSend);
  canSendRef.current = canSend;
  const [inaccessible, setInaccessible] = useState(false);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const writable = canSend && !inaccessible;
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [olderLoading, setOlderLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [editing, setEditing] = useState<ThreadMessage | null>(null);
  const [editText, setEditText] = useState('');
  const [operation, setOperation] = useState<'send' | 'edit' | 'delete' | null>(null);
  const [operationError, setOperationError] = useState('');
  const image = useMessageImageAttachment();
  const scrollArea = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchToggle = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const generation = useRef(0);
  const historyInFlight = useRef(false);
  const olderInFlight = useRef(false);
  const mutation = useRef(false);
  const epoch = useRef(0);
  const readId = useRef('');
  const readRef = useRef(onActivity);
  const stickBottom = useRef(true);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const deleted = useRef(new Set<string>());
  readRef.current = onActivity;

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; generation.current++; };
  }, []);

  const loadLatest = useCallback(async (initial = false) => {
    if (historyInFlight.current) return;
    const run = generation.current;
    historyInFlight.current = true;
    const snapshotEpoch = epoch.current;
    if (initial) { setLoading(true); setHistoryError(false); }
    try {
      const page = await listConversationMessages(conversationId, PAGE_SIZE);
      if (!active.current || run !== generation.current) return;
      accessDenied.current = false;
      setInaccessible(false);
      const rows = page.items.filter((item) => item.conversation_id === conversationId && !deleted.current.has(item.id));
      if (!page.next_cursor || initial) {
        if (initial) setCursor(page.next_cursor);
        else if (!page.next_cursor) setCursor(null);
      }
      setHistoryError(false);
      setMessages((previous) => {
        const oldest = rows.at(-1);
        const ids = new Set(rows.map((row) => row.id));

        const canPrune = snapshotEpoch === epoch.current;
        const outside = previous.filter((row) => !deleted.current.has(row.id) && (
          !canPrune || ids.has(row.id) ||
          Boolean(page.next_cursor && oldest && compare(row, oldest) < 0)
        ));
        return mergeMessages(outside, rows);
      });
    } catch (error) {
      if (active.current && run === generation.current) {
        const inaccessible = error instanceof ApiError && (error.status === 403 || error.status === 404);
        if (inaccessible) {
          accessDenied.current = true;
          setInaccessible(true);
          setMessages([]);
          setCursor(null);
          setReplyTo(null);
          setEditing(null);
        }
        if (initial || inaccessible) setHistoryError(true);
      }
    } finally {
      if (active.current && run === generation.current) {
        historyInFlight.current = false;
        if (initial) setLoading(false);
      }
    }
  }, [conversationId]);

  useEffect(() => {
    historyInFlight.current = false;
    void loadLatest(true);
  }, [loadLatest]);

  useChannelMessagesRealtime(conversationId, (row) => {
    if (accessDenied.current || row.conversation_id !== conversationId || deleted.current.has(row.id)) return;
    epoch.current++;
    setMessages((previous) => mergeMessages(previous, [row]));
  });
  useLiveCollectionRefresh({
    enabled: true, onRefresh: loadLatest, intervalMs: 12000, table: 'messages',
    filter: 'conversation_id=eq.' + conversationId,
    watchPaths: ['/conversations/' + conversationId + '/messages', '/messages/'],
  });
  const applyReactions = useCallback((messageId: string, reactions: MessageReactionSummary[]) => {
    if (!active.current) return;
    setMessages((previous) => previous.map((row) => row.id === messageId ? { ...row, reactions } : row));
  }, []);
  useMessageReactionsRealtime(conversationId, applyReactions);
  const reactToMessage = useMessageReactionActions(applyReactions);

  const loadOlder = async () => {
    if (!cursor || accessDenied.current || olderInFlight.current) return;
    const run = generation.current;
    olderInFlight.current = true;
    setOlderError(false);
    setOlderLoading(true);
    try {
      const page = await listConversationMessages(conversationId, PAGE_SIZE, cursor);
      if (!active.current || run !== generation.current || accessDenied.current) return;
      const pane = scrollArea.current;
      if (pane) anchor.current = { height: pane.scrollHeight, top: pane.scrollTop };
      setMessages((previous) => mergeMessages(previous, page.items.filter((row) => row.conversation_id === conversationId && !deleted.current.has(row.id))));
      setCursor(page.next_cursor === cursor ? null : page.next_cursor);
    } catch {
      if (active.current && run === generation.current) setOlderError(true);
    } finally {
      if (active.current && run === generation.current) {
        olderInFlight.current = false;
        setOlderLoading(false);
      }
    }
  };

  const latestId = messages.at(-1)?.id;
  const markVisible = useCallback(() => {
    if (!latestId || latestId === readId.current || !stickBottom.current || query.trim() || !readRef.current || document.visibilityState === 'hidden') return;
    readId.current = latestId;
    readRef.current?.(latestId);
  }, [latestId, query]);

  useLayoutEffect(() => {
    const pane = scrollArea.current;
    if (!pane || query.trim()) return;
    if (anchor.current) {
      pane.scrollTop = anchor.current.top + (pane.scrollHeight - anchor.current.height);
      anchor.current = null;
    } else if (stickBottom.current) pane.scrollTop = pane.scrollHeight;
    markVisible();
  }, [messages, markVisible, query]);

  useEffect(() => {
    document.addEventListener('visibilitychange', markVisible);
    return () => document.removeEventListener('visibilitychange', markVisible);
  }, [markVisible]);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('vi');
    return !term ? messages : messages.filter((message) => [message.content, getDisplayName(message.sender)].some((text) => text?.toLocaleLowerCase('vi').includes(term)));
  }, [messages, query]);

  const send = async () => {
    const content = draft.trim();
    if (!canSendRef.current || accessDenied.current || (!content && !image.hasImage) || mutation.current) return;
    mutation.current = true;
    setOperation('send');
    setOperationError('');
    try {
      const attachmentPath = image.hasImage ? await image.uploadImage(conversationId) : null;
      if (!active.current || !canSendRef.current || accessDenied.current || (image.hasImage && !attachmentPath)) return;
      const data: MessageCreate & { reply_to_id?: string } = { content: content || null, attachment_path: attachmentPath };
      if (replyTo) data.reply_to_id = replyTo.id;
      const sent = await sendConversationMessage(conversationId, data);
      if (sent.conversation_id !== conversationId) return;
      try { onMessageSent?.(sent); } catch { /* A notification callback cannot undo a persisted POST. */ }
      if (!active.current || accessDenied.current) return;
      epoch.current++;
      stickBottom.current = true;
      setAwayFromLatest(false);
      setDraft('');
      setQuery('');
      setReplyTo(null);
      image.clearImage();
      setMessages((previous) => mergeMessages(previous, [sent]));
      composer.current?.focus();
    } catch {
      if (active.current) setOperationError('Không gửi được tin nhắn. Nội dung vẫn được giữ, bạn có thể gửi lại.');
    } finally {
      mutation.current = false;
      if (active.current) setOperation(null);
    }
  };

  const saveEdit = async () => {
    if (!canSendRef.current || accessDenied.current || !editing || !editText.trim() || mutation.current) return;
    mutation.current = true;
    setOperation('edit');
    setOperationError('');
    try {
      const saved = await apiClient.patch<Message>('/messages/' + encodeURIComponent(editing.id), { content: editText.trim() });
      if (!active.current || accessDenied.current || saved.conversation_id !== conversationId) return;
      epoch.current++;
      setMessages((previous) => mergeMessages(previous, [saved]));
      setEditing(null);
      composer.current?.focus();
    } catch {
      if (active.current) setOperationError('Không lưu được thay đổi. Vui lòng thử lại.');
    } finally {
      mutation.current = false;
      if (active.current) setOperation(null);
    }
  };

  const remove = async (message: ThreadMessage) => {
    if (!canSendRef.current || accessDenied.current || mutation.current || !(await confirmAction('Xóa tin nhắn này khỏi cuộc trò chuyện?')) || !active.current || !canSendRef.current || accessDenied.current || mutation.current) return;
    mutation.current = true;
    setOperation('delete');
    setOperationError('');
    try {
      await apiClient.delete<void>('/messages/' + encodeURIComponent(message.id));
      if (!active.current) return;
      deleted.current.add(message.id);
      epoch.current++;
      setMessages((previous) => previous.filter((row) => row.id !== message.id));
      if (replyTo?.id === message.id) setReplyTo(null);
      if (editing?.id === message.id) setEditing(null);
      composer.current?.focus();
    } catch {
      if (active.current) setOperationError('Không xóa được tin nhắn. Vui lòng thử lại.');
    } finally {
      mutation.current = false;
      if (active.current) setOperation(null);
    }
  };

  const jumpToLatest = () => {
    if (scrollArea.current) scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
    stickBottom.current = true;
    setAwayFromLatest(false);
    markVisible();
  };
  const closeSearch = () => {
    setQuery('');
    setSearchOpen(false);
    requestAnimationFrame(() => searchToggle.current?.focus());
  };
  const hasJumpToLatest = awayFromLatest && !query.trim();
  const searchField = (<div className="chat-thread__search">
          <Search size={16} aria-hidden="true" />
          <input ref={searchInput} type="search" aria-label="Tìm trong tin nhắn đã tải" placeholder="Tìm trong tin nhắn đã tải" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') closeSearch(); }} />
          <button type="button" className="chat-thread__icon" aria-label="Đóng tìm tin nhắn" onClick={closeSearch}><X size={16} aria-hidden="true" /></button>
        </div>);
  return <section className="chat-thread" data-variant={variant} aria-label={channelLabel ? 'Kênh #' + channelLabel : 'Cuộc trò chuyện'}>
    <div className="chat-thread__toolbar">
      <div className="chat-thread__tools">
        {toolbarStart}
        {toolbarActions}
        {!channel && hasJumpToLatest && <button type="button" className="chat-thread__text-button" onClick={jumpToLatest}>Về tin mới nhất</button>}
        {(!searchOpen || channel) && <button type="button" ref={searchToggle}
          className={channel ? 'chat-thread__icon' : 'chat-thread__text-button'}
          title={channel ? 'Tìm tin nhắn trong kênh' : undefined}
          aria-label={channel ? 'Tìm tin nhắn trong kênh' : undefined}
          aria-expanded={searchOpen}
          onClick={() => { if (searchOpen) closeSearch(); else { setSearchOpen(true); requestAnimationFrame(() => searchInput.current?.focus()); } }}>
          <Search size={18} aria-hidden="true" /> {!channel && 'Tìm tin nhắn'}
        </button>}
        {!channel && searchOpen && searchField}
      </div>
      {channel && searchOpen && <div className="chat-thread__search-row">{searchField}</div>}
      {toolbarPanel}
    </div>
    <div className="chat-thread__body">
    <div tabIndex={0} aria-label="Lịch sử tin nhắn" className="chat-thread__scroll" ref={scrollArea} onScroll={(event) => {
      const pane = event.currentTarget;
      stickBottom.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 72;
      setAwayFromLatest(!stickBottom.current);
      markVisible();
    }}>
      {loading && <p className="chat-thread__state" role="status">Đang tải tin nhắn…</p>}
      {historyError && <div className="chat-thread__state" role="alert">Không tải được tin nhắn. <button type="button" className="chat-thread__text-button" onClick={() => void loadLatest(true)}>Thử lại</button></div>}
      {!loading && !historyError && messages.length === 0 && <p className="chat-thread__state">Chưa có tin nhắn. Hãy bắt đầu cuộc trò chuyện.</p>}
      {cursor && <div className="chat-thread__older">
        <button type="button" className="chat-thread__text-button" disabled={olderLoading} onClick={() => void loadOlder()}>{olderLoading ? 'Đang tải…' : 'Tải tin nhắn trước'}</button>
        {olderError && <p role="alert">Không tải được tin nhắn cũ. Vui lòng thử lại.</p>}
      </div>}
      {query.trim() && <p className="chat-thread__state" role="status">{filtered.length ? String(filtered.length) + ' kết quả trong tin đã tải' : 'Không có kết quả trong tin đã tải.'}</p>}
      <ol className="chat-thread__history" aria-label="Tin nhắn">
        {filtered.map((message) => {
          const self = message.sender_id === currentUserId;
          return <li className="chat-thread__item" data-self={self ? 'true' : undefined} key={message.id}>
            <div className="chat-thread__meta">
              <div className="chat-thread__sender">{renderSender ? renderSender(message) : <strong>{self && !channel ? 'Bạn' : getDisplayName(message.sender)}</strong>}</div>
              <ConversationTimestamp value={message.created_at} />
              {message.updated_at && message.updated_at !== message.created_at && <span>Đã sửa</span>}
            </div>
            <div className="chat-thread__bubble">
              {message.reply_to && !deleted.current.has(message.reply_to.id) && <blockquote>
                <strong>{message.reply_to.sender_name}</strong>
                <span>{message.reply_to.content || (message.reply_to.has_attachment ? 'Ảnh đính kèm' : 'Tin nhắn không còn khả dụng')}</span>
              </blockquote>}
              {message.content && <p>{message.content}</p>}
              {message.attachment_path && <MessageAttachmentImage messageId={message.id} initialUrl={message.attachment_url} />}
            </div>
            {writable && <div className="chat-thread__actions">
              <MessageReactions reactions={message.reactions ?? []} isSelf={self} onSelect={(emoji) => reactToMessage(message, emoji)} />
              <button type="button" className="chat-thread__icon" aria-label="Trả lời tin nhắn" title="Trả lời" disabled={!!operation} onClick={() => { setEditing(null); setReplyTo(message); composer.current?.focus(); }}><Reply size={16} aria-hidden="true" /></button>
              {self && message.content && <button type="button" className="chat-thread__icon" aria-label="Sửa tin nhắn" title="Sửa tin nhắn" disabled={!!operation} onClick={() => { setReplyTo(null); setEditing(message); setEditText(message.content ?? ''); composer.current?.focus(); }}><Pencil size={15} aria-hidden="true" /></button>}
              {self && <button type="button" className="chat-thread__icon chat-thread__danger" aria-label="Xóa tin nhắn" title="Xóa tin nhắn" disabled={!!operation} onClick={() => void remove(message)}><Trash2 size={15} aria-hidden="true" /></button>}
            </div>}
          </li>;
        })}
      </ol>
    </div>
      {channel && hasJumpToLatest && <button type="button" className="chat-thread__jump"
        title="Về tin mới nhất" aria-label="Về tin mới nhất" onClick={jumpToLatest}>
        <ArrowDown size={18} aria-hidden="true" />
      </button>}
    </div>
    {writable ? <form className="chat-thread__composer" onSubmit={(event) => { event.preventDefault(); void (editing ? saveEdit() : send()); }}>
      {(replyTo || editing) && <div className="chat-thread__context">
        <span>{editing ? 'Đang sửa tin nhắn' : 'Đang trả lời ' + getDisplayName(replyTo?.sender)}{replyTo && <small>{replyTo.content || 'Ảnh đính kèm'}</small>}</span>
        <button type="button" className="chat-thread__icon" aria-label={editing ? 'Hủy sửa' : 'Hủy trả lời'} disabled={!!operation} onClick={() => { setEditing(null); setReplyTo(null); setOperationError(''); composer.current?.focus(); }}><X size={17} aria-hidden="true" /></button>
      </div>}
      {operationError && <p className="chat-thread__error" role="alert">{operationError}</p>}
      {!editing && image.pickError && <p className="chat-thread__error" role="alert">{image.pickError}</p>}
      {!editing && image.previewUrl && <SelectedImagePreview previewUrl={image.previewUrl} disabled={!!operation} onRemove={image.clearImage} />}
      <div className="chat-thread__compose-row">
        {!editing && <>
          <input hidden type="file" ref={file} accept={ALLOWED_IMAGE_ACCEPT} aria-label="Chọn ảnh" onChange={(event) => {
            const picked = event.target.files?.[0]; if (picked) image.selectImage(picked);
            event.target.value = '';
          }} />
          <button type="button" className="chat-thread__icon" aria-label="Đính kèm ảnh" title="Đính kèm ảnh" disabled={!!operation} onClick={() => file.current?.click()}><ImagePlus size={22} aria-hidden="true" /></button>
        </>}
        <textarea ref={composer} rows={channel ? 1 : 2} aria-label={editing ? 'Nội dung đã sửa' : channelLabel ? 'Soạn tin nhắn cho kênh #' + channelLabel : 'Soạn tin nhắn'} placeholder={editing ? 'Sửa tin nhắn…' : channelLabel ? 'Nhắn tới #' + channelLabel : 'Viết tin nhắn…'} maxLength={MAX_LENGTH}
          value={editing ? editText : draft} disabled={!!operation} onChange={(event) => (editing ? setEditText : setDraft)(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        <button type="submit" className="chat-thread__send" disabled={!!operation || (editing ? !editText.trim() : (!draft.trim() && !image.hasImage))}>
          <Send size={18} aria-hidden="true" /><span>{editing ? (operation ? 'Đang lưu…' : 'Lưu') : (operation === 'send' ? 'Đang gửi…' : 'Gửi')}</span>
        </button>
      </div>
    </form> : <p className="chat-thread__read-only" role="status">
      {inaccessible ? 'Hiện không thể truy cập cuộc trò chuyện.' : readOnlyReason || (channel ? 'Bạn chỉ có quyền xem tin nhắn trong kênh này.' : 'Bạn chỉ có quyền xem cuộc trò chuyện này.')}
    </p>}
  </section>;
}
