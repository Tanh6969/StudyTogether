import { Hash, Lock, ShieldCheck, StickyNote, Users } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { RestrictionBanner } from '../../components/ui/RestrictionBanner';
import type { Channel } from '../../lib/channel.types';
import type { Message } from '../../lib/message.types';
import type { BanResponse } from '../../lib/moderation.types';
import { getDisplayName } from '../../utils/userDisplay';
import { ChatThread } from '../Messages/ChatThread';
import { ChannelMemberActions, type MemberRemovalActions } from './ChannelMemberActions';
import './groupChannelPane.css';

interface Props {
  channel: Channel | null;
  loading: boolean;
  currentUserId: string | null;
  restriction?: BanResponse | null;
  onMessageSent?: (message: Message) => void;
  notes?: ReactNode;
  actions?: ReactNode;
  membersVisible?: boolean;
  onToggleMembers?: () => void;
  memberRemovalActions?: (userId: string) => MemberRemovalActions;
  memberActionError?: string | null;
}

export function GroupChannelPane({
  channel, loading, currentUserId, restriction, onMessageSent, notes, actions, membersVisible, onToggleMembers, memberRemovalActions, memberActionError,
}: Props) {
  const [notesOpen, setNotesOpen] = useState(false);
  const notesId = useId();
  const Icon = channel?.is_private ? Lock : Hash;
  const memberLabel = membersVisible ? 'Ẩn danh sách thành viên' : 'Hiện danh sách thành viên';
  const heading = <div className="group-channel-pane__identity">
    <span className="group-channel-pane__mark"><Icon size={17} aria-hidden="true" /></span>
    <div className="group-channel-pane__heading">
      <h2 title={channel ? '#' + channel.name : undefined}>{channel ? '#' + channel.name : 'Kênh chat'}</h2>
      {channel?.description && <p title={channel.description}>{channel.description}</p>}
    </div>
    {channel?.is_private && <span className="group-channel-pane__tag group-channel-pane__privacy">Kênh riêng</span>}
  </div>;
  const controls = <div className="group-channel-pane__controls">
    {notes && <button type="button" className="chat-thread__icon" aria-label="Ghi chú" title="Ghi chú của nhóm"
      aria-expanded={notesOpen} aria-controls={notesId} onClick={() => setNotesOpen(open => !open)}>
      <StickyNote size={18} aria-hidden="true" />
    </button>}
    {onToggleMembers && <button type="button" className="chat-thread__icon" aria-label={memberLabel} title={memberLabel}
      aria-expanded={!!membersVisible} onClick={onToggleMembers}><Users size={18} aria-hidden="true" /></button>}
    {actions}
  </div>;
  const notice = <>
    {notes && <div hidden={!notesOpen} id={notesId} className="group-channel-pane__notes">{notesOpen && notes}</div>}
    {memberActionError && <p className="channel-member-menu__error" role="alert">{memberActionError}</p>}
    {restriction && <RestrictionBanner ban={restriction} actionLabel="nhắn tin" style={{ margin: '.35rem var(--workspace-gutter)' }} />}
  </>;
  const canOpenThread = !!channel?.conversation_id && !!currentUserId;
  return <section className="group-channel-pane" aria-label="Kênh chat">
    {!canOpenThread && <>
      <header className="group-channel-pane__header">{heading}{controls}</header>
      {notice}
      <p className="group-channel-pane__state" role="status">
        {loading ? 'Đang tải kênh chat…' : !channel ? 'Chưa có kênh chat để mở.' : currentUserId ? 'Kênh chưa sẵn sàng để nhắn tin.' : 'Đăng nhập để mở cuộc trò chuyện.'}
      </p>
    </>}
    {channel?.conversation_id && currentUserId && (
      <ErrorBoundary key={currentUserId + ':' + channel.conversation_id}
        fallback={<><header className="group-channel-pane__header">{heading}{controls}</header>{notice}<p className="group-channel-pane__state" role="alert">Không thể hiển thị tin nhắn trong kênh này.</p></>}>
        <ChatThread variant="channel" channelName={channel.name} conversationId={channel.conversation_id}
          currentUserId={currentUserId} canSend={!restriction} onMessageSent={onMessageSent}
          toolbarStart={heading} toolbarActions={controls} toolbarPanel={notice}
          renderSender={(message) => {
            const author = message.sender;
            const self = message.sender_id === currentUserId;
            const isStaff = author.role === 'moderator' || author.role === 'admin';
            return <>
              <ChannelMemberActions person={{ ...author, id: message.sender_id }} currentUserId={currentUserId}
                label={<strong>{getDisplayName(author)}{self ? ' (Bạn)' : ''}</strong>}
                {...memberRemovalActions?.(message.sender_id)} />
              {isStaff && <span className="group-channel-pane__tag"><ShieldCheck size={13} aria-hidden="true" /> Kiểm duyệt viên</span>}
            </>;
          }} />
      </ErrorBoundary>
    )}
  </section>;
}
