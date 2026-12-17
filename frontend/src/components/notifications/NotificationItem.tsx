import React, { memo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Heart,
  MessageSquare,
  Reply,
  FileText,
  Flame,
  Users,
  Sun,
  Clock,
  AlertTriangle,
  Mail,
  UserPlus,
  Check,
  X,
} from 'lucide-react';
import type { NotificationItem as NotificationItemType } from '../../types/notification';
import { formatNotification } from './notificationFormatter';
import { FramedAvatar } from '../ui/FramedAvatar';
import { getAvatarColor, getAvatarInitials } from '../../utils/avatarUtils';
import { declineInvitation, redeemInvitationById } from '../../lib/invitation.api';
import { targetRoute } from '../../lib/invitationNavigation';

interface NotificationItemProps {
  item: NotificationItemType;
  onMarkAsRead: (id: string, category: NotificationItemType['category']) => void;
  onCloseModal?: () => void;
}

function renderIcon(iconName: string, emoji?: string) {
  if (emoji) {
    return <span style={{ fontSize: 13, lineHeight: 1 }}>{emoji}</span>;
  }
  switch (iconName) {
    case 'heart':
      return <Heart size={14} fill="var(--ui-danger)" color="var(--ui-danger)" />;
    case 'comment':
      return <MessageSquare size={14} color="var(--ui-accent-ink)" />;
    case 'reply':
      return <Reply size={14} color="var(--ui-violet)" />;
    case 'file':
      return <FileText size={14} color="var(--ui-success)" />;
    case 'flame':
      return <Flame size={14} color="var(--ui-warning)" />;
    case 'users':
      return <Users size={14} color="var(--ui-violet)" />;
    case 'sun':
      return <Sun size={14} color="var(--ui-warning)" />;
    case 'clock':
      return <Clock size={14} color="var(--ui-violet)" />;
    case 'alert':
      return <AlertTriangle size={14} color="var(--ui-danger)" />;
    case 'invite':
      return <UserPlus size={14} color="var(--ui-success)" />;
    case 'message':
    default:
      return <Mail size={14} color="var(--ui-accent-ink)" />;
  }
}

export const NotificationItem: React.FC<NotificationItemProps> = memo(({ item, onMarkAsRead, onCloseModal }) => {
  const navigate = useNavigate();
  const formatted = formatNotification(item);
  const [isBusy, setIsBusy] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [actionDone, setActionDone] = useState<'accepted' | 'declined' | 'error' | null>(null);

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!item.is_read) {
      onMarkAsRead(item.id, item.category);
    }
    if (onCloseModal) {
      onCloseModal();
    }
    navigate(formatted.targetLink);
  };

  const handleAcceptInvitation = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.invitation_id || isBusy) return;
    setIsBusy(true);
    try {
      const result = await redeemInvitationById(item.invitation_id);
      onMarkAsRead(item.id, item.category);
      setActionDone('accepted');
      if (onCloseModal) onCloseModal();
      if (result.outcome === 'group_membership_required') {
        navigate(`/groups/${result.target.group_id}`);
        return;
      }
      navigate(targetRoute(result.target));
    } catch {
      setActionDone('error');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeclineInvitation = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.invitation_id || isBusy) return;
    setIsBusy(true);
    try {
      await declineInvitation(item.invitation_id);
      onMarkAsRead(item.id, item.category);
      setActionDone('declined');
    } catch {
      setActionDone('error');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
        padding: '12px 16px',
        minHeight: 60,
        borderRadius: 8,
        cursor: 'pointer',
        backgroundColor: isHovered ? 'var(--ui-raised, #F2F3F5)' : 'transparent',
        transition: 'background-color 0.15s ease',
        position: 'relative',
        flexShrink: 0,
        boxSizing: 'border-box',
        width: '100%',
      }}
    >
      {/* Avatar with type badge overlay */}
      <div style={{ position: 'relative', flexShrink: 0 }}>
        <FramedAvatar userId={item.actor_id} size={40} initials={getAvatarInitials(formatted.actorName)} color={getAvatarColor(formatted.actorName)}
          avatarUrl={item.data?.actor_avatar_url ?? formatted.actorAvatarUrl} frame={item.data?.actor_avatar_frame} />
        <div
          style={{
            position: 'absolute',
            bottom: -8,
            right: -4,
            width: 22,
            height: 22,
            borderRadius: '50%',
            backgroundColor: 'var(--ui-surface, #fff)',
            border: '2px solid var(--ui-surface, #fff)',
            boxShadow: '0 1px 3px rgba(0,0,0,0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            lineHeight: 0,
          }}
        >
          {renderIcon(formatted.iconName, formatted.emoji)}
        </div>
      </div>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0, paddingRight: item.is_read ? 0 : 8 }}>
        <a href={formatted.targetLink} className="notification-entry__activate"
          onClick={(event) => {
            event.stopPropagation();
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) handleClick(event);
          }}
          style={{ fontSize: 14, lineHeight: '20px', overflowWrap: 'anywhere' }}>
          <span
            style={{
              fontWeight: item.is_read ? 600 : 700,
              color: item.is_read ? 'var(--ui-muted, #65676B)' : 'var(--ui-text, #050505)',
            }}
          >
            {formatted.actorName}
          </span>{' '}
          <span
            style={{
              fontWeight: item.is_read ? 400 : 500,
              color: item.is_read ? 'var(--ui-muted, #65676B)' : 'var(--ui-text, #050505)',
            }}
          >
            {formatted.previewText}
          </span>
        </a>

        {/* Action Buttons for Invitations */}
        {item.invitation_id && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            {actionDone === 'accepted' ? (
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ui-success)' }}>✓ Đã tham gia</span>
            ) : actionDone === 'declined' ? (
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ui-muted, #64748B)' }}>Đã từ chối</span>
            ) : (
              <>
                <button
                  onClick={handleDeclineInvitation}
                  disabled={isBusy}
                  style={{
                    padding: '4px 10px',
                    background: 'var(--ui-surface, #fff)',
                    color: 'var(--ui-muted, #64748B)',
                    border: '1px solid var(--ui-border, #CBD5E1)',
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: isBusy ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <X size={12} /> Từ chối
                </button>
                <button
                  onClick={handleAcceptInvitation}
                  disabled={isBusy}
                  style={{
                    padding: '4px 10px',
                    background: 'var(--ui-accent, #00236f)',
                    color: 'var(--ui-accent-text, #fff)',
                    border: 'none',
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: isBusy ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Check size={12} /> Tham gia
                </button>
              </>
            )}
          </div>
        )}

        <div
          style={{
            fontSize: 12,
            color: item.is_read ? 'var(--ui-muted, #64748B)' : 'var(--ui-accent, #00236f)',
            fontWeight: item.is_read ? 400 : 600,
            marginTop: 4,
          }}
        >
          {formatted.timeAgo}
        </div>
      </div>

      {/* Unread blue dot */}
      {!item.is_read && (
        <div
          style={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            backgroundColor: 'var(--ui-accent)',
            flexShrink: 0,
            alignSelf: 'center',
          }}
        />
      )}
    </div>
  );
});

NotificationItem.displayName = 'NotificationItem';
