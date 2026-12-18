import { FramedAvatar } from '../ui/FramedAvatar';
import { Shield, ShieldOff, UserPlus, Users } from 'lucide-react';
import { ChannelMemberActions, type MemberRemovalActions } from '../../pages/StudyGroup/ChannelMemberActions';
import type { GroupMember } from '../../lib/group.types';
import type { AuthUser } from '../../hooks/useAuth';
import { getAvatarInitials, getAvatarColor } from '../../utils/avatarUtils';
import { getDisplayName } from '../../utils/userDisplay';

export interface GroupMembersPanelProps {
  /** Active group members only -- callers filter by status before passing them in. For a
   * private Channel this may instead be the composed private-channel participant list
   * (channel_members + Group managers) -- see StudyGroupDetail.tsx's `displayedMembers`.
   * This component only renders whatever list it's given; it doesn't know which one it is. */
  members: GroupMember[];
  currentUserId: string | null;
  currentUser: AuthUser;
  /** Owner-only: role changes (promote/demote), "Xóa khỏi nhóm". Backend independently
   * re-checks this via is_group_owner on PUT .../role and DELETE /groups/{id}/members/{id}
   * -- this prop only controls whether the controls are shown, never the actual authorization. */
  isOwner: boolean;
  /** Owner or active moderator: gates the Invite button and "Xóa khỏi kênh" (backend:
   * is_group_manager on POST /invitations/ and DELETE /channels/{id}/members/{id}). */
  isGroupManager: boolean;
  /** Whether the currently active Channel is private -- "Xóa khỏi kênh" only exists as a
   * concept for a private Channel (public-channel access derives entirely from Group
   * membership, there is nothing channel-specific to revoke). */
  isPrivateChannel: boolean;
  /** user_id set of members with an explicit `channel_members` row for the active private
   * Channel (see StudyGroupDetail.tsx's `channelMembers`). A Group owner/moderator who is
   * only present in `members` via manager-access fallback (no explicit row) is NOT in this
   * set -- DELETE /channels/{id}/members/{id} would 404 for them, so "Xóa khỏi kênh" must
   * not be offered for them at all (removing their private-channel access, if that's even
   * desired, is a Group-role decision, not this endpoint's job). */
  explicitChannelMemberUserIds: Set<string>;
  /** `member.id` of the membership row currently being mutated (promote/demote/"Xóa khỏi
   * nhóm"), or null. Used to disable that row's controls and prevent duplicate-click
   * mutations. */
  pendingMemberId: string | null;
  /** `user_id` of the member currently being removed from the active Channel ("Xóa khỏi
   * kênh"), or null -- separate tracker from `pendingMemberId` since a channel_members row
   * has no corresponding GroupMember.id of its own (see the synthetic fallback entries in
   * StudyGroupDetail.tsx's composeDisplayedMembers). */
  channelActionPendingUserId: string | null;
  error: string | null;
  onPromote: (member: GroupMember) => void;
  onDemote: (member: GroupMember) => void;
  /** "Xóa khỏi nhóm" -- reuses the Group's existing member-removal flow (confirmation +
   * DELETE /groups/{id}/members/{id}), unchanged from before this menu existed. */
  onRemove: (member: GroupMember) => void;
  /** "Xóa khỏi kênh" -- removes the member's explicit `channel_members` row for the active
   * private Channel (confirmation + DELETE /channels/{id}/members/{id}). */
  onKickFromChannel: (member: GroupMember) => void;
  onInviteClick: () => void;
}

export function GroupMembersPanel({
  members,
  currentUserId,
  currentUser,
  isOwner,
  isGroupManager,
  isPrivateChannel,
  explicitChannelMemberUserIds,
  pendingMemberId,
  channelActionPendingUserId,
  error,
  onPromote,
  onDemote,
  onRemove,
  onKickFromChannel,
  onInviteClick,
}: GroupMembersPanelProps) {

  const memberDisplay = (member: GroupMember) => {
    const isSelf = member.user_id === currentUserId;
    const name = isSelf ? `${currentUser.name} (Bạn)` : getDisplayName(member.user);
    return {
      name,
      initials: isSelf ? currentUser.initials : getAvatarInitials(name),
      color: isSelf ? currentUser.color : getAvatarColor(name),
      avatarUrl: isSelf ? currentUser.avatarUrl : member.user.avatar_url,
      userId: member.user_id,
      frame: member.user.avatar_frame,
    };
  };

  const owners = members.filter((m) => m.role === 'owner');
  const others = members.filter((m) => m.role !== 'owner');

  const renderIdentity = (member: GroupMember, roleLabel?: string | null) => {
    const display = memberDisplay(member);
    const isOther = !!currentUserId && member.user_id !== currentUserId;
    const options: MemberRemovalActions = {
      removeChannel: isOther && isPrivateChannel && isGroupManager && explicitChannelMemberUserIds.has(member.user_id)
        ? { run: () => onKickFromChannel(member), disabled: channelActionPendingUserId !== null,
            pending: channelActionPendingUserId === member.user_id } : undefined,
      removeGroup: isOther && isOwner && member.status === 'active' && member.role !== 'owner'
        ? { run: () => onRemove(member), disabled: pendingMemberId !== null,
            pending: pendingMemberId === member.id } : undefined,
    };
    return <ChannelMemberActions {...options} person={{ ...member.user, id: member.user_id }} currentUserId={currentUserId}
      avatar={<FramedAvatar userId={display.userId} size={36} initials={display.initials} color={display.color} avatarUrl={display.avatarUrl} frame={display.frame} />}
      label={<span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', color: 'var(--ui-text)', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{display.name}</span>
        {roleLabel && <span style={{ display: 'block', color: 'var(--ui-subtle)', fontSize: 12 }}>{roleLabel}</span>}
      </span>} />;
  };

  return (
    <div style={{ width: 280, flexShrink: 0, display: 'flex', flexDirection: 'column', background: 'light-dark(#F8FAFC, var(--ui-canvas))', borderLeft: '1px solid light-dark(#E2E8F0, var(--ui-border))' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid light-dark(#E2E8F0, var(--ui-border))', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'light-dark(white, var(--ui-surface))' }}>
        <div style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontWeight: '700', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%' }}>
          <Users size={18} color="var(--ui-accent-ink)" /> Thành viên ({members.length})
        </div>
      </div>

      {error && (
        <div style={{ margin: '12px 16px 0 16px', padding: '10px 12px', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 12.5 }}>
          {error}
        </div>
      )}

      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div>
          <div style={{ color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 11, fontFamily: 'var(--app-font)', fontWeight: '700', textTransform: 'uppercase', marginBottom: 12 }}>Trưởng nhóm</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {owners.map((member) => {
              return <div key={member.id} className="group-members-row">{renderIdentity(member, 'Host')}</div>;
            })}
          </div>
        </div>

        <div>
          <div style={{ color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 11, fontFamily: 'var(--app-font)', fontWeight: '700', textTransform: 'uppercase', marginBottom: 12 }}>Thành viên</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {others.length === 0 && <div style={{ color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 13, padding: '8px' }}>Chưa có thành viên khác.</div>}
            {others.map((member) => {
              const isPending = pendingMemberId === member.id;
              const roleLabel = member.role === 'moderator' ? (isPending ? 'Đang xử lý...' : 'Điều hành viên') : null;
              return (
                <div key={member.id} className="group-members-row">
                  {renderIdentity(member, roleLabel)}
                  {isOwner && member.status === 'active' ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                        {member.role === 'member' ? (
                          <button
                            onClick={() => onPromote(member)}
                            disabled={isPending}
                            title="Thăng làm điều hành viên"
                            style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: 4, cursor: isPending ? 'not-allowed' : 'pointer', color: isPending ? 'var(--ui-subtle)' : 'var(--ui-violet)' }}
                          >
                            <Shield size={14} />
                          </button>
                        ) : (
                          <button
                            onClick={() => onDemote(member)}
                            disabled={isPending}
                            title="Hạ xuống thành viên"
                            style={{ width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: 4, cursor: isPending ? 'not-allowed' : 'pointer', color: isPending ? 'var(--ui-subtle)' : 'var(--ui-violet)' }}
                          >
                            <ShieldOff size={14} />
                          </button>
                        )}
                      </div>
                    ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Invite Button -- only an active group owner/moderator may create invitations
          (backend rule, is_group_manager on POST /invitations/); this is UX-only, the
          endpoint independently re-checks the same rule. */}
      {isGroupManager && (
        <div style={{ padding: '16px', borderTop: '1px solid light-dark(#E2E8F0, var(--ui-border))', background: 'light-dark(white, var(--ui-surface))' }}>
          <button
            onClick={onInviteClick}
            style={{ width: '100%', padding: '10px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 6, fontWeight: '600', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, cursor: 'pointer' }}
          >
            <UserPlus size={18} /> Mời thêm người
          </button>
        </div>
      )}
    </div>
  );
}
