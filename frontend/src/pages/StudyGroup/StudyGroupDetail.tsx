import { DialogSurface } from '../../components/ui/Modal';
import { confirmAction } from '../../components/ui/appDialog';
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
    Hash,
    Video,
    FileText,
    Settings,
    UserPlus,
    ChevronDown,
    Lock,
    LogOut,
    Plus,
    MoreVertical,
    Trash2,
    Ticket,
    Download,
    Flame,
    ListChecks,
    MessagesSquare,
    Users,
    Clock,
    Globe,
    X
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useGroupTableRealtime } from '../../hooks/useGroupTableRealtime';
import { useGroupResources } from '../../hooks/useGroupResources';
import { useLiveCollectionRefresh } from '../../hooks/useLiveCollectionRefresh';
import { useGroupNotes } from '../../hooks/useGroupNotes';
import { NotesStackPanel } from './NotesStackPanel';
import './groupWorkspace.css';
import { TaskFlowBoard } from './TaskFlowBoard';
import { GroupChannelPane } from './GroupChannelPane';
import type { Message } from '../../lib/message.types';
import { WorkspaceTabs, HeaderIconButton } from '../../components/groups/WorkspaceTabs';
import { rememberWorkspace } from '../../lib/workspaceNavigation';
import { ResourceFileIcon } from '../../components/groups/ResourceFileIcon';
import { ApiError } from '../../lib/apiClient';
import { deleteGroup, getGroup, getMyMemberships, listGroupMembers, leaveGroup, leaveGroupAsOwner, removeMember, updateMemberRole } from '../../lib/group.api';
import { InviteModal } from '../../components/invitations/InviteModal';
import { GroupStreakStrip } from '../../components/groups/GroupStreakStrip';
import { FramedAvatar } from '../../components/ui/FramedAvatar';
import { JoinByCodeModal } from '../../components/invitations/JoinByCodeModal';
import { GroupSettingsModal } from '../../components/groups/GroupSettingsModal';
import { GroupMembersPanel } from '../../components/groups/GroupMembersPanel';
import { GroupAccessNotice } from '../../components/groups/GroupAccessNotice';
import { OwnerLeaveModal } from '../../components/groups/OwnerLeaveModal';
import { createChannel, deleteChannel, getChannel, listChannelMembers, listChannelsByGroup, removeChannelMember } from '../../lib/channel.api';
import { createStudyRoom, deleteStudyRoom, getStudyRoom, listStudyRoomsByGroup } from '../../lib/studyRoom.api';
import { preloadStudyRoomPage } from './studyRoomPage';
import { MeetingArchiveButton } from './meeting/MeetingArchive';
import { useStudyRoomMembersRealtime } from '../../hooks/useStudyRoomMembersRealtime';
import { useRoomPresence } from '../../hooks/useRoomPresence';
import type { Group, GroupMember } from '../../lib/group.types';
import type { Channel, ChannelMember } from '../../lib/channel.types';
import type { StudyRoom } from '../../lib/studyRoom.types';
import { getAvatarInitials, getAvatarColor } from '../../utils/avatarUtils';
import { getDisplayName } from '../../utils/userDisplay';

/** A private-channel participant must still be an active group member.
 * Explicit channel rows persist after group removal, but no longer confer access.
 * Active group managers still have access without an explicit channel row. */
export function composeDisplayedMembers(
  mainView: 'chat' | 'rooms' | 'documents' | 'tasks',
  isPrivateChannel: boolean,
  activeMembers: GroupMember[],
  channelMembers: ChannelMember[]
): GroupMember[] {
  if (mainView !== 'chat' || !isPrivateChannel) return activeMembers;
  const explicit = new Set(channelMembers.map(member => member.user_id));
  return activeMembers.filter(member => member.role === 'owner' || member.role === 'moderator' || explicit.has(member.user_id));
}

export function StudyGroupDetail() {
  const navigate = useNavigate();
  const { id: groupId } = useParams();
  const { user, currentUser, getBan } = useAuth();
  const messageBan = getBan('message');
  const currentUserId = user?.id ?? null;

  // Dynamic States
  const [activeChannel, setActiveChannel] = useState('');
  const workspaceLocation = useLocation();
  const taskBoardRequested = new URLSearchParams(workspaceLocation.search).get('tab') === 'tasks';
  const [mainView, setMainView] = useState<'chat' | 'rooms' | 'documents' | 'tasks'>(() => taskBoardRequested ? 'tasks' : 'rooms');
  useEffect(() => {
    if (taskBoardRequested) setMainView('tasks');
  }, [taskBoardRequested, workspaceLocation.key]);

  // Group Settings & Dropdown Menu States
  const [showGroupMenu, setShowGroupMenu] = useState(false);
  const [groupNavExpanded, setGroupNavExpanded] = useState(false);

  // Group Notes: shared content maintained by the Group Owner/Moderator (real, group-scoped,
  // persisted via backend -- see note_router.py). Displayed as a paper stack (see
  // NotesStackPanel): exactly one Note focused/visible at a time, navigated via Previous/Next.
  // All stack/composer/editor state lives in the hook -- this page only wires it to the panel.
  const groupNotesController = useGroupNotes(groupId);

  // Real Group/Channel/Study Room domain state (replaces the previous hard-coded mock group).
  const [group, setGroup] = useState<Group | null>(null);
  const groupReadVersion = useRef({ issued: 0, applied: 0 });
  const currentScope = useRef({ groupId, currentUserId });
  currentScope.current = { groupId, currentUserId };
  const isCurrentScope = (id: string | undefined, userId: string | null) =>
    currentScope.current.groupId === id && currentScope.current.currentUserId === userId;
  const replaceGroup = (updated: Group) => {
    if (!isCurrentScope(updated.id, currentUserId)) return;
    groupReadVersion.current.applied = ++groupReadVersion.current.issued;
    setGroup(updated);
  };
  const [channels, setChannels] = useState<Channel[]>([]);
  const [studyRooms, setStudyRooms] = useState<StudyRoom[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  // Private-channel-only roster (see `displayedMembers` below) -- fetched separately from
  // groupMembers, only while the active channel is private. Left empty/unused for a public
  // channel, whose sidebar is driven by groupMembers directly (unchanged behavior).
  const [channelMembers, setChannelMembers] = useState<ChannelMember[]>([]);
  const [loadedChannelMembersId, setLoadedChannelMembersId] = useState<string | null>(null);
  const [isChannelMembersLoading, setIsChannelMembersLoading] = useState(false);
  const [channelMembersError, setChannelMembersError] = useState<string | null>(null);
  // "Xóa khỏi kênh" mutation state -- keyed by user_id (not a GroupMember.id) since a
  // channel_members row has no membership id of its own; mirrors memberActionPendingId/
  // memberActionError below, which is the equivalent tracker for "Xóa khỏi nhóm".
  const [channelActionPendingUserId, setChannelActionPendingUserId] = useState<string | null>(null);
  const [channelActionError, setChannelActionError] = useState<string | null>(null);
  
  // Independent loading states for Lazy Loading
  const [isGroupLoading, setIsGroupLoading] = useState(true);
  const [isChannelsLoading, setIsChannelsLoading] = useState(true);
  const [isRoomsLoading, setIsRoomsLoading] = useState(true);
  const [isMembersLoading, setIsMembersLoading] = useState(true);
  
  const [loadError, setLoadError] = useState<{ status: number | null; message: string } | null>(null);
  // Per-list load failures. Shown as an error with a retry button -- never as an empty list,
  // which used to look exactly like "this group has no rooms/channels" until a page refresh.
  const [listErrors, setListErrors] = useState<{ channels?: string; rooms?: string; members?: string }>({});
  const listLoadSeqRef = useRef({ channels: 0, rooms: 0, members: 0 });

  // Leave-group mutation state
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  // Owner leaving: they must first pick who becomes the new owner (backend answers a plain
  // self-leave with 409).
  const [isOwnerLeaveOpen, setIsOwnerLeaveOpen] = useState(false);

  // Group Settings modal state
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // Member role-change / removal mutation state -- a single pending action at a time,
  // mirrors the single-flag pattern used by isDeletingChannel/isDeletingRoom below.
  const memberMutation = useRef(false);
  const channelMutation = useRef(false);
  const [memberActionPendingId, setMemberActionPendingId] = useState<string | null>(null);
  const [memberActionError, setMemberActionError] = useState<string | null>(null);

  // Create Study Room modal state
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [channelToInvite, setChannelToInvite] = useState<Channel | null>(null);
  const [roomToInvite, setRoomToInvite] = useState<StudyRoom | null>(null);
  // Dedicated Join Study Room / Join Private Channel entry points (see JoinByCodeModal) --
  // distinct from the group-level "Mời thêm người" (create invitation) flow above.
  const [isJoinRoomModalOpen, setIsJoinRoomModalOpen] = useState(false);
  const [isJoinChannelModalOpen, setIsJoinChannelModalOpen] = useState(false);

  const [isCreateRoomModalOpen, setIsCreateRoomModalOpen] = useState(false);
  const [createRoomName, setCreateRoomName] = useState('');
  const [createRoomDescription, setCreateRoomDescription] = useState('');
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [createRoomIsPrivate, setCreateRoomIsPrivate] = useState(false);
  const [createRoomError, setCreateRoomError] = useState<string | null>(null);

  // Create Channel modal state
  const [isCreateChannelModalOpen, setIsCreateChannelModalOpen] = useState(false);
  const [createChannelName, setCreateChannelName] = useState('');
  const [createChannelDescription, setCreateChannelDescription] = useState('');
  const [createChannelIsPrivate, setCreateChannelIsPrivate] = useState(false);
  const [isCreatingChannel, setIsCreatingChannel] = useState(false);
  const [createChannelError, setCreateChannelError] = useState<string | null>(null);

  // Delete Channel: confirmation modal state (opened from the chat header "⋮" menu)
  const [channelPendingDelete, setChannelPendingDelete] = useState<Channel | null>(null);
  const [isDeletingChannel, setIsDeletingChannel] = useState(false);
  const [deleteChannelError, setDeleteChannelError] = useState<string | null>(null);

  // Delete Study Room: confirmation modal state (opened from the rooms header "⋮" menu)
  const [roomPendingDelete, setRoomPendingDelete] = useState<StudyRoom | null>(null);
  const [isDeletingRoom, setIsDeletingRoom] = useState(false);
  const [deleteRoomError, setDeleteRoomError] = useState<string | null>(null);

  // Workspace header tabs: which room tab is open, and which header "more" menu is open.
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [openHeaderMenu, setOpenHeaderMenu] = useState<'channel' | 'room' | null>(null);
  useEffect(() => {
    if (!openHeaderMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest('[data-header-menu]')) setOpenHeaderMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenHeaderMenu(null); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openHeaderMenu]);

  /** Loads the group's channels / rooms / members. Used on mount and by the "Thử lại" button,
   * which only re-fetches the lists that failed. Responses from an older call (another group,
   * or a superseded retry) are ignored via the sequence number. */
  const loadLists = useCallback(
    async (which: Array<'channels' | 'rooms' | 'members'>, silent = false) => {
      if (!groupId) return;
      const seq = { ...listLoadSeqRef.current };
      for (const key of which) seq[key] = ++listLoadSeqRef.current[key];
      const stale = (key: 'channels' | 'rooms' | 'members') => seq[key] !== listLoadSeqRef.current[key];
      const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);
      setListErrors((prev) => {
        const next = { ...prev };
        for (const key of which) delete next[key];
        return next;
      });
      const jobs: Promise<void>[] = [];
      if (which.includes('channels')) {
        if (!silent) setIsChannelsLoading(true);
        jobs.push(
          listChannelsByGroup(groupId)
            .then((data) => {
              if (stale('channels')) return;
              setChannels(data);
              setActiveChannel((prev) => (data.some((c) => c.id === prev) ? prev : (data[0]?.id ?? '')));
            })
            .catch((err) => {
              if (!stale('channels')) setListErrors((prev) => ({ ...prev, channels: message(err, 'Không tải được danh sách kênh.') }));
            })
            .finally(() => {
              if (!stale('channels')) setIsChannelsLoading(false);
            })
        );
      }
      if (which.includes('rooms')) {
        if (!silent) setIsRoomsLoading(true);
        jobs.push(
          listStudyRoomsByGroup(groupId)
            .then((data) => {
              if (!stale('rooms')) {
                setStudyRooms(data);
                if (data.length > 0) preloadStudyRoomPage();
              }
            })
            .catch((err) => {
              if (!stale('rooms')) setListErrors((prev) => ({ ...prev, rooms: message(err, 'Không tải được danh sách phòng học.') }));
            })
            .finally(() => {
              if (!stale('rooms')) setIsRoomsLoading(false);
            })
        );
      }
      if (which.includes('members')) {
        if (!silent) setIsMembersLoading(true);
        jobs.push(
          listGroupMembers(groupId)
            .then((data) => {
              if (!stale('members')) setGroupMembers(data);
            })
            .catch(async (err) => {
              if (stale('members')) return;
              if (err instanceof ApiError && err.status === 403 && currentUserId) {
                // Private groups hide their roster from former members. Inspect the
                // caller's own historical membership to distinguish left/banned/kicked
                // from a transient error, without exposing the private member roster.
                try {
                  const mine = await getMyMemberships();
                  if (!stale('members')) setGroupMembers(mine.filter((m) => m.group_id === groupId));
                  return;
                } catch {
                  // Membership lookup also failed: show retry, never assume access.
                }
              }
              if (!stale('members')) setListErrors((prev) => ({ ...prev, members: message(err, 'Không tải được danh sách thành viên.') }));
            })
            .finally(() => {
              if (!stale('members')) setIsMembersLoading(false);
            })
        );
      }
      await Promise.all(jobs);
    },
    [groupId, currentUserId]
  );
  const loadListsRef = useRef(loadLists);
  loadListsRef.current = loadLists;
  useLiveCollectionRefresh({
    enabled: !!groupId,
    watchPaths: ['/groups/', '/channels/', '/study-rooms/'],
    onRefresh: () => loadLists(['channels', 'rooms', 'members'], true),
  });

  const failedLists = (Object.keys(listErrors) as Array<'channels' | 'rooms' | 'members'>).filter((k) => listErrors[k]);
  const retryFailedLists = () => void loadLists(failedLists);

  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;

    setIsGroupLoading(true);
    setIsChannelsLoading(true);
    setIsRoomsLoading(true);
    setIsMembersLoading(true);
    setLoadError(null);

    // 1. Fetch Group Details
    const version = ++groupReadVersion.current.issued;
    getGroup(groupId as string)
      .then((data) => {
        if (!cancelled) {
          if (version > groupReadVersion.current.applied) {
            groupReadVersion.current.applied = version;
            setGroup(data);
          }
          setIsGroupLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (version > groupReadVersion.current.applied) setLoadError({
            status: err instanceof ApiError ? err.status : null,
            message: err instanceof ApiError ? err.message : 'Không thể tải dữ liệu nhóm học.',
          });
          setIsGroupLoading(false);
        }
      });

    // 2-4. Channels, study rooms, members (see loadLists below).
    void loadListsRef.current(['channels', 'rooms', 'members']);

    return () => {
      cancelled = true;
    };
  }, [groupId]);

  useLiveCollectionRefresh({
    enabled: !!groupId,
    watchPaths: ['/groups/'],
    onRefresh: async () => {
      if (!groupId) return;
      const version = ++groupReadVersion.current.issued;
      try {
        const refreshed = await getGroup(groupId);
        if (isCurrentScope(groupId, currentUserId) && version > groupReadVersion.current.applied) {
          groupReadVersion.current.applied = version;
          setGroup(refreshed);
          setLoadError(null);
        }
      } catch { /* keep the last good group on background failures */ }
    },
  });

  // Live-syncs Channels/Study Rooms as other Group members create/rename/edit them, on top of
  // the REST load above (see useGroupTableRealtime.ts). Both hydrate every INSERT/UPDATE via
  // GET /channels/{id} / GET /study-rooms/{id}: `conversation_id` on both Channel and StudyRoom
  // is a backend-computed field (a Python @property joined from the row's related Conversation,
  // not a real `channels`/`study_rooms` column), so the raw Realtime row can never be cast
  // directly to these types -- same reason Group Notes (useGroupNotesRealtime.ts) and messages
  // (useChannelMessagesRealtime.ts) hydrate instead of using the raw row. INSERT/UPDATE only:
  // both tables are soft-deleted via UPDATE, and Realtime does not reliably deliver an UPDATE
  // that flips a row from visible to invisible under RLS -- see useGroupTableRealtime.ts's
  // header for why that gap is deliberately not worked around here. The `deleted_at` branches
  // below are defense in depth for the rare case such an event *does* arrive and *does*
  // hydrate, not the primary removal path.
  useGroupTableRealtime<Channel>('channels', group?.id ?? null, getChannel, {
    onInsert: (channel) => {
      if (channel.deleted_at) return;
      setChannels((prev) => (prev.some((c) => c.id === channel.id) ? prev : [...prev, channel]));
    },
    onUpdate: (channel) => {
      setChannels((prev) => {
        if (channel.deleted_at) return prev.filter((c) => c.id !== channel.id);
        const idx = prev.findIndex((c) => c.id === channel.id);
        if (idx === -1) return [...prev, channel]; // e.g. newly visible: is_private flipped to false
        const next = [...prev];
        next[idx] = channel;
        return next;
      });
      if (channel.deleted_at) {
        setActiveChannel((prev) => (prev === channel.id ? '' : prev));
      }
    },
  });

  useGroupTableRealtime<StudyRoom>('study_rooms', group?.id ?? null, getStudyRoom, {
    onInsert: (room) => {
      if (room.deleted_at) return;
      setStudyRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));
    },
    onUpdate: (room) => {
      setStudyRooms((prev) => {
        if (room.deleted_at) return prev.filter((r) => r.id !== room.id);
        const idx = prev.findIndex((r) => r.id === room.id);
        if (idx === -1) return [...prev, room];
        const next = [...prev];
        next[idx] = { ...room, active_member_count: room.active_member_count ?? prev[idx].active_member_count };
        return next;
      });
    },
  });

  const activeMembers = groupMembers.filter((m) => m.status === 'active');
  const isActiveMember = !!currentUserId && activeMembers.some((m) => m.user_id === currentUserId);
  const loadedGroupId = group?.id;
  useEffect(() => {
    if (loadedGroupId && loadedGroupId === groupId && isActiveMember && !isMembersLoading && !listErrors.members) {
      rememberWorkspace(currentUserId, loadedGroupId);
    }
  }, [currentUserId, loadedGroupId, groupId, isActiveMember, isMembersLoading, listErrors.members]);
  const ownMembership = groupMembers.find((m) => m.user_id === currentUserId);
  const isOwner = !!group && isActiveMember && group.owner_id === currentUserId;
  const isOwnerRef = useRef(false);
  isOwnerRef.current = isOwner;
  // Backend rule (POST /channels/ and POST /study-rooms/, both via is_group_manager): only
  // the group owner or an active moderator may create a channel or a study room -- a plain
  // member cannot (changed 2026-08-18: study room creation used to be open to any active
  // member, see STUDY_PLATFORM_DATABASE_SPEC.md §16).
  const isGroupManager =
    isOwner || (!!currentUserId && activeMembers.some((m) => m.user_id === currentUserId && m.role === 'moderator'));
  // Room authority (lib/roomPermissions.ts): settings / delete belong to the group owner and the
  // room's host; invitations to owner, host and group moderators. UX-only -- the backend
  // re-checks (study_room_router / invitation_router).
  const isRoomHost = (room: StudyRoom | null) => !!room && isActiveMember && room.host_id === currentUserId;
  const canManageRoom = (room: StudyRoom | null) => !!room && (isOwner || isRoomHost(room));
  const canInviteToRoom = (room: StudyRoom | null) => !!room && (isGroupManager || isRoomHost(room));

  const {
    resources,
    loading: resourcesLoading,
    listError: resourcesListError,
    uploadError: resourceUploadError,
    isUploading: isUploadingResource,
    pendingDeleteId: pendingDeleteResourceId,
    deleteError: resourceDeleteError,
    downloadError: resourceDownloadError,
    pendingDownloadId: pendingDownloadResourceId,
    upload: uploadResource,
    remove: removeResource,
    open: openResourceFile,
    download: downloadResourceFile,
    canDelete: canDeleteResource,
  } = useGroupResources(group?.id);
  const resourceFileInputRef = useRef<HTMLInputElement | null>(null);
  const [resourcePendingDelete, setResourcePendingDelete] = useState<{ id: string; name: string } | null>(null);

  function formatFileSize(bytes: number | null): string {
    if (bytes === null) return '';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function handleResourceFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadResource(file);
    } catch {
      // uploadError state already surfaces this in the UI
    }
  }

  async function handleConfirmDeleteResource() {
    if (!resourcePendingDelete) return;
    try {
      await removeResource(resourcePendingDelete.id);
      setResourcePendingDelete(null);
    } catch {
      // deleteError state already surfaces this in the UI; keep the dialog open
    }
  }

  async function handleLeaveGroup() {
    if (!group || !currentUserId || isLeaving) return;
    if (isOwner) {
      setLeaveError(null);
      setIsOwnerLeaveOpen(true);
      return;
    }
    if (!(await confirmAction(`Bạn có chắc muốn rời nhóm "${group.name}"?`))) return;

    setIsLeaving(true);
    setLeaveError(null);
    try {
      await leaveGroup(group.id, currentUserId);
      navigate('/groups');
    } catch (err) {
      setLeaveError(err instanceof ApiError ? err.message : 'Không thể rời nhóm học.');
      setIsLeaving(false);
    }
  }

  async function handleOwnerLeave(successorId: string) {
    if (!group || isLeaving) return;
    setIsLeaving(true);
    setLeaveError(null);
    try {
      await leaveGroupAsOwner(group.id, successorId);
      navigate('/groups');
    } catch (err) {
      setLeaveError(err instanceof ApiError ? err.message : 'Không thể rời nhóm học.');
      setIsLeaving(false);
    }
  }

  async function handleDeleteGroupAsLastMember() {
    if (!group || isLeaving) return;
    setIsLeaving(true);
    setLeaveError(null);
    try {
      await deleteGroup(group.id);
      navigate('/groups');
    } catch (err) {
      setLeaveError(err instanceof ApiError ? err.message : 'Không thể xóa nhóm học.');
      setIsLeaving(false);
    }
  }

  // Serialize role/remove actions across all entry points, including the confirmation.
  // The server independently checks that the actor is the active group owner.
  async function mutateGroupMember(member: GroupMember, action: 'moderator' | 'member' | 'remove') {
    const targetGroupId = group?.id;
    if (!targetGroupId || !isOwnerRef.current || memberMutation.current || member.status !== 'active' ||
        member.group_id !== targetGroupId || member.role === 'owner' || member.user_id === currentUserId) return;
    memberMutation.current = true;
    setMemberActionPendingId(member.id);
    setMemberActionError(null);
    try {
      if (action === 'remove') {
        const name = getDisplayName(member.user);
        if (!(await confirmAction('Bạn có chắc muốn xóa "' + name + '" khỏi nhóm học?'))) return;
      }
      if (!isCurrentScope(targetGroupId, currentUserId) || !isOwnerRef.current) return;
      const updated = action === 'remove'
        ? (await removeMember(targetGroupId, member.user_id), null)
        : await updateMemberRole(targetGroupId, member.user_id, action);
      if (!isCurrentScope(targetGroupId, currentUserId)) return;
      // A roster GET that started before the write must not resurrect the old state.
      ++listLoadSeqRef.current.members;
      if (updated) {
        setGroupMembers(prev => prev.map(m => m.id === member.id ? updated : m));
      } else {
        setGroupMembers(prev => prev.filter(m => m.id !== member.id));
        setChannelMembers(prev => prev.filter(m => m.user_id !== member.user_id));
      }
      void loadLists(['members'], true);
    } catch (err) {
      if (isCurrentScope(targetGroupId, currentUserId)) {
        const fallback = action === 'remove' ? 'Không thể xóa thành viên.' : 'Không thể thay đổi quyền thành viên.';
        setMemberActionError(err instanceof ApiError ? err.message : fallback);
      }
    } finally {
      memberMutation.current = false;
      if (isCurrentScope(targetGroupId, currentUserId)) setMemberActionPendingId(null);
    }
  }

  const handlePromoteMember = (member: GroupMember) => void mutateGroupMember(member, 'moderator');
  const handleDemoteMember = (member: GroupMember) => void mutateGroupMember(member, 'member');
  const handleRemoveMember = (member: GroupMember) => void mutateGroupMember(member, 'remove');

  // "Xóa khỏi kênh" -- removes a member's explicit channel_members row for the active
  // private Channel (DELETE /channels/{id}/members/{user_id}; backend requires the caller to
  // be the channel's group owner/moderator -- see channel_router.remove_member). Only ever
  // invoked for a member GroupMembersPanel has confirmed has such a row (see its
  // `explicitChannelMemberUserIds` prop), never for a Group manager present only via
  // fallback access. Updates `channelMembers` directly on success -- `displayedMembers`
  // (composeDisplayedMembers) recomputes from it, so the sidebar/count reflect the removal
  // immediately without a full refetch.
  async function handleKickFromChannel(member: GroupMember) {
    const targetChannelId = activeChannelObj?.id;
    if (!targetChannelId || !isPrivateChannelContext || !isGroupManager || channelMutation.current ||
        member.user_id === currentUserId || !explicitChannelMemberUserIds.has(member.user_id)) return;
    channelMutation.current = true;
    setChannelActionPendingUserId(member.user_id);
    setChannelActionError(null);
    const stillHere = () => isCurrentScope(groupId, currentUserId) && activeChannelRef.current === targetChannelId;
    try {
      if (!(await confirmAction('Bạn có chắc muốn xóa "' + getDisplayName(member.user) + '" khỏi kênh riêng tư này?')) || !stillHere()) return;
      await removeChannelMember(targetChannelId, member.user_id);
      if (stillHere()) setChannelMembers(prev => prev.filter(cm => cm.user_id !== member.user_id));
    } catch (err) {
      if (stillHere()) setChannelActionError(err instanceof ApiError ? err.message : 'Không thể xóa thành viên khỏi kênh.');
    } finally {
      channelMutation.current = false;
      if (isCurrentScope(groupId, currentUserId)) setChannelActionPendingUserId(null);
    }
  }

  async function handleCreateRoom() {
    if (!group || !currentUserId || !createRoomName.trim() || isCreatingRoom) return;
    setIsCreatingRoom(true);
    setCreateRoomError(null);
    try {
      const newRoom = await createStudyRoom({
        group_id: group.id,
        name: createRoomName.trim(),
        description: createRoomDescription.trim() || null,
        is_private: createRoomIsPrivate,
      });
      // Real, persisted room returned by the backend -- append to reflect it immediately;
      // a refresh re-fetches from the backend and will show the same room.
      setStudyRooms((prev) => [...prev, newRoom]);
      setIsCreateRoomModalOpen(false);
      setCreateRoomName('');
      setCreateRoomDescription('');
      setCreateRoomIsPrivate(false);
      setActiveRoomId(newRoom.id);
      // A hidden room is useless until someone has its code -- hand the creator one right away.
      if (newRoom.is_private) setRoomToInvite(newRoom);
    } catch (err) {
      setCreateRoomError(err instanceof ApiError ? err.message : 'Không thể tạo phòng học.');
    } finally {
      setIsCreatingRoom(false);
    }
  }

  async function handleCreateChannel() {
    if (!group || !createChannelName.trim() || isCreatingChannel) return;
    setIsCreatingChannel(true);
    setCreateChannelError(null);
    try {
      const newChannel = await createChannel({
        group_id: group.id,
        name: createChannelName.trim(),
        description: createChannelDescription.trim() || null,
        is_private: createChannelIsPrivate,
      });
      // Real, persisted channel returned by the backend -- append and switch to it; a
      // refresh re-fetches from the backend and will show the same channel.
      setChannels((prev) => [...prev, newChannel]);
      setActiveChannel(newChannel.id);
      setMainView('chat');
      setIsCreateChannelModalOpen(false);
      setCreateChannelName('');
      setCreateChannelDescription('');
      setCreateChannelIsPrivate(false);
    } catch (err) {
      setCreateChannelError(err instanceof ApiError ? err.message : 'Không thể tạo kênh chat.');
    } finally {
      setIsCreatingChannel(false);
    }
  }

  async function handleConfirmDeleteChannel() {
    if (!channelPendingDelete || isDeletingChannel) return;
    const deletedId = channelPendingDelete.id;
    setIsDeletingChannel(true);
    setDeleteChannelError(null);
    try {
      await deleteChannel(deletedId);
      // Only touch local state after the backend confirms the delete -- no optimistic/fake
      // success. Removing it from `channels` also makes `activeChannelObj` resolve to null
      // if this was the active channel, which in turn clears its conversation_id and lets
      // the shared chat thread unmounts and unsubscribes on its own -- no separate
      // cleanup call needed here.
      setChannels((prev) => prev.filter((c) => c.id !== deletedId));
      setActiveChannel((prev) => (prev === deletedId ? '' : prev));
      setChannelPendingDelete(null);
    } catch (err) {
      // Keep the channel in the list and the modal open so the user can see the error and retry.
      setDeleteChannelError(err instanceof ApiError ? err.message : 'Không thể xóa kênh chat.');
    } finally {
      setIsDeletingChannel(false);
    }
  }

  async function handleConfirmDeleteRoom() {
    if (!roomPendingDelete || isDeletingRoom) return;
    const deletedId = roomPendingDelete.id;
    setIsDeletingRoom(true);
    setDeleteRoomError(null);
    try {
      await deleteStudyRoom(deletedId);
      // Only touch local state after the backend confirms the delete -- no optimistic/fake
      // success (mirrors handleConfirmDeleteChannel).
      setStudyRooms((prev) => prev.filter((r) => r.id !== deletedId));
      setRoomPendingDelete(null);
    } catch (err) {
      // Keep the room in the list and the modal open so the user can see the error and retry.
      setDeleteRoomError(err instanceof ApiError ? err.message : 'Không thể xóa phòng học.');
    } finally {
      setIsDeletingRoom(false);
    }
  }

  const activeChannelRef = useRef(activeChannel);
  useEffect(() => {
    activeChannelRef.current = activeChannel;
  }, [activeChannel]);

  const activeChannelObj = channels.find((c) => c.id === activeChannel) ?? null;

  // Right-sidebar roster for a PRIVATE channel: GET /channels/{id}/members only returns
  // explicit channel_members rows (see channel.api.ts's listChannelMembers), not Group
  // owners/moderators who can access the channel purely via their manager authority --
  // re-fetched whenever the active channel changes. Guarded by activeChannelRef so a slow
  // response for a channel the
  // user has since navigated away from never overwrites the roster of the channel now on screen.
  useEffect(() => {
    if (!activeChannelObj?.is_private) {
      setChannelMembers([]);
      setLoadedChannelMembersId(null);
      setIsChannelMembersLoading(false);
      setChannelMembersError(null);
      return;
    }
    const channelId = activeChannelObj.id;
    let cancelled = false;
    setIsChannelMembersLoading(true);
    setChannelMembersError(null);
    listChannelMembers(channelId)
      .then((data) => {
        if (cancelled || activeChannelRef.current !== channelId) return;
        setChannelMembers(data);
        setLoadedChannelMembersId(channelId);
      })
      .catch((err) => {
        if (cancelled || activeChannelRef.current !== channelId) return;
        setChannelMembers([]);
        setChannelMembersError(err instanceof ApiError ? err.message : 'Không thể tải danh sách thành viên kênh riêng tư.');
      })
      .finally(() => {
        if (cancelled || activeChannelRef.current !== channelId) return;
        setIsChannelMembersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeChannelObj?.id, activeChannelObj?.is_private]);

  // Private rosters are scoped to the selected channel and reconciled with current group membership.
  const isPrivateChannelContext = mainView === 'chat' && !!activeChannelObj?.is_private;
  const [chatMembersVisible, setChatMembersVisible] = useState(false);
  const isMemberPanelVisible = mainView !== 'tasks' && (mainView !== 'chat' || chatMembersVisible);
  const displayedMembers = useMemo(
    () => composeDisplayedMembers(mainView, !!activeChannelObj?.is_private, activeMembers,
      loadedChannelMembersId === activeChannelObj?.id ? channelMembers : []),
    [mainView, activeChannelObj?.id, activeChannelObj?.is_private, activeMembers, channelMembers, loadedChannelMembersId]
  );

  // Which `displayedMembers` rows have an explicit channel_members row for the active
  // Channel -- i.e. which of them "Xóa khỏi kênh" (DELETE /channels/{id}/members/{user_id})
  // can actually act on. A Group owner/moderator shown only via the manager-access fallback
  // in composeDisplayedMembers is deliberately NOT in this set (see GroupMembersPanel's prop
  // doc) -- there is no channel_members row to delete for them.
  const explicitChannelMemberUserIds = useMemo(
    () => new Set(loadedChannelMembersId === activeChannelObj?.id ? channelMembers.map(cm => cm.user_id) : []),
    [channelMembers, loadedChannelMembersId, activeChannelObj?.id]
  );

  // Rooms have no start/end any more: every listed room is open, and a room is "live" while
  // somebody is inside it.
  const openRooms = studyRooms;
  const activeRoom = openRooms.find((r) => r.id === activeRoomId) ?? openRooms[0] ?? null;
  const activeRoomHost = activeRoom ? groupMembers.find((m) => m.user_id === activeRoom.host_id)?.user : undefined;
  const activeRoomIdForMembers = mainView === 'rooms' ? activeRoom?.id ?? null : null;

  // Connected presence is queried from LiveKit, never inferred from durable
  // study_room_members rows. Membership Realtime provides a refresh hint only.
  const [roomPresenceReload, setRoomPresenceReload] = useState(0);
  useStudyRoomMembersRealtime(activeRoomIdForMembers, () => setRoomPresenceReload((n) => n + 1));
  const { members: activeRoomPresence, status: roomPresenceStatus } =
    useRoomPresence(activeRoomIdForMembers, roomPresenceReload);

  // A single LiveKit-backed rooms-list request refreshes every sidebar badge.
  // Presence changes have no DB INSERT/UPDATE event when a browser crashes,
  // and the room table's Realtime events are not a reliable media event stream.
  useEffect(() => {
    if (!groupId) return;
    let disposed = false;
    let revision = 0;
    let inFlight = false;
    const refreshCounts = async () => {
      if (inFlight) return;
      inFlight = true;
      const request = ++revision;
      try {
        const next = await listStudyRoomsByGroup(groupId);
        if (disposed || request !== revision) return;
        const counts = new Map(next.map((room) => [room.id, room.active_member_count ?? null]));
        setStudyRooms((current) => current.map((room) => counts.has(room.id)
          ? { ...room, active_member_count: counts.get(room.id) }
          : room));
      } catch {
        // Unknown ≠ zero. A failed presence refresh must never keep showing
        // an indefinitely stale 'LIVE' badge as if it were verified.
        if (!disposed && request === revision) {
          setStudyRooms((current) => current.map((room) =>
            ({ ...room, active_member_count: null })));
        }
      } finally {
        inFlight = false;
      }
    };
    const onFocus = () => { void refreshCounts(); };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshCounts();
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') void refreshCounts();
    }, 8000);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [groupId]);

  const peopleInRoom = (room: StudyRoom): number | null =>
    room.id === activeRoom?.id && activeRoomIdForMembers
      ? activeRoomPresence?.length ?? null
      : room.active_member_count ?? null;
  const liveRoomCount = openRooms.filter((r) => (peopleInRoom(r) ?? 0) > 0).length;
  const isActiveRoomLive = !!activeRoom && (peopleInRoom(activeRoom) ?? 0) > 0;

  const countBadge = (count: number) => (
    <span style={{minWidth: 22, padding: '1px 7px', borderRadius: 10, background: 'light-dark(#E2E8F0, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', fontSize: 12, fontWeight: 600, textAlign: 'center', boxSizing: 'border-box'}}>{count}</span>
  );
  const notesHeader = <NotesStackPanel {...groupNotesController} isGroupManager={isGroupManager} />;
  // Group channels and rooms are nested in the sidebar, like Discord.
  const workspaceNav = [
    { key: 'tasks' as const, label: 'Bảng nhiệm vụ', icon: ListChecks, meta: null },
    { key: 'chat' as const, label: 'Kênh chat', icon: MessagesSquare, meta: isChannelsLoading ? null : countBadge(channels.length) },
    {
      key: 'rooms' as const, label: 'Phòng học', icon: Video,
      meta: liveRoomCount > 0
        ? <span style={{display: 'flex', alignItems: 'center', gap: 5, padding: '1px 8px', borderRadius: 10, background: 'light-dark(#D1FAE5, var(--ui-success-soft))', color: 'light-dark(#047857, var(--ui-success))', fontSize: 11, fontWeight: 700}}><span className="workspace-live-dot" style={{width: 6, height: 6, borderRadius: '50%', background: '#10B981'}} />{liveRoomCount} LIVE</span>
        : isRoomsLoading ? null : countBadge(openRooms.length),
    },
    { key: 'documents' as const, label: 'Tài liệu', icon: FileText, meta: resourcesLoading ? null : countBadge(resources.length) },
  ];

  const headerMenuStyle: React.CSSProperties = {position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 60, inlineSize: 'min(14rem, calc(100vw - 2rem))', maxHeight: 'min(55dvh, 18rem)', overflowY: 'auto', padding: 6};
  const headerMenuItemStyle = (danger = false): React.CSSProperties => ({width: '100%', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 10, border: 'none', borderRadius: 6, background: 'transparent', color: danger ? 'var(--ui-danger, #b91c1c)' : 'var(--ui-text)', minHeight: '2.5rem', fontSize: 13, fontWeight: 500, cursor: 'pointer', textAlign: 'left'});

  const handleJoinRoom = (roomId: string) => {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    navigate(`/room/${roomId}`);
  };

  // Preserve the immediate streak update on a confirmed send, while ignoring a late
  // response from a previous group or signed-in account.
  const channelSendScope = useRef({ groupId, currentUserId });
  channelSendScope.current = { groupId, currentUserId };
  const handleChannelMessageSent = (message: Message) => {
    const scope = channelSendScope.current;
    if (scope.groupId !== groupId || scope.currentUserId !== currentUserId || message.sender_id !== currentUserId) return;
    setGroup((previous) => {
      if (!previous || previous.id !== groupId) return previous;
      const streak = previous.streak ?? { current_streak: 0, highest_streak: 0, today_messages_count: 0, today_study_minutes: 0 };
      const count = streak.today_messages_count + 1;
      const current = streak.current_streak + (count === 5 && streak.today_study_minutes < 10 ? 1 : 0);
      return { ...previous, streak: { ...streak, today_messages_count: count, current_streak: current, highest_streak: Math.max(current, streak.highest_streak) } };
    });
  };

  // --- Loading / error states (real backend data drives all of these) ---

  if (!groupId) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 'calc(100vh - 64px)', gap: 12, color: 'light-dark(#64748B, var(--ui-subtle))' }}>
        <div style={{ fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))' }}>Thiếu mã nhóm học</div>
      </div>
    );
  }

  if (isGroupLoading) {
    return (
      <div style={{ display: 'flex', height: 'calc(100vh - 64px)', width: '100%', overflow: 'hidden' }}>
        {/* Left sidebar skeleton */}
        <div style={{ width: 280, flexShrink: 0, background: 'light-dark(#F8FAFC, var(--ui-canvas))', borderRight: '1px solid light-dark(#E2E8F0, var(--ui-border))', display: 'flex', flexDirection: 'column', gap: 0 }}>
          {/* Group header */}
          <div style={{ padding: 16, borderBottom: '1px solid light-dark(#E2E8F0, var(--ui-border))' }}>
            <div className="skeleton-pulse" style={{ height: 18, borderRadius: 6, marginBottom: 8 }} />
            <div className="skeleton-pulse" style={{ width: '60%', height: 12, borderRadius: 4 }} />
          </div>
          {/* Channels */}
          <div style={{ padding: '16px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="skeleton-pulse" style={{ width: '50%', height: 11, borderRadius: 4, marginBottom: 4 }} />
            {[...Array(3)].map((_, i) => (
              <div key={i} className="skeleton-pulse" style={{ height: 32, borderRadius: 6 }} />
            ))}
            <div className="skeleton-pulse" style={{ width: '50%', height: 11, borderRadius: 4, marginTop: 12, marginBottom: 4 }} />
            {[...Array(2)].map((_, i) => (
              <div key={i} className="skeleton-pulse" style={{ height: 80, borderRadius: 8 }} />
            ))}
          </div>
        </div>
        {/* Center chat area skeleton */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'light-dark(white, var(--ui-surface))' }}>
          <div style={{ height: 60, borderBottom: '1px solid light-dark(#E2E8F0, var(--ui-border))', padding: '0 24px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="skeleton-pulse" style={{ width: 24, height: 24, borderRadius: 4 }} />
            <div className="skeleton-pulse" style={{ width: 120, height: 18, borderRadius: 6 }} />
          </div>
          <div style={{ flex: 1, padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {[false, true, false, true, false].map((isSelf, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, flexDirection: isSelf ? 'row-reverse' : 'row', alignItems: 'flex-end' }}>
                <div className="skeleton-pulse" style={{ width: 32, height: 32, borderRadius: '50%', flexShrink: 0 }} />
                <div className="skeleton-pulse" style={{ width: 140 + i * 20, height: 40, borderRadius: 12 }} />
              </div>
            ))}
          </div>
        </div>
        {isMemberPanelVisible && (
          <div style={{ width: 280, flexShrink: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, background: 'light-dark(#F8FAFC, var(--ui-canvas))', borderLeft: '1px solid light-dark(#E2E8F0, var(--ui-border))' }}>
            <div className="skeleton-pulse" style={{ width: '60%', height: 12, borderRadius: 4 }} />
            {[...Array(4)].map((_, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div className="skeleton-pulse" style={{ width: 32, height: 32, borderRadius: '50%', flexShrink: 0 }} />
                <div className="skeleton-pulse" style={{ flex: 1, height: 14, borderRadius: 4 }} />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (loadError || !group) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 'calc(100vh - 64px)', gap: 12, textAlign: 'center', padding: 24 }}>
        <div style={{ fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))' }}>
          {loadError?.status === 404 ? 'Không tìm thấy nhóm học' : 'Không thể tải nhóm học'}
        </div>
        {loadError?.message && <div style={{ color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 14, maxWidth: 420 }}>{loadError.message}</div>}
        <button
          onClick={() => navigate('/groups')}
          style={{ marginTop: 8, padding: '10px 18px', background: '#00236F', color: 'white', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
        >
          Quay lại danh sách nhóm
        </button>
      </div>
    );
  }

  // A bookmarked group URL may remain open after leave, kick, or ban in another tab.
  // Never render the full workspace as though a historical row still grants access.
  // A member-list request error must not be mistaken for a revoked membership.
  if (!isMembersLoading && (!currentUserId || listErrors.members || !isActiveMember)) {
    const reason = !currentUserId ? 'visitor'
      : listErrors.members ? 'error'
      : ownMembership?.status === 'banned' ? 'banned'
      : ownMembership?.status === 'left' ? 'left'
      : 'visitor';
    return (
      <GroupAccessNotice
        reason={reason}
        onBack={() => navigate('/groups')}
        onRetry={() => void loadLists(['members'])}
      />
    );
  }

  return (
    <div className="group-workspace">
        {/* Main Content - Discord-like 3-pane layout */}
        <div className="group-workspace-grid" data-member-panel={isMemberPanelVisible} data-workspace-view={mainView}>

            {/* Left Sidebar - Channels & Rooms */}
            <div className="group-workspace__sidebar">
                {/* Group Info Header with Discord-style Menu */}
                <div style={{position: 'relative', borderBottom: '1px solid light-dark(#E2E8F0, var(--ui-border))'}}>
                    <button type="button" className="group-workspace__group-toggle"
                        data-cover={Boolean(group.background_url)}
                        aria-expanded={showGroupMenu}
                        aria-controls={showGroupMenu ? 'group-workspace-actions' : undefined}
                        onClick={() => setShowGroupMenu(!showGroupMenu)}
                        style={group.background_url ? {
                            backgroundImage: `linear-gradient(rgba(10, 19, 34, .82), rgba(10, 19, 34, .82)), url(${JSON.stringify(group.background_url)})`,
                        } : undefined}
                    >
                        <span className="group-workspace__group-copy">
                            <span className="group-workspace__group-title-row">
                                <span className="group-workspace__group-name">{group.name}</span>
                                {(() => {
                                    const weeks = group.streak?.current_streak ?? 0;
                                    return (
                                        <span className="group-workspace__streak-count"
                                            data-level={weeks === 0 ? 'empty' : weeks < 10 ? 'warm' : weeks < 30 ? 'hot' : 'long'}
                                            aria-label={`Chuỗi ${weeks} tuần`}>
                                            <Flame size={14} aria-hidden="true" fill={weeks > 0 ? 'currentColor' : 'none'} />
                                            {weeks}
                                        </span>
                                    );
                                })()}
                            </span>
                            <span className="group-workspace__group-meta">
                                <span className="group-workspace__visibility" data-public={group.is_public}>
                                    {group.is_public ? 'Công khai' : 'Riêng tư'}
                                </span>
                                <span>{activeMembers.length} thành viên</span>
                            </span>
                        </span>
                        <ChevronDown size={18} aria-hidden="true" className="group-workspace__group-chevron" />
                    </button>

                    {/* Discord-style Dropdown Menu */}
                    {showGroupMenu && (
                        <div id="group-workspace-actions" className="ui-popover" role="group" aria-label="Tùy chọn nhóm" style={{position: 'absolute',
                                top: '100%',
                                left: 8,
                                right: 8,
                                zIndex: 50,
                                padding: '6px',
                                marginTop: 4,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 2
                            }}
                        >
                            {/* Group settings modal is reachable by owner OR active moderator -- the
                                background-image section inside it is owner-or-moderator (POST/DELETE
                                /groups/{id}/background), while name/description/visibility stay
                                owner-only (backend rejects PUT /groups/{id} for anyone else,
                                is_group_owner) and are disabled inside the modal for a non-owner. */}
                            {isGroupManager && (
                                <button type="button"
                                    onClick={() => { setIsSettingsModalOpen(true); setShowGroupMenu(false); }}
                                    style={{padding: '8px 12px', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: '500', color: 'var(--ui-text)', textAlign: 'left', minHeight: '2.5rem', cursor: 'pointer'}}
                                    onMouseOver={e => e.currentTarget.style.background = 'var(--ui-raised)'}
                                    onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                >
                                    <Settings size={16} color="var(--ui-muted)" /> Cài đặt nhóm
                                </button>
                            )}

                            {/* Opens the real invite flow (group code + email). Owner/moderator only --
                                the backend refuses everyone else (is_group_manager). */}
                            {isGroupManager && (
                                <button type="button"
                                    onClick={() => { setIsInviteModalOpen(true); setShowGroupMenu(false); }}
                                    style={{padding: '8px 12px', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: '500', color: 'var(--ui-text)', textAlign: 'left', minHeight: '2.5rem', cursor: 'pointer'}}
                                    onMouseOver={e => e.currentTarget.style.background = 'var(--ui-raised)'}
                                    onMouseOut={e => e.currentTarget.style.background = 'transparent'}
                                >
                                    <UserPlus size={16} color="var(--ui-muted)" /> Mời thêm người
                                </button>
                            )}

                            <div style={{height: 1, background: 'light-dark(#E2E8F0, var(--ui-raised))', margin: '4px 0'}} />

                            <button type="button"
                                onClick={() => {
                                    if (isLeaving) return;
                                    setShowGroupMenu(false);
                                    handleLeaveGroup();
                                }}
                                style={{padding: '8px 12px', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: '500', color: 'var(--ui-danger)', cursor: isLeaving ? 'not-allowed' : 'pointer'}}
                                onMouseOver={e => !isLeaving && (e.currentTarget.style.background = 'var(--ui-danger-soft)')}
                                onMouseOut={e => !isLeaving && (e.currentTarget.style.background = 'transparent')}
                            >
                                <LogOut size={16} color="currentColor"  /> {isLeaving ? 'Đang rời nhóm...' : 'Rời nhóm học'}
                            </button>
                        </div>
                    )}
                </div>

                {leaveError && !isOwnerLeaveOpen && (
                    <div style={{ margin: '12px 12px 0 12px', padding: '10px 12px', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 12.5 }}>
                        {leaveError}
                    </div>
                )}

                {/* Workspace navigation with channels and rooms nested underneath. */}
                <button type="button" className="group-workspace__nav-toggle" aria-expanded={groupNavExpanded} aria-controls="group-workspace-navigation"
                    onClick={() => setGroupNavExpanded(value => !value)}>
                    <span>Không gian nhóm · {workspaceNav.find(item => item.key === mainView)?.label}</span>
                    <ChevronDown size={18} aria-hidden="true" />
                </button>
                <nav id="group-workspace-navigation" className="group-workspace__nav" data-expanded={groupNavExpanded} onClick={event => {
                    if (event.target instanceof Element && event.target.closest('button')) setGroupNavExpanded(false);
                }} aria-label="Không gian nhóm" style={{flex: 1, overflowY: 'auto', padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 2}}>
                    <div style={{padding: '4px 12px 8px', color: 'var(--ui-muted)', fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase'}}>Không gian nhóm</div>
                    {workspaceNav.map(item => {
                        const isActive = mainView === item.key;
                        const Icon = item.icon;
                        return (
                          <div key={item.key}>
                            <button
                                type="button"
                                className="workspace-nav-item"
                                aria-current={isActive ? 'page' : undefined}
                                onClick={() => { setMainView(item.key); setOpenHeaderMenu(null); }}
                                style={{position: 'relative', width: '100%', minHeight: 40, padding: '0 10px 0 14px', display: 'flex', alignItems: 'center', gap: 10, border: 'none', borderRadius: 8, fontSize: 14, fontWeight: isActive ? 600 : 500, cursor: 'pointer', textAlign: 'left'}}
                            >
                                {isActive && <span aria-hidden="true" style={{position: 'absolute', left: 0, top: 10, bottom: 10, width: 3, borderRadius: 3, background: 'var(--ui-accent-ink)'}} />}
                                <Icon size={18} />
                                <span style={{flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{item.label}</span>
                                {item.meta}
                            </button>
                            {item.key === 'chat' && channels.map(channel => <button key={channel.id} type="button" title={channel.description || channel.name} className="group-workspace__subnav-item" aria-current={mainView==='chat'&&activeChannel===channel.id ? 'location' : undefined} onClick={() => { setMainView('chat'); setActiveChannel(channel.id); setOpenHeaderMenu(null); setGroupNavExpanded(false); }} style={{width:'100%',minHeight:34,padding:'0 10px 0 38px',display:'flex',alignItems:'center',gap:8,border:0,borderRadius:7,fontSize:13,cursor:'pointer',textAlign:'left'}}>{channel.is_private ? <Lock size={14}/> : <Hash size={14}/>}<span style={{overflowWrap:'anywhere',minWidth:0}}>{channel.name}</span></button>)}
                            {item.key === 'rooms' && openRooms.map(room => <button key={room.id} type="button" title={room.name} className="group-workspace__subnav-item" aria-current={mainView==='rooms'&&activeRoom?.id===room.id ? 'location' : undefined} onClick={() => { setMainView('rooms'); setActiveRoomId(room.id); setOpenHeaderMenu(null); }} style={{width:'100%',minHeight:34,padding:'0 10px 0 38px',display:'flex',alignItems:'center',gap:8,border:0,borderRadius:7,fontSize:13,cursor:'pointer',textAlign:'left'}}><Video size={14}/><span style={{overflowWrap:'anywhere',minWidth:0,flex:1}}>{room.name}</span>{(peopleInRoom(room) ?? 0)>0&&<span title={`${peopleInRoom(room)} người đang học`} style={{width:7,height:7,borderRadius:'50%',background:'#10B981'}}/>}</button>)}
                          </div>
                        );
                    })}
                </nav>
                <input
                    ref={resourceFileInputRef}
                    type="file"
                    style={{display: 'none'}}
                    onChange={handleResourceFileSelected}
                    disabled={isUploadingResource}
                />
            </div>

            {/* Center - Main Area */}
            <div className="group-workspace__body">
            {failedLists.length > 0 && (
                <div role="alert" className="group-workspace__alert">
                    <span>
                        Không tải được {failedLists.map((k) => ({ channels: 'danh sách kênh', rooms: 'danh sách phòng học', members: 'danh sách thành viên' })[k]).join(', ')}.
                    </span>
                    <button type="button" onClick={retryFailedLists} style={{padding: '5px 12px', borderRadius: 6, border: '1px solid light-dark(#FCA5A5, var(--ui-danger))', background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 12, fontWeight: 600, cursor: 'pointer'}}>
                        Thử lại
                    </button>
                </div>
            )}
            {mainView === 'chat' ? (
                    <GroupChannelPane key={groupId} channel={activeChannelObj?.group_id === groupId ? activeChannelObj : null}
                        loading={isChannelsLoading} currentUserId={currentUserId} restriction={messageBan}
                        onMessageSent={handleChannelMessageSent} notes={notesHeader}
                        memberActionError={chatMembersVisible ? null : memberActionError ?? (isPrivateChannelContext ? channelActionError : null)}
                        memberRemovalActions={(userId) => {
                          if (userId === currentUserId) return {};
                          const groupMember = activeMembers.find(member => member.user_id === userId);
                          const channelMember = displayedMembers.find(member => member.user_id === userId);
                          return {
                            removeGroup: isOwner && groupMember && groupMember.role !== 'owner' ? {
                              run: () => handleRemoveMember(groupMember), disabled: memberActionPendingId !== null,
                              pending: memberActionPendingId === groupMember.id,
                            } : undefined,
                            removeChannel: isGroupManager && isPrivateChannelContext && channelMember && explicitChannelMemberUserIds.has(userId) ? {
                              run: () => void handleKickFromChannel(channelMember), disabled: channelActionPendingUserId !== null,
                              pending: channelActionPendingUserId === userId,
                            } : undefined,
                          };
                        }}
                        membersVisible={chatMembersVisible} onToggleMembers={() => setChatMembersVisible(visible => !visible)}
                        actions={<div data-header-menu style={{position: 'relative'}}>
                            <HeaderIconButton label="Tùy chọn kênh" active={openHeaderMenu === 'channel'}
                                onClick={() => setOpenHeaderMenu(openHeaderMenu === 'channel' ? null : 'channel')}>
                                <MoreVertical size={18} aria-hidden="true" />
                            </HeaderIconButton>
                            {openHeaderMenu === 'channel' && <div role="group" aria-label="Tùy chọn kênh" className="ui-popover" style={headerMenuStyle}>
                                <button type="button" className="workspace-icon-button" style={headerMenuItemStyle()}
                                    onClick={() => { setOpenHeaderMenu(null); setIsJoinChannelModalOpen(true); }}>
                                    <Ticket size={16} aria-hidden="true" /> Tham gia kênh bằng mã
                                </button>
                                {isGroupManager && <>
                                    <button type="button" className="workspace-icon-button" style={headerMenuItemStyle()}
                                        onClick={() => { setOpenHeaderMenu(null); setCreateChannelError(null); setIsCreateChannelModalOpen(true); }}>
                                        <Plus size={16} aria-hidden="true" /> Tạo kênh chat
                                    </button>
                                    {activeChannelObj?.is_private && <button type="button" className="workspace-icon-button" style={headerMenuItemStyle()}
                                        onClick={() => { setOpenHeaderMenu(null); setChannelToInvite(activeChannelObj); }}>
                                        <UserPlus size={16} aria-hidden="true" /> Mời vào kênh
                                    </button>}
                                    {activeChannelObj && <button type="button" className="workspace-icon-button" style={headerMenuItemStyle(true)}
                                        onClick={() => { setOpenHeaderMenu(null); setDeleteChannelError(null); setChannelPendingDelete(activeChannelObj); }}>
                                        <Trash2 size={16} aria-hidden="true" /> Xóa kênh
                                    </button>}
                                </>}
                            </div>}
                        </div>}
                    />
            ) : mainView === 'rooms' ? (
                <div style={{flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: 'light-dark(#F8FAFC, var(--ui-canvas))'}}>
                    {activeRoom && !isRoomsLoading && (
                        <header className="group-workspace__room-bar" aria-label="Phòng học đang chọn">
                            <div className="group-workspace__room-heading">
                                <span><Video size={16} aria-hidden="true" /> {isActiveRoomLive ? 'Đang có người học' : 'Phòng học'}{activeRoom.is_private ? ' · Phòng ẩn' : ''}</span>
                                <h2>{activeRoom.name}</h2>
                            </div>
                            <button type="button" className="group-workspace__join-room"
                                onPointerEnter={preloadStudyRoomPage} onFocus={preloadStudyRoomPage}
                                onClick={() => handleJoinRoom(activeRoom.id)}>
                                <Video size={18} aria-hidden="true" /> {isActiveRoomLive ? 'Vào học cùng mọi người' : 'Vào phòng'}
                            </button>
                        </header>
                    )}
                    <div className="group-workspace__room-scroll">
                    <WorkspaceTabs
                        title={notesHeader}
                        ariaLabel="Phòng học của nhóm"
                        tabs={[]}
                        activeId={null}
                        onSelect={id => { setActiveRoomId(id); setOpenHeaderMenu(null); }}
                        loading={false}
                        emptyLabel=""
                        actions={<>
                            <HeaderIconButton label="Tham gia phòng học bằng mã" onClick={() => setIsJoinRoomModalOpen(true)}><Ticket size={17} /></HeaderIconButton>
                            {isGroupManager && (
                                <HeaderIconButton label="Tạo phòng học mới" onClick={() => { setCreateRoomError(null); setIsCreateRoomModalOpen(true); }}><Plus size={18} /></HeaderIconButton>
                            )}
                            {activeRoom && (canInviteToRoom(activeRoom) || canManageRoom(activeRoom)) && (
                                <div data-header-menu style={{position: 'relative'}}>
                                    <HeaderIconButton label={`Tùy chọn phòng ${activeRoom.name}`} active={openHeaderMenu === 'room'} onClick={() => setOpenHeaderMenu(openHeaderMenu === 'room' ? null : 'room')}><MoreVertical size={17} /></HeaderIconButton>
                                    {openHeaderMenu === 'room' && (
                                        <div role="group" className="ui-popover" style={headerMenuStyle}>
                                            {canInviteToRoom(activeRoom) && (
                                                <button type="button" className="workspace-icon-button" style={headerMenuItemStyle(false)} onClick={() => { setOpenHeaderMenu(null); setRoomToInvite(activeRoom); }}>
                                                    <Ticket size={16} color="var(--ui-muted)" /> Mời bằng mã
                                                </button>
                                            )}
                                            {canManageRoom(activeRoom) && (
                                                <button type="button" className="workspace-icon-button" style={headerMenuItemStyle(true)} onClick={() => { setOpenHeaderMenu(null); setDeleteRoomError(null); setRoomPendingDelete(activeRoom); }}>
                                                    <Trash2 size={16} color="var(--ui-danger)" /> Xóa phòng học
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </>}
                    />

                    <div className="group-workspace__room-content">

                        {isRoomsLoading ? (
                            <div className="skeleton-pulse" style={{width: '100%', maxWidth: 680, height: 360, borderRadius: 16}} />
                        ) : listErrors.rooms && !activeRoom ? (
                            <div role="alert" style={{marginTop: 48, maxWidth: 380, textAlign: 'center'}}>
                                <div style={{fontSize: 18, fontWeight: 700, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 6}}>Không tải được danh sách phòng học</div>
                                <div style={{fontSize: 14, color: 'light-dark(#64748B, var(--ui-subtle))', lineHeight: 1.5, marginBottom: 20}}>{listErrors.rooms}</div>
                                <button type="button" onClick={() => void loadLists(['rooms'])} style={{padding: '10px 16px', border: 'none', borderRadius: 8, background: '#00236F', color: 'white', fontSize: 14, fontWeight: 600, cursor: 'pointer'}}>
                                    Thử lại
                                </button>
                            </div>
                        ) : !activeRoom ? (
                            <div style={{marginTop: 48, maxWidth: 380, textAlign: 'center'}}>
                                <div style={{width: 64, height: 64, margin: '0 auto 16px', borderRadius: 16, background: 'light-dark(#EEF2FF, var(--ui-accent-soft))', display: 'grid', placeItems: 'center'}}>
                                    <Video size={28} color="var(--ui-violet)" />
                                </div>
                                <div style={{fontSize: 18, fontWeight: 700, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 6}}>Chưa có phòng học nào</div>
                                <div style={{fontSize: 14, color: 'light-dark(#64748B, var(--ui-subtle))', lineHeight: 1.5, marginBottom: 20}}>
                                    {isGroupManager ? 'Tạo phòng để cả nhóm học cùng qua video và bảng trắng.' : 'Khi trưởng nhóm hoặc điều hành viên tạo phòng, phòng sẽ xuất hiện ở đây.'}
                                </div>
                                <div style={{display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap'}}>
                                    {isGroupManager && (
                                        <button type="button" onClick={() => { setCreateRoomError(null); setIsCreateRoomModalOpen(true); }} style={{display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px', border: 'none', borderRadius: 8, background: '#00236F', color: 'white', fontSize: 14, fontWeight: 600, cursor: 'pointer'}}>
                                            <Plus size={16} /> Tạo phòng học
                                        </button>
                                    )}
                                    <button type="button" onClick={() => setIsJoinRoomModalOpen(true)} style={{display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px', border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 8, background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#334155, var(--ui-muted))', fontSize: 14, fontWeight: 600, cursor: 'pointer'}}>
                                        <Ticket size={16} /> Tham gia bằng mã
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <article key={activeRoom.id} className="group-workspace__room-card" style={{ background: 'light-dark(white, var(--ui-surface))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 16, overflow: 'hidden', boxShadow: '0 1px 3px rgba(15,23,42,0.06)'}}>
                                <div className="group-workspace__room-section" style={{display: 'grid', gap: 'clamp(.8rem, 2.5vw, 1.5rem)'}}>
                                    <p style={{margin: 0, fontSize: 15, lineHeight: 1.6, color: activeRoom.description ? 'var(--ui-text)' : 'var(--ui-muted)'}}>
                                        {activeRoom.description || 'Chưa có mô tả cho phòng học này.'}
                                    </p>

                                    <dl style={{margin: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 10rem), 1fr))', gap: 12}}>
                                        {[
                                            { icon: <UserPlus size={16} color="var(--ui-muted)" />, label: 'Chủ phòng', value: getDisplayName(activeRoomHost) },
                                            activeRoom.is_private
                                                ? { icon: <Lock size={16} color="var(--ui-muted)" />, label: 'Quyền vào', value: 'Chỉ người có mã mời' }
                                                : { icon: <Globe size={16} color="var(--ui-muted)" />, label: 'Quyền vào', value: 'Cả nhóm' },
                                            {
                                                icon: <Clock size={16} color="var(--ui-muted)" />,
                                                label: 'Tạo ngày',
                                                value: new Date(activeRoom.created_at).toLocaleDateString('vi-VN'),
                                            },
                                        ].map(item => (
                                            <div key={item.label} style={{padding: '12px 14px', borderRadius: 10, background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#F1F5F9, var(--ui-border))', minWidth: 0}}>
                                                <dt style={{display: 'flex', alignItems: 'center', gap: 6, color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12, fontWeight: 500}}>{item.icon}{item.label}</dt>
                                                <dd style={{margin: '4px 0 0', color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{item.value}</dd>
                                            </div>
                                        ))}
                                    </dl>

                                    <section aria-label="Thành viên đang trong phòng" style={{display: 'grid', gap: 12}}>
                                        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
                                            <h3 style={{margin: 0, display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))'}}>
                                                <Users size={16} color="var(--ui-muted)" /> Đang trong phòng
                                            </h3>
                                            {activeRoomPresence && activeRoomPresence.length > 0 && countBadge(activeRoomPresence.length)}
                                        </div>
                                        {roomPresenceStatus === 'unavailable' ? (
                                            <div role="status" style={{padding: '14px 16px', borderRadius: 10, border: '1px dashed light-dark(#CBD5E1, var(--ui-border-strong))', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 13, textAlign: 'center'}}>
                                                Không thể xác minh ai đang kết nối. Danh sách sẽ tự cập nhật lại.
                                            </div>
                                        ) : activeRoomPresence === null ? (
                                            <div className="skeleton-pulse" style={{height: 52, borderRadius: 10}} />
                                        ) : activeRoomPresence.length === 0 ? (
                                            <div style={{padding: '14px 16px', borderRadius: 10, border: '1px dashed light-dark(#CBD5E1, var(--ui-border-strong))', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 13, textAlign: 'center'}}>
                                                Chưa có ai trong phòng. Hãy là người đầu tiên vào học!
                                            </div>
                                        ) : (
                                            <ul style={{margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 11.25rem), 1fr))', gap: 8}}>
                                                {activeRoomPresence.map((member) => {
                                                    const isSelf = member.user_id === currentUserId;
                                                    const name = getDisplayName(member.user);
                                                    return (
                                                        <li key={member.id} style={{display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#F1F5F9, var(--ui-border))', minWidth: 0}}>
                                                            <FramedAvatar userId={member.user_id} size={32} initials={getAvatarInitials(name)} color={getAvatarColor(name)} avatarUrl={member.user.avatar_url} frame={member.user.avatar_frame ?? null} />
                                                            <span style={{minWidth: 0, display: 'grid'}}>
                                                                <span style={{fontSize: 13, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{name}{isSelf ? ' (Bạn)' : ''}</span>
                                                                <span style={{fontSize: 11, color: 'light-dark(#64748B, var(--ui-subtle))'}}>{member.role === 'host' ? 'Chủ phòng' : member.role === 'editor' ? 'Được vẽ bảng' : 'Thành viên'}</span>
                                                            </span>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                    </section>

                                    {isActiveMember && <MeetingArchiveButton key={activeRoom.id} roomId={activeRoom.id} />}
                                </div>
                            </article>
                        )}
                        {group && <GroupStreakStrip groupId={group.id} isManager={isGroupManager} />}
                    </div>
                    </div>
                </div>
            ) : mainView === 'tasks' ? (
                <TaskFlowBoard key={groupId} groupId={groupId ?? ""} notesHeader={notesHeader} />
            ) : (
                <div style={{flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: 'light-dark(white, var(--ui-surface))'}}>
                    <div className="workspace-section-bar"><div className="workspace-section-bar__title">
                        {notesHeader}</div>
                        <button
                            onClick={() => resourceFileInputRef.current?.click()}
                            disabled={isUploadingResource}
                            style={{display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 6, background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', opacity: isUploadingResource ? .65 : 1, border: 'none', fontSize: 13, fontWeight: 600, cursor: isUploadingResource ? 'not-allowed' : 'pointer'}}
                        >
                            <Plus size={16} /> {isUploadingResource ? 'Đang tải lên...' : 'Tải tài liệu lên'}
                        </button>
                    </div>

                    {resourceUploadError && (
                        <div style={{padding: '10px 24px', fontSize: 13, color: 'light-dark(#B91C1C, var(--ui-danger))', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', borderBottom: '1px solid light-dark(#FECACA, var(--ui-danger))'}}>
                            {resourceUploadError.message}
                        </div>
                    )}
                    {resourceDeleteError && (
                        <div style={{padding: '10px 24px', fontSize: 13, color: 'light-dark(#B91C1C, var(--ui-danger))', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', borderBottom: '1px solid light-dark(#FECACA, var(--ui-danger))'}}>
                            {resourceDeleteError.message}
                        </div>
                    )}
                    {resourceDownloadError && (
                        <div style={{padding: '10px 24px', fontSize: 13, color: 'light-dark(#B91C1C, var(--ui-danger))', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', borderBottom: '1px solid light-dark(#FECACA, var(--ui-danger))'}}>
                            {resourceDownloadError.message}
                        </div>
                    )}

                    {/* Bảng danh sách tài liệu (Zalo Style) */}
                    <div className="group-workspace__resource-shell"><div className="group-resource__heading" aria-hidden="true">
                        <div>Tên</div>
                        <div>Người tải lên</div>
                        <div>Kích thước</div>
                        <div>Ngày gửi</div>
                        <div />
                    </div>
                    {/* Danh sách file */}
                    <div style={{flex: 1, overflowY: 'auto'}}>
                        {resourcesLoading ? (
                            <div style={{padding: 32, textAlign: 'center', color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 14}}>Đang tải danh sách tài liệu...</div>
                        ) : resourcesListError ? (
                            <div style={{padding: 32, textAlign: 'center', color: 'light-dark(#DC2626, var(--ui-danger))', fontSize: 14}}>{resourcesListError.message}</div>
                        ) : resources.length === 0 ? (
                            <div style={{padding: 32, textAlign: 'center', color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 14}}>Chưa có tài liệu nào trong nhóm này.</div>
                        ) : (
                            resources.map((resource) => (
                                <div
                                    key={resource.id}
                                    className="group-resource__row"
                                    onMouseOver={e => e.currentTarget.style.background = 'var(--ui-hover)'}
                                    onMouseOut={e => e.currentTarget.style.background = 'var(--ui-surface)'}
                                >
                                    <button className="group-resource__name" type="button" onClick={() => void openResourceFile(resource.id)} style={{display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', minWidth: 0, background: 'none', border: 0, padding: 0, textAlign: 'left'}}>
                                        <ResourceFileIcon name={resource.name} fileType={resource.file_type} />
                                        <div>{resource.name}</div>
                                    </button>
                                    <div className="group-resource__field"><span>Người tải lên</span>{getDisplayName(resource.uploader)}</div>
                                    <div className="group-resource__field"><span>Kích thước</span>{formatFileSize(resource.file_size)}</div>
                                    <div className="group-resource__field"><span>Ngày gửi</span>{new Date(resource.created_at).toLocaleDateString('vi-VN')}</div>
                                    <div className="group-resource__actions">
                                        <button
                                            onClick={() => downloadResourceFile(resource.id)}
                                            disabled={pendingDownloadResourceId === resource.id}
                                            title="Tải xuống"
                                            style={{width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: 4, cursor: pendingDownloadResourceId === resource.id ? 'not-allowed' : 'pointer', color: pendingDownloadResourceId === resource.id ? 'var(--ui-subtle)' : 'var(--ui-muted)'}}
                                            onMouseOver={e => { if (pendingDownloadResourceId !== resource.id) { e.currentTarget.style.background = 'var(--ui-accent-soft)'; e.currentTarget.style.color = 'var(--ui-accent-ink)'; } }}
                                            onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = pendingDownloadResourceId === resource.id ? 'var(--ui-subtle)' : 'var(--ui-muted)'; }}
                                        >
                                            <Download size={16} />
                                        </button>
                                        {canDeleteResource(resource, isGroupManager) && (
                                            <button
                                                onClick={() => setResourcePendingDelete({ id: resource.id, name: resource.name })}
                                                disabled={pendingDeleteResourceId === resource.id}
                                                title="Xóa tài liệu"
                                                style={{width: 28, height: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', borderRadius: 4, cursor: pendingDeleteResourceId === resource.id ? 'not-allowed' : 'pointer', color: 'light-dark(#94A3B8, var(--ui-subtle))'}}
                                                onMouseOver={e => { e.currentTarget.style.background = 'var(--ui-danger-soft)'; e.currentTarget.style.color = 'var(--ui-danger)'; }}
                                                onMouseOut={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--ui-muted)'; }}
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                    </div>
                </div>
            )}

            </div>
            {isMemberPanelVisible && (
                <div className="group-workspace__people">
                    {/* Private-channel chat shows only people with access; other visible
                        workspaces show the full active Group roster. */}
                    {isMembersLoading || (isPrivateChannelContext && isChannelMembersLoading) ? (
                        <div style={{ width: 280, flexShrink: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 16, background: 'light-dark(#F8FAFC, var(--ui-canvas))', borderLeft: '1px solid light-dark(#E2E8F0, var(--ui-border))' }}>
                            <div className="skeleton-pulse" style={{ height: 20, width: 100, borderRadius: 4 }}></div>
                            <div className="skeleton-pulse" style={{ height: 48, borderRadius: 8 }}></div>
                            <div className="skeleton-pulse" style={{ height: 48, borderRadius: 8 }}></div>
                            <div className="skeleton-pulse" style={{ height: 48, borderRadius: 8 }}></div>
                        </div>
                    ) : (
                        <GroupMembersPanel
                            members={displayedMembers}
                            currentUserId={currentUserId}
                            currentUser={currentUser}
                            isOwner={isOwner}
                            isGroupManager={isGroupManager}
                            isPrivateChannel={isPrivateChannelContext}
                            explicitChannelMemberUserIds={explicitChannelMemberUserIds}
                            pendingMemberId={memberActionPendingId}
                            channelActionPendingUserId={channelActionPendingUserId}
                            error={memberActionError ?? (isPrivateChannelContext ? channelMembersError ?? channelActionError : null)}
                            onPromote={handlePromoteMember}
                            onDemote={handleDemoteMember}
                            onRemove={handleRemoveMember}
                            onKickFromChannel={handleKickFromChannel}
                            onInviteClick={() => setIsInviteModalOpen(true)}
                        />
                    )}
                </div>
            )}

        </div>

        {group && (
            <InviteModal
                isOpen={isInviteModalOpen}
                onClose={() => setIsInviteModalOpen(false)}
                target={{ groupId: group.id }}
                targetLabel={group.name}
            />
        )}

        {group && isGroupManager && (
            <GroupSettingsModal
                isOpen={isSettingsModalOpen}
                onClose={() => setIsSettingsModalOpen(false)}
                group={group}
                members={activeMembers}
                isOwner={isOwner}
                pendingMemberId={memberActionPendingId}
                memberActionError={memberActionError}
                onPromote={handlePromoteMember}
                onDemote={handleDemoteMember}
                onRemove={handleRemoveMember}
                onUpdated={replaceGroup}
            />
        )}

        {channelToInvite && (
            <InviteModal
                isOpen={!!channelToInvite}
                onClose={() => setChannelToInvite(null)}
                target={{ channelId: channelToInvite.id }}
                targetLabel={channelToInvite.name}
            />
        )}

        {roomToInvite && (
            <InviteModal
                isOpen={!!roomToInvite}
                onClose={() => setRoomToInvite(null)}
                target={{ roomId: roomToInvite.id }}
                targetLabel={roomToInvite.name}
            />
        )}

        {/* Dedicated Join Study Room / Join Private Channel entry points -- same reusable
            flow as Join Group on the Groups list page, just target-aware (see
            JoinByCodeModal). A Group/Channel code entered here is rejected with a clear
            mismatch message rather than silently mishandled. */}
        <JoinByCodeModal
            isOpen={isJoinRoomModalOpen}
            onClose={() => setIsJoinRoomModalOpen(false)}
            expectedTarget="study_room"
        />
        <JoinByCodeModal
            isOpen={isJoinChannelModalOpen}
            onClose={() => setIsJoinChannelModalOpen(false)}
            expectedTarget="private_channel"
        />

        {/* Modal: Tạo phòng học mới */}
        {isCreateRoomModalOpen && (
            <DialogSurface labelledBy="group-create-room-title" dismissible={!isCreatingRoom} onClose={() => { if (!isCreatingRoom) { setIsCreateRoomModalOpen(false); setCreateRoomError(null); } }} style={{ width: 'min(100%, 27.5rem)', overflowY: 'auto', padding: 'clamp(1rem, 4vw, 2rem)', borderRadius: 12, position: 'relative' }}>
                    <button type="button" aria-label="Đóng hộp thoại"
                        onClick={() => { if (!isCreatingRoom) { setIsCreateRoomModalOpen(false); setCreateRoomError(null); } }}
                        disabled={isCreatingRoom}
                        style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: isCreatingRoom ? 'not-allowed' : 'pointer', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 18 }}
                    >
                        <X size={18} />
                    </button>

                    <h2 id="group-create-room-title" style={{ paddingInlineEnd: 28, fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 20, fontFamily: 'var(--app-font)' }}>Tạo phòng học mới</h2>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
                        <label style={{ fontSize: 13, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))', fontFamily: 'var(--app-font)' }}>Tên phòng học *</label>
                        <input
                            type="text"
                            value={createRoomName}
                            onChange={(e) => setCreateRoomName(e.target.value)}
                            placeholder="VD: Ôn tập Chương 3"
                            disabled={isCreatingRoom}
                            style={{ width: '100%', padding: '10px 14px', borderRadius: 6, border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', fontSize: 14, outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--app-font)' }}
                            autoFocus
                        />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 24 }}>
                        <label style={{ fontSize: 13, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))', fontFamily: 'var(--app-font)' }}>Mô tả</label>
                        <textarea
                            value={createRoomDescription}
                            onChange={(e) => setCreateRoomDescription(e.target.value)}
                            placeholder="Mô tả ngắn về nội dung buổi học (không bắt buộc)"
                            disabled={isCreatingRoom}
                            style={{ width: '100%', padding: '10px 14px', borderRadius: 6, border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', fontSize: 14, outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--app-font)', resize: 'vertical', minHeight: 72 }}
                        />
                    </div>

                    <fieldset style={{ border: 'none', margin: '0 0 24px', padding: 0, display: 'grid', gap: 8 }}>
                        <legend style={{ padding: 0, marginBottom: 6, fontSize: 13, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))', fontFamily: 'var(--app-font)' }}>Quyền vào</legend>
                        {[
                            { value: false, icon: <Globe size={18} />, title: 'Cả nhóm', hint: 'Mọi thành viên nhóm đều thấy và vào được.' },
                            { value: true, icon: <Lock size={18} />, title: 'Phòng ẩn', hint: 'Chỉ hiện với người có mã mời (và quản trị viên nhóm).' },
                        ].map((opt) => {
                            const selected = createRoomIsPrivate === opt.value;
                            return (
                                <label key={opt.title} style={{ position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 8, border: `1.5px solid ${selected ? 'var(--ui-focus)' : 'var(--ui-border)'}`, background: selected ? 'var(--ui-accent-soft)' : 'var(--ui-surface)', cursor: isCreatingRoom ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}>
                                    <input
                                        type="radio"
                                        name="create-room-access"
                                        checked={selected}
                                        onChange={() => setCreateRoomIsPrivate(opt.value)}
                                        disabled={isCreatingRoom}
                                        style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}
                                    />
                                    <span style={{ marginTop: 1, color: selected ? '#00236F' : '#64748B', display: 'flex' }}>{opt.icon}</span>
                                    <span style={{ display: 'grid', gap: 2 }}>
                                        <span style={{ fontSize: 14, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))' }}>{opt.title}</span>
                                        <span style={{ fontSize: 12, color: 'light-dark(#64748B, var(--ui-subtle))' }}>{opt.hint}</span>
                                    </span>
                                </label>
                            );
                        })}
                    </fieldset>

                    {createRoomError && (
                        <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, padding: 12, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 13, marginBottom: 16 }}>
                            {createRoomError}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
                        <button
                            onClick={() => { if (!isCreatingRoom) { setIsCreateRoomModalOpen(false); setCreateRoomError(null); } }}
                            disabled={isCreatingRoom}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: 'light-dark(#F1F5F9, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', border: 'none', fontSize: 14, fontWeight: 600, cursor: isCreatingRoom ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            Hủy
                        </button>
                        <button
                            onClick={handleCreateRoom}
                            disabled={isCreatingRoom || !createRoomName.trim()}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: (isCreatingRoom || !createRoomName.trim()) ? '#93A4C7' : '#00236F', color: 'white', border: 'none', fontSize: 14, fontWeight: 600, cursor: (isCreatingRoom || !createRoomName.trim()) ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            {isCreatingRoom ? 'Đang tạo...' : 'Tạo phòng học'}
                        </button>
                    </div>
            </DialogSurface>
        )}

        {/* Modal: Tạo kênh chat mới */}
        {isCreateChannelModalOpen && (
            <DialogSurface labelledBy="group-create-channel-title" dismissible={!isCreatingChannel} onClose={() => { if (!isCreatingChannel) { setIsCreateChannelModalOpen(false); setCreateChannelError(null); } }} style={{ width: 'min(100%, 27.5rem)', overflowY: 'auto', padding: 'clamp(1rem, 4vw, 2rem)', borderRadius: 12, position: 'relative' }}>
                    <button type="button" aria-label="Đóng hộp thoại"
                        onClick={() => { if (!isCreatingChannel) { setIsCreateChannelModalOpen(false); setCreateChannelError(null); } }}
                        disabled={isCreatingChannel}
                        style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: isCreatingChannel ? 'not-allowed' : 'pointer', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 18 }}
                    >
                        <X size={18} />
                    </button>

                    <h2 id="group-create-channel-title" style={{ paddingInlineEnd: 28, fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 20, fontFamily: 'var(--app-font)' }}>Tạo kênh chat mới</h2>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
                        <label style={{ fontSize: 13, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))', fontFamily: 'var(--app-font)' }}>Tên kênh *</label>
                        <input
                            type="text"
                            value={createChannelName}
                            onChange={(e) => setCreateChannelName(e.target.value)}
                            placeholder="VD: thao-luan-chung"
                            disabled={isCreatingChannel}
                            maxLength={80}
                            style={{ width: '100%', padding: '10px 14px', borderRadius: 6, border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', fontSize: 14, outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--app-font)' }}
                            autoFocus
                        />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
                        <label style={{ fontSize: 13, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))', fontFamily: 'var(--app-font)' }}>Mô tả</label>
                        <textarea
                            value={createChannelDescription}
                            onChange={(e) => setCreateChannelDescription(e.target.value)}
                            placeholder="Mô tả ngắn về mục đích của kênh (không bắt buộc)"
                            disabled={isCreatingChannel}
                            style={{ width: '100%', padding: '10px 14px', borderRadius: 6, border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', fontSize: 14, outline: 'none', boxSizing: 'border-box', fontFamily: 'var(--app-font)', resize: 'vertical', minHeight: 72 }}
                        />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 24 }}>
                        <input
                            type="checkbox"
                            id="create-channel-private"
                            checked={createChannelIsPrivate}
                            onChange={(e) => setCreateChannelIsPrivate(e.target.checked)}
                            disabled={isCreatingChannel}
                            style={{ width: 16, height: 16, cursor: isCreatingChannel ? 'not-allowed' : 'pointer' }}
                        />
                        <label htmlFor="create-channel-private" style={{ fontSize: 13, color: 'light-dark(#334155, var(--ui-muted))', fontFamily: 'var(--app-font)', cursor: isCreatingChannel ? 'not-allowed' : 'pointer' }}>
                            Kênh riêng tư (chỉ thành viên được thêm mới xem được)
                        </label>
                    </div>

                    {createChannelError && (
                        <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, padding: 12, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 13, marginBottom: 16 }}>
                            {createChannelError}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
                        <button
                            onClick={() => { if (!isCreatingChannel) { setIsCreateChannelModalOpen(false); setCreateChannelError(null); } }}
                            disabled={isCreatingChannel}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: 'light-dark(#F1F5F9, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', border: 'none', fontSize: 14, fontWeight: 600, cursor: isCreatingChannel ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            Hủy
                        </button>
                        <button
                            onClick={handleCreateChannel}
                            disabled={isCreatingChannel || !createChannelName.trim()}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: (isCreatingChannel || !createChannelName.trim()) ? '#93A4C7' : '#00236F', color: 'white', border: 'none', fontSize: 14, fontWeight: 600, cursor: (isCreatingChannel || !createChannelName.trim()) ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            {isCreatingChannel ? 'Đang tạo...' : 'Tạo kênh'}
                        </button>
                    </div>
            </DialogSurface>
        )}

        {/* Modal: Xác nhận xóa kênh chat */}
        {channelPendingDelete && (
            <DialogSurface labelledBy="group-delete-channel-title" dismissible={!isDeletingChannel} onClose={() => { if (!isDeletingChannel) { setChannelPendingDelete(null); setDeleteChannelError(null); } }} style={{ width: 'min(100%, 26.25rem)', overflowY: 'auto', padding: 'clamp(1rem, 4vw, 2rem)', borderRadius: 12, position: 'relative' }}>
                    <button type="button" aria-label="Đóng hộp thoại"
                        onClick={() => { if (!isDeletingChannel) { setChannelPendingDelete(null); setDeleteChannelError(null); } }}
                        disabled={isDeletingChannel}
                        style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: isDeletingChannel ? 'not-allowed' : 'pointer', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 18 }}
                    >
                        <X size={18} />
                    </button>

                    <h2 id="group-delete-channel-title" style={{ paddingInlineEnd: 28, fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 12, fontFamily: 'var(--app-font)' }}>
                        Xóa "{channelPendingDelete.name}"?
                    </h2>

                    <p style={{ fontSize: 14, color: 'light-dark(#475569, var(--ui-muted))', lineHeight: 1.5, marginBottom: 8, fontFamily: 'var(--app-font)' }}>
                        Kênh này sẽ không còn truy cập được nữa.
                    </p>
                    <p style={{ fontSize: 13, color: 'light-dark(#94A3B8, var(--ui-subtle))', lineHeight: 1.5, marginBottom: 24, fontFamily: 'var(--app-font)' }}>
                        Thao tác này hiện chưa thể hoàn tác.
                    </p>

                    {deleteChannelError && (
                        <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, padding: 12, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 13, marginBottom: 16 }}>
                            {deleteChannelError}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
                        <button
                            onClick={() => { if (!isDeletingChannel) { setChannelPendingDelete(null); setDeleteChannelError(null); } }}
                            disabled={isDeletingChannel}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: 'light-dark(#F1F5F9, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', border: 'none', fontSize: 14, fontWeight: 600, cursor: isDeletingChannel ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            Hủy
                        </button>
                        <button
                            onClick={handleConfirmDeleteChannel}
                            disabled={isDeletingChannel}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: isDeletingChannel ? '#F1A9A0' : '#DC2626', color: 'white', border: 'none', fontSize: 14, fontWeight: 600, cursor: isDeletingChannel ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            {isDeletingChannel ? 'Đang xóa...' : 'Xóa kênh'}
                        </button>
                    </div>
            </DialogSurface>
        )}

        {/* Modal: Trưởng nhóm rời nhóm -- chọn người kế nhiệm */}
        {isOwnerLeaveOpen && group && (
            <OwnerLeaveModal
                groupName={group.name}
                candidates={activeMembers.filter((m) => m.user_id !== currentUserId)}
                pending={isLeaving}
                error={leaveError}
                onCancel={() => { if (!isLeaving) { setIsOwnerLeaveOpen(false); setLeaveError(null); } }}
                onConfirm={(successorId) => void handleOwnerLeave(successorId)}
                onDeleteGroup={() => void handleDeleteGroupAsLastMember()}
            />
        )}

        {/* Modal: Xác nhận xóa phòng học */}
        {roomPendingDelete && (
            <DialogSurface labelledBy="group-delete-room-title" dismissible={!isDeletingRoom} onClose={() => { if (!isDeletingRoom) { setRoomPendingDelete(null); setDeleteRoomError(null); } }} style={{ width: 'min(100%, 26.25rem)', overflowY: 'auto', padding: 'clamp(1rem, 4vw, 2rem)', borderRadius: 12, position: 'relative' }}>
                    <button type="button" aria-label="Đóng hộp thoại"
                        onClick={() => { if (!isDeletingRoom) { setRoomPendingDelete(null); setDeleteRoomError(null); } }}
                        disabled={isDeletingRoom}
                        style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: isDeletingRoom ? 'not-allowed' : 'pointer', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 18 }}
                    >
                        <X size={18} />
                    </button>

                    <h2 id="group-delete-room-title" style={{ paddingInlineEnd: 28, fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 12, fontFamily: 'var(--app-font)' }}>
                        Xóa "{roomPendingDelete.name}"?
                    </h2>

                    <p style={{ fontSize: 14, color: 'light-dark(#475569, var(--ui-muted))', lineHeight: 1.5, marginBottom: 8, fontFamily: 'var(--app-font)' }}>
                        Phòng học này sẽ không còn truy cập được nữa.
                    </p>
                    <p style={{ fontSize: 13, color: 'light-dark(#94A3B8, var(--ui-subtle))', lineHeight: 1.5, marginBottom: 24, fontFamily: 'var(--app-font)' }}>
                        Dữ liệu lịch sử (tin nhắn, thành viên, lịch sử kiểm duyệt) vẫn được lưu giữ. Thao tác này hiện chưa thể hoàn tác.
                    </p>

                    {deleteRoomError && (
                        <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, padding: 12, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 13, marginBottom: 16 }}>
                            {deleteRoomError}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
                        <button
                            onClick={() => { if (!isDeletingRoom) { setRoomPendingDelete(null); setDeleteRoomError(null); } }}
                            disabled={isDeletingRoom}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: 'light-dark(#F1F5F9, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', border: 'none', fontSize: 14, fontWeight: 600, cursor: isDeletingRoom ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            Hủy
                        </button>
                        <button
                            onClick={handleConfirmDeleteRoom}
                            disabled={isDeletingRoom}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: isDeletingRoom ? '#F1A9A0' : '#DC2626', color: 'white', border: 'none', fontSize: 14, fontWeight: 600, cursor: isDeletingRoom ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            {isDeletingRoom ? 'Đang xóa...' : 'Xóa phòng học'}
                        </button>
                    </div>
            </DialogSurface>
        )}

        {/* Modal: Xác nhận xóa tài liệu */}
        {resourcePendingDelete && (
            <DialogSurface labelledBy="group-delete-resource-title" dismissible={!pendingDeleteResourceId} onClose={() => { if (!pendingDeleteResourceId) setResourcePendingDelete(null); }} style={{ width: 'min(100%, 26.25rem)', overflowY: 'auto', padding: 'clamp(1rem, 4vw, 2rem)', borderRadius: 12, position: 'relative' }}>
                    <button type="button" aria-label="Đóng hộp thoại"
                        onClick={() => { if (!pendingDeleteResourceId) setResourcePendingDelete(null); }}
                        disabled={!!pendingDeleteResourceId}
                        style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: pendingDeleteResourceId ? 'not-allowed' : 'pointer', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 18 }}
                    >
                        <X size={18} />
                    </button>

                    <h2 id="group-delete-resource-title" style={{ paddingInlineEnd: 28, fontSize: 18, fontWeight: 600, color: 'light-dark(#0F172A, var(--ui-text))', marginBottom: 12, fontFamily: 'var(--app-font)' }}>
                        Xóa "{resourcePendingDelete.name}"?
                    </h2>

                    <p style={{ fontSize: 14, color: 'light-dark(#475569, var(--ui-muted))', lineHeight: 1.5, marginBottom: 24, fontFamily: 'var(--app-font)' }}>
                        Tài liệu này sẽ bị xóa vĩnh viễn khỏi nhóm. Thao tác này không thể hoàn tác.
                    </p>

                    {resourceDeleteError && (
                        <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, padding: 12, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 13, marginBottom: 16 }}>
                            {resourceDeleteError.message}
                        </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'flex-end' }}>
                        <button
                            onClick={() => { if (!pendingDeleteResourceId) setResourcePendingDelete(null); }}
                            disabled={!!pendingDeleteResourceId}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: 'light-dark(#F1F5F9, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', border: 'none', fontSize: 14, fontWeight: 600, cursor: pendingDeleteResourceId ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            Hủy
                        </button>
                        <button
                            onClick={handleConfirmDeleteResource}
                            disabled={!!pendingDeleteResourceId}
                            style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: pendingDeleteResourceId ? '#F1A9A0' : '#DC2626', color: 'white', border: 'none', fontSize: 14, fontWeight: 600, cursor: pendingDeleteResourceId ? 'not-allowed' : 'pointer', fontFamily: 'var(--app-font)' }}
                        >
                            {pendingDeleteResourceId ? 'Đang xóa...' : 'Xóa tài liệu'}
                        </button>
                    </div>
            </DialogSurface>
        )}
    </div>
  );
}
