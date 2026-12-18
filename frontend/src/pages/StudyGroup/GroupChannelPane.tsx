import { Hash, Lock, ShieldCheck } from 'lucide-react';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { RestrictionBanner } from '../../components/ui/RestrictionBanner';
import type { Channel } from '../../lib/channel.types';
import type { Message } from '../../lib/message.types';
import type { BanResponse } from '../../lib/moderation.types';
import { getDisplayName } from '../../utils/userDisplay';
import { ChatThread } from '../Messages/ChatThread';
import { ChannelMemberActions } from './ChannelMemberActions';
import './groupChannelPane.css';

interface Props {
  channel: Channel | null;
  loading: boolean;
  currentUserId: string | null;
  restriction?: BanResponse | null;
  onMessageSent?: (message: Message) => void;
}

export function GroupChannelPane({ channel, loading, currentUserId, restriction, onMessageSent }: Props) {
  if (!channel) return <section className="group-channel-pane group-channel-pane--empty" aria-label="Kênh chat">
    <Hash size={28} aria-hidden="true" />
    <p role="status">{loading ? 'Đang tải kênh chat…' : 'Chưa có kênh chat để mở.'}</p>
  </section>;

  const Icon = channel.is_private ? Lock : Hash;
  return <section className="group-channel-pane" aria-label="Kênh chat">
    <header className="group-channel-pane__header">
      <span className="group-channel-pane__mark"><Icon size={18} aria-hidden="true" /></span>
      <div className="group-channel-pane__heading">
        <h2>#{channel.name}</h2>
        {channel.description && <p>{channel.description}</p>}
      </div>
      {channel.is_private && <span className="group-channel-pane__tag">Kênh riêng</span>}
    </header>
    {restriction && <RestrictionBanner ban={restriction} actionLabel="nhắn tin" style={{ margin: '.5rem var(--workspace-gutter) 0' }} />}
    {channel.conversation_id && currentUserId ? (
      <ErrorBoundary key={currentUserId + ':' + channel.conversation_id}
        fallback={<p className="group-channel-pane__state" role="alert">Không thể hiển thị tin nhắn trong kênh này.</p>}>
        <ChatThread variant="channel" channelName={channel.name} conversationId={channel.conversation_id}
          currentUserId={currentUserId} canSend={!restriction} onMessageSent={onMessageSent}
          renderSender={(message) => {
            const author = message.sender;
            const self = message.sender_id === currentUserId;
            const isStaff = author.role === 'moderator' || author.role === 'admin';
            return <>
              <ChannelMemberActions person={{ ...author, id: message.sender_id }} currentUserId={currentUserId} />
              <strong>{getDisplayName(author)}{self ? ' (Bạn)' : ''}</strong>
              {isStaff && <span className="group-channel-pane__tag"><ShieldCheck size={13} aria-hidden="true" /> Kiểm duyệt viên</span>}
            </>;
          }} />
      </ErrorBoundary>
    ) : <p className="group-channel-pane__state" role="status">{currentUserId ? 'Kênh chưa sẵn sàng để nhắn tin.' : 'Đăng nhập để mở cuộc trò chuyện.'}</p>}
  </section>;
}
