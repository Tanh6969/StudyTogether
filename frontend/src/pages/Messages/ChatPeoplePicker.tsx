import { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { FramedAvatar } from '../../components/ui/FramedAvatar';
import { DialogSurface } from '../../components/ui/Modal';
import { getAvatarInitials, getAvatarColor } from '../../utils/avatarUtils';
import { searchChatPeople, type ChatPerson } from '../../lib/inbox.api';
import './messagesPage.css';

export const personName = (person?: ChatPerson) =>
  person?.display_name?.trim() || person?.username?.trim() || 'Người dùng';

export function PersonAvatar({ person, size = 34 }: { person?: ChatPerson; size?: number }) {
  const name = personName(person);
  return <FramedAvatar size={size} initials={getAvatarInitials(name)} color={getAvatarColor(name)}
    userId={person?.id} avatarUrl={person?.avatar_url} frame={person?.avatar_frame} />;
}

export type PickerMode = 'direct' | 'group' | 'add';
const pickerTitle: Record<PickerMode, string> = {
  direct: 'Tin nhắn mới', group: 'Tạo nhóm chat', add: 'Thêm thành viên',
};

interface Props {
  mode: PickerMode;
  excludedIds: readonly string[];
  availableSlots: number;
  initialPeople?: readonly ChatPerson[];
  onClose: () => void;
  onSubmit: (name: string, people: ChatPerson[]) => Promise<void>;
}

export function ChatPeoplePicker({ mode, excludedIds, availableSlots, initialPeople = [], onClose, onSubmit }: Props) {
  const titleId = useId();
  const busyRef = useRef(false);
  const [phrase, setPhrase] = useState('');
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<ChatPerson[]>(() =>
    [...new Map(initialPeople.filter(person => !excludedIds.includes(person.id)).map(person => [person.id, person])).values()]
      .slice(0, mode === 'direct' ? 1 : Math.max(0, availableSlots)),
  );
  const [search, setSearch] = useState<{ query: string; people: ChatPerson[]; failed?: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const query = phrase.trim().replace(/^@/, '');
  const valid = query.length >= 2;
  const matches = (search?.query === query ? search.people : []).filter(p => !excludedIds.includes(p.id));
  const waiting = valid && search?.query !== query;
  const title = pickerTitle[mode];
  const max = mode === 'direct' ? 1 : availableSlots;
  const min = mode === 'group' ? 2 : 1;

  useEffect(() => {
    if (!valid) return;
    const request = new AbortController();
    const debounce = window.setTimeout(() => {
      void searchChatPeople(query, request.signal).then(people => {
        if (!request.signal.aborted) setSearch({ query, people });
      }).catch(() => {
        if (!request.signal.aborted) setSearch({ query, people: [], failed: true });
      });
    }, 250);
    return () => { window.clearTimeout(debounce); request.abort(); };
  }, [query, retry, valid]);

  function toggle(person: ChatPerson) {
    setSelected(previous => previous.some(p => p.id === person.id)
      ? previous.filter(p => p.id !== person.id)
      : mode === 'direct' ? [person]
      : previous.length < max ? [...previous, person] : previous);
    setError('');
  }

  function submit() {
    if (busyRef.current || selected.length < min || selected.length > max || (mode === 'group' && !name.trim())) return;
    busyRef.current = true;
    setPending(true);
    setError('');
    void onSubmit(name.trim(), selected).catch(() => {
      setError('Không thể hoàn tất thao tác. Kiểm tra lại kết nối rồi thử lại.');
    }).finally(() => { setPending(false); busyRef.current = false; });
  }

  return <DialogSurface onClose={onClose} dismissible={!pending} labelledBy={titleId} className="app-dialog inbox-dialog">
    <div className="app-dialog-header">
      <h2 id={titleId}>{title}</h2>
      <button type="button" aria-label="Đóng hộp thoại" className="app-dialog-close" disabled={pending} onClick={onClose}><X size={19} /></button>
    </div>
    <form className="inbox-picker" onSubmit={event => { event.preventDefault(); submit(); }}>
      {mode === 'group' && <label className="inbox-field">Tên nhóm chat
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} disabled={pending} />
      </label>}
      <label className="inbox-field">Tìm người dùng
        <span className="inbox-search">
          <Search size={17} aria-hidden="true" />
          <input data-dialog-initial-focus type="search" placeholder="Tên hiển thị hoặc @tên đăng nhập" value={phrase}
            maxLength={80} onChange={event => setPhrase(event.target.value)} disabled={pending} />
        </span>
      </label>
      {!!selected.length && <ul className="inbox-selected" aria-label="Người đã chọn">
        {selected.map(person => <li key={person.id}><button type="button" disabled={pending}
          aria-label={'Bỏ chọn ' + personName(person)} onClick={() => toggle(person)}>
          {personName(person)} <X size={14} aria-hidden="true" />
        </button></li>)}
      </ul>}
      {!valid ? <p className="inbox-muted">Nhập ít nhất 2 ký tự để tìm người.</p>
        : waiting ? <p role="status" className="inbox-muted">Đang tìm…</p>
        : search?.failed ? <p role="alert" className="inbox-muted">Không tìm được người dùng. <button className="inbox-link-button" type="button"
          onClick={() => { setSearch(null); setRetry(n => n + 1); }}>Thử lại</button></p>
        : !matches.length ? <p role="status" className="inbox-muted">Không tìm thấy người phù hợp.</p>
        : <ul className="inbox-people" aria-label="Kết quả tìm người dùng">
            {matches.map(person => {
              const checked = selected.some(p => p.id === person.id);
              return <li key={person.id}><label className="inbox-person">
                <PersonAvatar person={person} />
                <span><strong>{personName(person)}</strong>{person.username && <small>@{person.username}</small>}</span>
                <input type={mode === 'direct' ? 'radio' : 'checkbox'} name="chat-person" checked={checked}
                  onChange={() => toggle(person)} disabled={pending || (!checked && mode !== 'direct' && selected.length >= max)} />
              </label></li>;
            })}
          </ul>}
      {mode === 'group' && <p className="inbox-muted">Chọn ít nhất 2 người. Đây là nhóm chat, không phải nhóm học.</p>}
      {mode === 'add' && <p className="inbox-muted">Người được thêm có thể xem lịch sử tin nhắn của nhóm.</p>}
      {error && <p role="alert" className="inbox-error">{error}</p>}
      <div className="inbox-dialog-actions">
        <button type="button" className="inbox-quiet" onClick={onClose} disabled={pending}>Hủy</button>
        <button type="submit" className="inbox-primary" disabled={pending || selected.length < min || selected.length > max || (mode === 'group' && !name.trim())}>
          {pending ? 'Đang xử lý…' : mode === 'direct' ? 'Mở cuộc trò chuyện' : title}
        </button>
      </div>
    </form>
  </DialogSurface>;
}
