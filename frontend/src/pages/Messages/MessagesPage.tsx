import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Image, MessageCircle, Plus, Search, Settings2, Users, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useLiveCollectionRefresh } from '../../hooks/useLiveCollectionRefresh';
import { DialogSurface } from '../../components/ui/Modal';
import { confirmAction } from '../../components/ui/appDialog';
import { addChatMembers, createChatGroup, getInboxThread, listInbox, markInboxRead, openDirect, removeChatMember, renameChatGroup,
  type ChatPerson, type InboxConversation } from '../../lib/inbox.api';
import { ChatPeoplePicker, PersonAvatar, personName } from './ChatPeoplePicker';
import { ChatThread } from './ChatThread';
import './messagesPage.css';

type DialogMode = 'direct' | 'group' | 'manage' | 'add';
const compactDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' });
const compactTime = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const localKey = (d: Date) => String(d.getFullYear()) + '-' + d.getMonth() + '-' + d.getDate();
const threadHref = (id: string) => '/messages/' + encodeURIComponent(id);

function displayDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) return '';
  return localKey(date) === localKey(new Date()) ? compactTime.format(date) : compactDate.format(date);
}

function otherParty(item: InboxConversation, self: string) {
  return item.participants.find(person => person.id !== self);
}
function threadName(item: InboxConversation, self: string) {
  return item.type === 'group_chat' ? item.name || 'Nhóm chat' : personName(otherParty(item, self));
}
function ThreadAvatar({ item, self }: { item: InboxConversation; self: string }) {
  return item.type === 'group_chat' ? <span className="inbox-group-icon" aria-hidden="true"><Users size={20} /></span>
    : <PersonAvatar person={otherParty(item, self)} size={42} />;
}
function previewText(item: InboxConversation, self: string) {
  const message = item.last_message;
  if (!message) return 'Chưa có tin nhắn';
  const prefix = message.sender_id === self ? 'Bạn: ' : item.type === 'group_chat'
    ? personName(item.participants.find(p => p.id === message.sender_id)) + ': ' : '';
  return prefix + (message.content || (message.has_attachment ? 'Đã gửi ảnh' : 'Tin nhắn'));
}

function GroupDetails({ item, self, close, onUpdate, onLeave, onAdd }: {
  item: InboxConversation; self: string; close: () => void;
  onUpdate: (item?: InboxConversation) => void; onLeave: () => void; onAdd: () => void;
}) {
  const titleId = useId();
  const isOwner = item.created_by === self;
  const [name, setName] = useState(item.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const busyRef = useRef(false);

  async function act(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch { setError('Không thể cập nhật nhóm chat. Vui lòng thử lại.'); }
    finally { setBusy(false); busyRef.current = false; }
  }

  const remove = (person: ChatPerson) => void act(async () => {
    if (!await confirmAction('Loại ' + personName(person) + ' khỏi nhóm chat?')) return;
    await removeChatMember(item.id, person.id);
    onUpdate();
  });

  return <DialogSurface onClose={close} dismissible={!busy} labelledBy={titleId} className="app-dialog inbox-dialog">
    <div className="app-dialog-header"><h2 id={titleId}>Thông tin nhóm chat</h2>
      <button type="button" className="app-dialog-close" aria-label="Đóng hộp thoại" onClick={close} disabled={busy}><X size={19} /></button>
    </div>
    {isOwner ? <form className="inbox-picker" onSubmit={e => {
      e.preventDefault();
      if (name.trim() && name.trim() !== item.name) void act(async () => { onUpdate(await renameChatGroup(item.id, name.trim())); });
    }}>
      <label className="inbox-field">Tên nhóm chat<input value={name} maxLength={80} disabled={busy} onChange={e => setName(e.target.value)} /></label>
      <div className="inbox-dialog-actions">
        <button className="inbox-quiet" type="button" onClick={onAdd} disabled={busy || item.participants.length >= 50}>Thêm thành viên</button>
        <button type="submit" className="inbox-primary" disabled={busy || !name.trim() || name.trim() === item.name}>Lưu tên nhóm</button>
      </div>
    </form> : <strong>{item.name || 'Nhóm chat'}</strong>}
    <ul className="inbox-people" aria-label="Thành viên nhóm chat">
      {item.participants.map(person => <li key={person.id} className="inbox-person">
        <PersonAvatar person={person} /><span><strong>{personName(person)}{person.id === self ? ' (Bạn)' : ''}</strong>
          {person.id === item.created_by && <small>Quản lý nhóm chat</small>}</span>
        {isOwner && person.id !== self && <button type="button" className="inbox-quiet" disabled={busy}
          aria-label={'Loại ' + personName(person)} onClick={() => remove(person)}>Loại</button>}
      </li>)}
    </ul>
    {error && <p role="alert" className="inbox-error">{error}</p>}
    <div className="inbox-dialog-actions">
      <button className="inbox-danger" type="button" disabled={busy} onClick={() => void act(async () => {
        if (!await confirmAction('Rời nhóm chat? Bạn sẽ không còn truy cập được tin nhắn của nhóm.')) return;
        await removeChatMember(item.id, self);
        onLeave();
      })}>Rời nhóm chat</button>
    </div>
  </DialogSurface>;
}

export function MessagesPage() {
  const { user } = useAuth();
  return user ? <Inbox key={user.id} self={user.id} /> : null;
}

function Inbox({ self }: { self: string }) {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const [rows, setRows] = useState<InboxConversation[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState('');
  const [dialog, setDialog] = useState<DialogMode | null>(null);
  const request = useRef<AbortController | null>(null);
  const read = useRef(new Map<string, string>());
  const activeId = useRef(conversationId);
  activeId.current = conversationId;

  const refresh = useCallback(async () => {
    request.current?.abort();
    const pending = new AbortController();
    request.current = pending;
    try {
      const data = await listInbox(pending.signal);
      if (!pending.signal.aborted) { setRows(data); setError(false); }
    } catch {
      if (!pending.signal.aborted) setError(true);
    } finally {
      if (!pending.signal.aborted) setReady(true);
    }
  }, []);
  useEffect(() => { void refresh(); return () => request.current?.abort(); }, [refresh]);
  useEffect(() => { setDialog(null); }, [conversationId]);
  useLiveCollectionRefresh({ enabled: true, table: 'conversations', watchPaths: ['/conversations/'], intervalMs: 12000, onRefresh: refresh });

  const listed = rows.find(item => item.id === conversationId);
  const [olderThread, setOlderThread] = useState<{ id: string; item: InboxConversation | null } | null>(null);
  const listedId = listed?.id;
  useEffect(() => {
    if (!conversationId || listedId || !ready) return;
    const pending = new AbortController();
    void getInboxThread(conversationId, pending.signal).then(item => {
      if (!pending.signal.aborted) setOlderThread({ id: conversationId, item });
    }).catch(() => {
      if (!pending.signal.aborted) setOlderThread({ id: conversationId, item: null });
    });
    return () => pending.abort();
  }, [conversationId, listedId, ready, rows]);
  const selected = listed ?? (olderThread?.id === conversationId ? olderThread?.item : null);
  const checkingThread = !!conversationId && !listedId && (!ready || olderThread?.id !== conversationId);

  const query = filter.trim().toLocaleLowerCase('vi-VN');
  const visible = rows.filter(item => !query || [threadName(item, self), ...item.participants.map(p => p.username ?? '')]
    .some(name => name.toLocaleLowerCase('vi-VN').includes(query)));
  const unread = rows.reduce((sum, row) => sum + row.unread_count, 0);

  const markActivity = useCallback((messageId?: string) => {
    const id = conversationId;
    if (!id || activeId.current !== id) return;
    if (!messageId) { void refresh(); return; }
    if (document.visibilityState === 'hidden' || read.current.get(id) === messageId) return;
    read.current.set(id, messageId);
    void markInboxRead(id, messageId).then(() => {
      void refresh();
    }).catch(() => {
      if (read.current.get(id) === messageId) read.current.delete(id);
    });
  }, [conversationId, refresh]);

  function update(item?: InboxConversation) {
    if (item) {
      setRows(previous => previous.map(row => row.id === item.id ? item : row));
      setOlderThread(previous => previous?.id === item.id ? { id: item.id, item } : previous);
    }
    void refresh();
  }

  return <main className="inbox-page">
    <div className="inbox-layout" data-thread-open={!!conversationId || undefined}>
      <aside className="inbox-sidebar" aria-label="Danh sách trò chuyện">
        <div className="inbox-sidebar-header">
          <div className="inbox-title"><MessageCircle size={22} aria-hidden="true" /><h1>Tin nhắn</h1>
            {unread > 0 && <span className="inbox-unread" aria-label={unread + ' tin chưa đọc'}>{unread > 99 ? '99+' : unread}</span>}
          </div>
          <div className="inbox-actions">
            <button type="button" className="inbox-primary" onClick={() => setDialog('direct')}><Plus size={17} aria-hidden="true" /> Tin nhắn mới</button>
            <button type="button" className="inbox-quiet" onClick={() => setDialog('group')}><Users size={17} aria-hidden="true" /> Tạo nhóm chat</button>
          </div>
          <label className="inbox-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Tìm cuộc trò chuyện" placeholder="Tìm cuộc trò chuyện" value={filter} onChange={e => setFilter(e.target.value)} />
          </label>
        </div>
        {error && <div className="inbox-notice" role="alert">Không tải được hộp thư. <button className="inbox-link-button" type="button" onClick={() => void refresh()}>Thử lại</button></div>}
        {!ready ? <p className="inbox-notice" role="status">Đang tải hộp thư…</p>
          : !visible.length ? <p className="inbox-notice">{query ? 'Không có cuộc trò chuyện phù hợp.' : !error ? 'Hãy bắt đầu cuộc trò chuyện đầu tiên.' : ''}</p>
          : <ul className="inbox-list" aria-label="Các cuộc trò chuyện">
              {visible.map(item => {
                const date = displayDate(item.last_message?.created_at ?? item.created_at);
                const active = item.id === conversationId;
                return <li key={item.id}>
                  <Link to={threadHref(item.id)} className="inbox-row" aria-current={active ? 'page' : undefined} data-unread={item.unread_count > 0 || undefined}>
                    <ThreadAvatar item={item} self={self} />
                    <span className="inbox-row-text"><strong>{threadName(item, self)}</strong>
                      <span className="inbox-preview">{item.last_message?.has_attachment && !item.last_message.content && <Image size={13} aria-hidden="true" />}
                        {previewText(item, self)}</span></span>
                    <span className="inbox-row-meta">{date && <time dateTime={item.last_message?.created_at ?? item.created_at}>{date}</time>}
                      {item.unread_count > 0 && <span className="inbox-unread" aria-label={item.unread_count + ' tin chưa đọc'}>{item.unread_count > 99 ? '99+' : item.unread_count}</span>}</span>
                  </Link>
                </li>;
              })}
            </ul>}
      </aside>
      <section className="inbox-thread-pane" aria-label="Hội thoại đang mở">
        {selected ? <>
          <header className="inbox-thread-header">
            <Link className="inbox-icon inbox-mobile-back" to="/messages" aria-label="Về danh sách trò chuyện"><ArrowLeft size={21} /></Link>
            <ThreadAvatar item={selected} self={self} />
            <div className="inbox-thread-title"><h2>{threadName(selected, self)}</h2>
              <p>{selected.type === 'group_chat' ? selected.participants.length + ' thành viên' : 'Trò chuyện riêng'}</p></div>
            {selected.type === 'group_chat' && <button className="inbox-icon" type="button" aria-label="Thông tin nhóm chat"
              title="Thông tin nhóm chat" onClick={() => setDialog('manage')}><Settings2 size={19} /></button>}
          </header>
          <ChatThread key={selected.id} conversationId={selected.id} currentUserId={self} onActivity={markActivity} />
        </> : <div className="inbox-empty">
          <span className="inbox-group-icon" aria-hidden="true"><MessageCircle size={24} /></span>
          <h2>{conversationId ? checkingThread ? 'Đang tải cuộc trò chuyện…' : 'Không thể mở cuộc trò chuyện này.' : 'Chọn một cuộc trò chuyện'}</h2>
          <p>{conversationId ? 'Bạn có thể quay về hộp thư hoặc thử tải lại.' : 'Nhắn riêng hoặc tạo nhóm chat, không cần mở phòng học.'}</p>
          {conversationId && <div className="inbox-actions">
            <Link className="inbox-quiet" to="/messages">Về hộp thư</Link>
            <button className="inbox-primary" type="button" onClick={() => void refresh()}>Tải lại</button>
          </div>}
        </div>}
      </section>
    </div>
    {(dialog === 'direct' || dialog === 'group' || (dialog === 'add' && selected?.type === 'group_chat' && selected.created_by === self)) &&
      <ChatPeoplePicker key={dialog} mode={dialog} excludedIds={dialog === 'add' ? selected!.participants.map(p => p.id) : [self]}
        availableSlots={dialog === 'add' ? Math.max(0, 50 - selected!.participants.length) : 49}
        onClose={() => setDialog(null)}
        onSubmit={async (name, people) => {
          const ids = people.map(person => person.id);
          if (dialog === 'add' && selected) {
            update(await addChatMembers(selected.id, ids));
            setDialog('manage');
            return;
          }
          const target = dialog === 'direct' ? await openDirect(ids[0]) : await createChatGroup(name, ids);
          setDialog(null);
          await refresh();
          navigate(threadHref(target.id));
        }} />}
    {dialog === 'manage' && selected?.type === 'group_chat' &&
      <GroupDetails key={selected.id} item={selected} self={self} close={() => setDialog(null)} onUpdate={update}
        onAdd={() => setDialog('add')} onLeave={() => { setRows(previous => previous.filter(row => row.id !== selected.id)); setDialog(null); navigate('/messages', { replace: true }); void refresh(); }} />}
  </main>;
}
