import { DialogSurface } from '../../components/ui/Modal';
import { FramedAvatar } from '../../components/ui/FramedAvatar';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Video as VideoIcon,
  Hand,
  PhoneOff,
  MessageSquare,
  Send,
  Sparkles,
  Pencil,
  Image as ImageIcon,
  WifiOff,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useStudyRoom } from '../../hooks/useStudyRoom';
import { WorkspaceSwitcher } from '../../components/groups/WorkspaceSwitcher';
import { groupPath } from '../../lib/workspaceNavigation';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useRoomConnectionWatch } from '../../hooks/useRoomConnectionWatch';
import { claimMeetingSession, connectMeeting } from '../../lib/meeting.api';
import { USE_MOCK } from '../../mocks/config';
import type { InitialMeetingToken } from '../../hooks/useMeetingToken';
import { setOwnedMediaSession } from '../../lib/meetingOwnerState';
import { useRoomMessages } from '../../hooks/useRoomMessages';
import { useMessageReactionActions } from '../../hooks/useMessageReactionActions';
import { useMessageImageAttachment, ALLOWED_IMAGE_ACCEPT } from '../../hooks/useMessageImageAttachment';
import { MessageAttachmentImage } from '../../components/chat/MessageAttachmentImage';
import { ConversationTimestamp } from '../../components/chat/ConversationTimestamp';
import { MessageReactions } from '../../components/chat/MessageReactions';
import { SelectedImagePreview } from '../../components/chat/SelectedImagePreview';
import { ErrorBoundary } from '../../components/ui/ErrorBoundary';
import { RestrictionBanner } from '../../components/ui/RestrictionBanner';
import { getAvatarInitials, getAvatarColor } from '../../utils/avatarUtils';
import { getDisplayName } from '../../utils/userDisplay';
import { InviteModal } from '../../components/invitations/InviteModal';
import { MeetingProvider } from './meeting/MeetingProvider';
import type { ConnectedCallParticipant } from './meeting/MeetingProvider';
import { MeetingVideoGrid } from './meeting/MeetingVideoGrid';
import { MeetingControls } from './meeting/MeetingControls';
import './meeting/MeetingToolbar.css';
import './meeting/RoomWorkspace.css';
import { RoomWorkspaceHeader } from './meeting/RoomWorkspaceHeader';
import { MeetingCaptions } from './meeting/MeetingCaptions';
import { InCallArchiveButton, MeetingRecordingIndicator } from './meeting/MeetingRecording';
import { WhiteboardPermissionsModal } from './meeting/WhiteboardPermissionsModal';
import {
  ActivitiesButton,
  GameModeTab,
  GameStage,
  MusicMiniBar,
  MusicSidebarPanel,
  MusicTabButton,
  RoomActivitiesProvider,
  RoomRecordingScene,
} from '../../activities/RoomActivities';
import { PreJoinLobby } from './meeting/PreJoinLobby';
import type { MediaJoinChoice } from './meeting/PreJoinLobby';
import { SessionTasksPanel } from './SessionTasksPanel';
import { ROOM_RANK_LABEL } from '../../lib/roomPermissions';


interface CenteredRoomMessageProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  children?: ReactNode;
}

// `dvh` follows the phone's visible viewport (address bar shown/hidden); `vh` alone
// pushes the bottom controls under mobile browser chrome.
const FULL_HEIGHT = '100dvh';
const WhiteboardPanel = lazy(() => import('./meeting/WhiteboardPanel').then(m => ({ default: m.WhiteboardPanel })));
const PresentationViewer = lazy(() => import('./meeting/PresentationViewer').then(m => ({ default: m.PresentationViewer })));

function FeatureLoading() {
  return <div role="status" className="room-workspace-loading">{'\u0110ang t\u1ea3i\u2026'}</div>;
}

function CenteredRoomMessage({ title, subtitle, onBack, children }: CenteredRoomMessageProps) {
  return (
    <div style={{width: '100%', minHeight: FULL_HEIGHT, boxSizing: 'border-box', background: 'var(--ui-canvas)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24, fontFamily: 'var(--app-font)', textAlign: 'center'}}>
      <h1 style={{color: 'var(--ui-text)', fontSize: 20, fontWeight: '700', margin: 0}}>{title}</h1>
      {subtitle && <p style={{color: 'var(--ui-muted)', fontSize: 14, margin: '4px 0 12px', maxWidth: 420}}>{subtitle}</p>}
      {children}
      {onBack && (
        <button
          onClick={onBack}
          style={{marginTop: 16, background: 'var(--ui-raised)', border: '1px solid var(--ui-border)', color: 'var(--ui-text)', padding: '10px 18px', borderRadius: 8, cursor: 'pointer', fontSize: 13, fontWeight: '500'}}
        >
          Quay lại
        </button>
      )}
    </div>
  );
}

// Keep the one-second clock update local: a tick must not rerender the call tree.
function StudyElapsedTime({ joinedAt }: { joinedAt: string | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!joinedAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [joinedAt]);
  const total = joinedAt ? Math.max(0, Math.floor((now - new Date(joinedAt).getTime()) / 1000)) : 0;
  return <>{[Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((part) => String(part).padStart(2, '0')).join(':')}</>;
}

export function StudyRoom() {
  const navigate = useNavigate();
  const { id: roomId } = useParams();
  const { currentUser, getBan } = useAuth();
  const messageBan = getBan('message');

  const {
    room,
    members,
    loading,
    roomError,
    actionError,
    clearActionError,
    currentUserId,
    currentMember,
    rankOf,
    myRank,
    permissions,
    whiteboardEditorIds,
    isCurrentUserMember,
    handRaisedUserIds,
    join,
    leave,
    deleteRoom,
    moderate,
    changeMemberRole,
    transferHost,
    refetchRoom,
    refetchMembers,
  } = useStudyRoom(roomId);

  // Room states
  const [activeMode, setActiveMode] = useState<'video' | 'whiteboard' | 'game'>('video');
  const [activeSidebarTab, setActiveSidebarTab] = useState<'tasks' | 'chat' | 'music'>('tasks');
  const [activeBoardTab, setActiveBoardTab] = useState<'whiteboard' | 'presentation'>('whiteboard');

  const isMobile = useIsMobile('(max-width: 900px)');
  // On a phone the sidebar is a full-screen sheet over the call, so it starts closed.
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => !isMobile);
  useEffect(() => {
    setIsSidebarOpen(!isMobile);
  }, [isMobile]);

  const showGame = useCallback(() => {
    setActiveMode('game');
    if (isMobile) setIsSidebarOpen(false);
  }, [isMobile]);
  const showMusic = useCallback(() => {
    setIsSidebarOpen(true);
    setActiveSidebarTab('music');
  }, []);
  const exitGame = useCallback(() => setActiveMode((m) => (m === 'game' ? 'video' : m)), []);
  const closeMusicTab = useCallback(() => setActiveSidebarTab((t) => (t === 'music' ? 'tasks' : t)), []);
  const [isJoining, setIsJoining] = useState(false);
  const [isDeleteRoomModalOpen, setIsDeleteRoomModalOpen] = useState(false);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isWhiteboardPermissionsOpen, setIsWhiteboardPermissionsOpen] = useState(false);
  const [pendingRoomRoleUserId, setPendingRoomRoleUserId] = useState<string | null>(null);
  const [isDeletingRoom, setIsDeletingRoom] = useState(false);
  const [lobbyConfirmed, setLobbyConfirmed] = useState(false);
  const [clientSessionId, setClientSessionId] = useState<string | null>(null);
  const [initialToken, setInitialToken] = useState<InitialMeetingToken | undefined>();
  const [callTransferred, setCallTransferred] = useState(false);
  // Stable callback: StudyRoom's clock re-renders every second. An inline
  // callback here would constantly restart MeetingProvider's ownership poll.
  const handleCallTransferred = useCallback(() => setCallTransferred(true), []);
  const [mediaJoinError, setMediaJoinError] = useState<string | null>(null);
  const [callParticipants, setCallParticipants] = useState<ConnectedCallParticipant[]>([]);
  const handleCallParticipantsChange = useCallback((next: ConnectedCallParticipant[]) => {
    setCallParticipants((previous) =>
      previous.length === next.length && previous.every((p, index) => p.identity === next[index].identity && p.name === next[index].name && p.isMicrophoneEnabled === next[index].isMicrophoneEnabled)
        ? previous : next
    );
  }, []);
  const [mediaChoice, setMediaChoice] = useState<MediaJoinChoice>({ audioEnabled: true, videoEnabled: true });

  // Once opened, the board stays mounted (hidden) while you switch to video / slides / the game.
  // Unmounting it threw away the live Excalidraw scene, and the remount only had the stale
  // `room.whiteboard_state` from when the page loaded, so recent strokes vanished.
  const [whiteboardOpened, setWhiteboardOpened] = useState(false);
  useEffect(() => {
    if (activeMode === 'whiteboard') setWhiteboardOpened(true);
  }, [activeMode]);

  // Coming back to a backgrounded phone tab: the backend may have closed this
  // membership after a passive disconnect (LiveKit webhook) -- re-read it now.
  const resyncAfterResume = useCallback(() => {
    void refetchMembers();
    void refetchRoom();
  }, [refetchMembers, refetchRoom]);
  const { isOnline } = useRoomConnectionWatch(resyncAfterResume);
  // Keep the callback stable: a transient roster refresh must never remount the
  // media provider or trigger an accidental reconnect.
  const handleMediaSessionEnded = useCallback(() => {
    void refetchRoom();
    void refetchMembers();
  }, [refetchRoom, refetchMembers]);

  // Membership ended while this page was in the call, without the user pressing
  // "Rời phòng": a passive disconnect closed by the server, or a kick.
  const leavingRef = useRef(false);
  const wasInCallRef = useRef(false);
  const [membershipLost, setMembershipLost] = useState(false);
  useEffect(() => {
    if (!lobbyConfirmed) {
      wasInCallRef.current = false;
      return;
    }
    if (isCurrentUserMember) {
      wasInCallRef.current = true;
      setMembershipLost(false);
    } else if (wasInCallRef.current && !leavingRef.current) {
      setMembershipLost(true);
    }
  }, [lobbyConfirmed, isCurrentUserMember]);

  const handleRejoinAfterLoss = () => {
    setMembershipLost(false);
    wasInCallRef.current = false;
    setClientSessionId(null);
    setInitialToken(undefined);
    setLobbyConfirmed(false);
    setCallParticipants([]);
  };

  const roomMountedRef = useRef(true);
  useEffect(() => {
    roomMountedRef.current = true;
    return () => { roomMountedRef.current = false; };
  }, []);

  const leaveRoomFor = async (destination: string) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    try {
      await leave();
    } catch {
      // Best-effort: still navigate away even if the leave call failed (e.g. already left).
    }
    if (roomMountedRef.current) navigate(destination);
  };

  const handleLeaveRoom = () => void leaveRoomFor(room ? groupPath(room.group_id) : '/groups');

  const handleWhiteboardRoleChange = async (userId: string, role: 'editor' | 'participant') => {
    if (pendingRoomRoleUserId || !permissions.canModerate) return;
    setPendingRoomRoleUserId(userId);
    try {
      await changeMemberRole(userId, role);
    } catch {
      // changeMemberRole records actionError for the permissions dialog.
    } finally {
      setPendingRoomRoleUserId(null);
    }
  };

  const handleTransferHost = async (userId: string) => {
    if (pendingRoomRoleUserId || !permissions.canManageRoom) return;
    setPendingRoomRoleUserId(userId);
    try {
      await transferHost(userId);
    } catch {
      // transferHost records actionError for the permissions dialog.
    } finally {
      setPendingRoomRoleUserId(null);
    }
  };

  const handleConfirmDeleteRoom = async () => {
    if (isDeletingRoom) return;
    setIsDeletingRoom(true);
    try {
      await deleteRoom();
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      // Only navigate away after the backend confirms the delete -- no optimistic/fake
      // success. There is no "room removed" state to fall back to in this hook, so leaving
      // the deleted room's page entirely (back to its Group) is the correct reset.
      navigate(room ? `/groups/${room.group_id}` : '/groups');
    } catch {
      // Keep the modal open so the user can see actionError (set by the hook) and retry.
    } finally {
      setIsDeletingRoom(false);
    }
  };

  // Optimistic hand state: the server round trip (log + two refetches) used to be the only
  // thing that flipped the button, so it lagged by a second or more. The override is held
  // until the audit-log refetch agrees, then dropped.
  const [handOverride, setHandOverride] = useState<boolean | null>(null);
  const serverHandRaised = currentUserId ? handRaisedUserIds.has(currentUserId) : false;
  const currentUserHandRaised = handOverride ?? serverHandRaised;
  useEffect(() => {
    if (handOverride !== null && handOverride === serverHandRaised) setHandOverride(null);
  }, [handOverride, serverHandRaised]);

  const handleToggleHand = async () => {
    if (!currentUserId || handOverride !== null) return;
    const next = !serverHandRaised;
    setHandOverride(next);
    try {
      await moderate(currentUserId, next ? 'raise_hand' : 'lower_hand');
    } catch {
      setHandOverride(null); // actionError is already populated by the hook.
    }
  };

  // The viewer's own study time for this visit, from their membership's joined_at (the same
  // value the "study hours" achievement is computed from). Rooms have no room-wide start/end.
  const joinedAt = isCurrentUserMember ? currentMember?.joined_at ?? null : null;
  // The call counter, task roster and game roster must match the camera tile identities:
  // LiveKit supplies PRESENCE, while study_room_members supplies profiles and permissions.
  // A stale membership row is never counted as an active call participant.
  const participants = useMemo(() => {
    const membersById = new Map(members.map((member) => [member.user_id, member]));
    return callParticipants.map((callParticipant) => {
      const member = membersById.get(callParticipant.identity);
      const isSelf = callParticipant.identity === currentUserId;
      const name = isSelf
        ? `${currentUser.name} (Bạn)`
        : member ? getDisplayName(member.user) : callParticipant.name || 'Người dùng';
      return {
        id: callParticipant.identity,
        userId: callParticipant.identity,
        role: member?.role ?? 'participant',
        name,
        initial: isSelf ? currentUser.initials : getAvatarInitials(name),
        color: isSelf ? currentUser.color : getAvatarColor(name),
        avatarUrl: isSelf ? currentUser.avatarUrl : member?.user.avatar_url ?? null,
        frame: member?.user.avatar_frame ?? null,
        cheerStyle: member?.user.cheer_style ?? 'clap',
        isHost: member?.role === 'host',
        isSelf,
        // The audit records an attempted moderation action; the live track state
        // is the only source of truth about whether audio is actually muted.
        isMuted: !callParticipant.isMicrophoneEnabled,
        handRaised: isSelf ? currentUserHandRaised : handRaisedUserIds.has(callParticipant.identity),
      };
    });
  }, [callParticipants, members, currentUserId, currentUser, handRaisedUserIds, currentUserHandRaised]);

  // Hook must be called unconditionally, BEFORE loading/error early returns.
  // This is the connected media roster, not all stored members with left_at=NULL.
  const connectedRoomMembers = useMemo(() => {
    const identities = new Set(callParticipants.map((person) => person.identity));
    return members.filter((member) => !member.left_at && identities.has(member.user_id));
  }, [members, callParticipants]);

  // Real persisted messages for this room's ROOM Conversation (reuses the same
  // /conversations/{id}/messages REST API + Realtime subscription as Channel chat --
  // see useRoomMessages.ts). `room.conversation_id` is null only in the brief instant
  // before `room` has loaded; the chat panel treats that the same as "not ready yet".
  //
  // Gated on `isCurrentUserMember`, not just `room?.conversation_id`: the room GET has no
  // membership check, so conversation_id is available (and this hook would start fetching)
  // before the join API call has actually committed a study_room_members row. Fetching that
  // early hits the backend's can_access_room 403 ("You do not have access to this
  // conversation") and, since the hook only re-fetches when conversationId itself changes,
  // that error used to stick around even after join succeeded -- only a full reload (which
  // re-fetches after membership already exists) cleared it. Gating here makes conversationId
  // flip from null to real only once membership is actually confirmed, so the fetch is
  // correctly deferred instead of firing-then-erroring.
  const {
    messages,
    isLoading: isMessagesLoading,
    loadError: messagesError,
    isSending: isSendingMessage,
    sendError: sendMessageError,
    sendMessage,
    updateMessageReactions,
  } = useRoomMessages(isCurrentUserMember ? room?.conversation_id ?? null : null);
  const handleReactionSelect = useMessageReactionActions(updateMessageReactions);
  const [chatInput, setChatInput] = useState('');
  const imageAttachment = useMessageImageAttachment();
  const chatImageInputRef = useRef<HTMLInputElement | null>(null);

  const senderDisplay = (message: (typeof messages)[number]) => {
    const isSelf = message.sender_id === currentUserId;
    const name = isSelf ? `${currentUser.name} (Bạn)` : getDisplayName(message.sender);
    return {
      name,
      initial: isSelf ? currentUser.initials : getAvatarInitials(name),
      color: isSelf ? currentUser.color : getAvatarColor(name),
      avatarUrl: isSelf ? currentUser.avatarUrl : message.sender.avatar_url,
      frame: message.sender.avatar_frame,
      isSelf,
    };
  };

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async () => {
    const trimmed = chatInput.trim();
    const conversationId = room?.conversation_id ?? null;
    if ((!trimmed && !imageAttachment.hasImage) || !conversationId || isSendingMessage || imageAttachment.isUploading || messageBan) return;
    try {
      // Upload first, create the message second -- a failed upload must never produce an
      // orphaned/misleading message record (see useMessageImageAttachment.uploadImage).
      const attachmentPath = imageAttachment.hasImage ? await imageAttachment.uploadImage(conversationId) : null;
      await sendMessage(trimmed, attachmentPath);
      setChatInput('');
      imageAttachment.clearImage();
    } catch {
      // sendMessageError / imageAttachment.uploadError is already populated; keep the draft
      // (and any selected image) so the user can retry.
    }
  };

  const handleChatImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (picked) imageAttachment.selectImage(picked);
    e.target.value = '';
  };

  // --- Loading / error / not-yet-joined states (real backend data drives all of these) ---

  if (!roomId) {
    return (
      <CenteredRoomMessage title="Liên kết phòng học không hợp lệ" subtitle="Không tìm thấy mã phòng học trong đường dẫn." onBack={() => navigate('/groups')} />
    );
  }

  if (loading) {
    return <CenteredRoomMessage title="Đang tải phòng học..." />;
  }

  if (roomError || !room) {
    return (
      <CenteredRoomMessage
        title={roomError?.status === 404 ? 'Không tìm thấy phòng học' : 'Không thể tải phòng học'}
        subtitle={roomError?.message}
        onBack={() => navigate('/groups')}
      />
    );
  }

  const inRoomCount = participants.length;
  // Pre-join lobby: lets the user preview/toggle camera & mic (and pick a device) before the
  // LiveKit connection is made, instead of connecting with audio/video hardcoded on immediately.
  // Also doubles as the room-membership join step for first-time visitors -- "Tham gia phòng học"
  // both joins the room and confirms the media setup in one action, instead of a separate screen.
  if (callTransferred) {
    return (
      <div style={{ width: '100%', minHeight: FULL_HEIGHT, boxSizing: 'border-box', display: 'flex', flexDirection: 'column',
        justifyContent: 'center', alignItems: 'center', gap: 16, padding: isMobile ? 20 : 28,
        background: 'var(--ui-canvas)', color: 'var(--ui-text)', textAlign: 'center' }}>
        <VideoIcon size={42} color="#FBBF24" />
        <h2 style={{ margin: 0, fontSize: 22 }}>Cuộc gọi đã chuyển sang tab hoặc thiết bị khác</h2>
        <p style={{ maxWidth: 460, color: 'var(--ui-muted)', lineHeight: 1.6 }}>
          Phiên video tại đây đã kết thúc để tránh xung đột camera, micro và cuộc gọi.
          Tab hoặc thiết bị mới tiếp tục hoạt động. Nếu muốn chuyển cuộc gọi về đây,
          hãy quay lại danh sách phòng và chủ động bấm tham gia lần nữa.
        </p>
        <button onClick={() => navigate(`/groups/${room.group_id}`)}
          style={{ border: 0, borderRadius: 8, padding: '12px 20px',
            background: '#2563EB', color: 'white', cursor: 'pointer', fontWeight: 600 }}>
          Quay về nhóm
        </button>
      </div>
    );
  }

  if (membershipLost) {
    return (
      <CenteredRoomMessage
        title="Bạn đã bị ngắt khỏi phòng học"
        subtitle="Kết nối của bạn bị gián đoạn quá lâu (ví dụ: tắt màn hình, chuyển ứng dụng hoặc mất mạng), hoặc bạn đã được mời ra khỏi phòng."
      >
        <WifiOff size={36} color="#FBBF24" style={{ order: -1, marginBottom: 8 }} />
        <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: 10, width: isMobile ? '100%' : 'auto', maxWidth: 360, marginTop: 8 }}>
          <button
            onClick={handleRejoinAfterLoss}
            style={{ border: 0, borderRadius: 10, padding: '12px 20px', background: '#2563EB', color: 'white', cursor: 'pointer', fontWeight: 600, fontSize: 15 }}
          >
            Tham gia lại
          </button>
          <button
            onClick={() => navigate(`/groups/${room.group_id}`)}
            style={{ border: 0, borderRadius: 10, padding: '12px 20px', background: 'var(--ui-raised)', color: 'var(--ui-text)', cursor: 'pointer', fontWeight: 500, fontSize: 15 }}
          >
            Quay về nhóm
          </button>
        </div>
      </CenteredRoomMessage>
    );
  }

  if (!lobbyConfirmed || !clientSessionId) {
    return (
      <PreJoinLobby
        roomId={roomId}
        roomName={room.name}
        roomSubtitle={room.description || undefined}
        workspaceSwitcher={<WorkspaceSwitcher groupId={room.group_id} roomId={room.id} disabled={isJoining} />}
        userId={currentUser.id}
        userName={currentUser.name}
        userInitial={currentUser.initials}
        userColor={currentUser.color}
        userAvatarUrl={currentUser.avatarUrl ?? undefined}
        isJoining={isJoining}
        joinError={mediaJoinError ?? actionError?.message}
        restrictionBan={isCurrentUserMember ? undefined : getBan('join_room')}
        onJoin={async (choice) => {
          if (isJoining) return;
          setMediaChoice(choice);
          setMediaJoinError(null);
          setIsJoining(true);
          try {
            // Explicit interaction is the ONLY way to take over from another
            // tab/device. React effect retries must never silently take over.
            const nextSessionId = crypto.randomUUID();
            if (USE_MOCK) {
              if (!isCurrentUserMember) await join();
              await claimMeetingSession(roomId, nextSessionId);
              setInitialToken(undefined);
            } else {
              const connected = await connectMeeting(roomId, nextSessionId);
              await join(connected.member);
              setInitialToken({ roomId, clientSessionId: nextSessionId, token: connected.token });
            }
            setOwnedMediaSession(roomId, nextSessionId);
            setClientSessionId(nextSessionId);
            setLobbyConfirmed(true);
          } catch {
            setMediaJoinError('Không thể bắt đầu phiên gọi. Vui lòng kiểm tra quyền vào phòng hoặc thử tham gia lại.');
          } finally {
            setIsJoining(false);
          }
        }}
        onBack={() => navigate(`/groups/${room.group_id}`)}
      />
    );
  }

  return (
    <MeetingProvider
      roomId={roomId}
      clientSessionId={clientSessionId}
      initialToken={initialToken}
      enabled={isCurrentUserMember}
      onTransferred={handleCallTransferred}
      initialAudioEnabled={mediaChoice.audioEnabled}
      initialVideoEnabled={mediaChoice.videoEnabled}
      audioDeviceId={mediaChoice.audioDeviceId}
      videoDeviceId={mediaChoice.videoDeviceId}
      onSessionEnded={handleMediaSessionEnded}
      onParticipantsChange={handleCallParticipantsChange}
    >
    <RoomActivitiesProvider
      roomId={room.id}
      currentUserId={currentUserId}
      enabled={isCurrentUserMember}
      isManager={permissions.canModerate}
      people={participants}
      onShowGame={showGame}
      onShowMusic={showMusic}
    >
    <RoomRecordingScene mode={activeMode === "whiteboard" ? activeBoardTab : activeMode} />
    <div className="room-workspace">
      <RoomWorkspaceHeader
        name={room.name}
        roomStatus={inRoomCount > 0 ? inRoomCount + ' người đang học' : 'Đang mở'}
        role={ROOM_RANK_LABEL[myRank]}
        elapsed={<StudyElapsedTime joinedAt={joinedAt} />}
        switcher={<WorkspaceSwitcher groupId={room.group_id} roomId={room.id} onNavigate={(path) => void leaveRoomFor(path)} />}
        sidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen(open => !open)}
        onInvite={permissions.canModerate ? () => setIsInviteModalOpen(true) : undefined}
        onPermissions={permissions.canModerate ? () => { clearActionError(); setIsWhiteboardPermissionsOpen(true); } : undefined}
        onDelete={permissions.canManageRoom ? () => setIsDeleteRoomModalOpen(true) : undefined}
      />
      <nav className="room-workspace-modebar" aria-label="Chế độ phòng học">
        <div className="room-workspace-modes">
          <button type="button" className="room-workspace-tab" aria-pressed={activeMode === 'video'}
            onClick={() => setActiveMode('video')}>
            <VideoIcon size={16} aria-hidden="true" /> Video ({participants.length})
          </button>
          <button type="button" className="room-workspace-tab" aria-pressed={activeMode === 'whiteboard'}
            onClick={() => setActiveMode('whiteboard')}>
            <Pencil size={16} aria-hidden="true" /> Bảng trắng
          </button>
          <GameModeTab active={activeMode === 'game'} onClick={showGame} className="room-workspace-tab" />
        </div>
      </nav>
      <MeetingRecordingIndicator />

      {/* Connection / error banners: visible on every screen size, never squeezed into the header. */}
      {!isOnline && (
        <div role="status" style={{display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: 'var(--ui-warning-soft)', color: 'var(--ui-warning)', fontSize: 13, zIndex: 19}}>
          <WifiOff size={16} style={{flexShrink: 0}} />
          <span>Mất kết nối mạng. Cuộc gọi sẽ tự kết nối lại khi có mạng — đừng tắt màn hình hoặc chuyển ứng dụng quá lâu.</span>
        </div>
      )}
      {actionError && !isDeleteRoomModalOpen && !isWhiteboardPermissionsOpen && (
        <div role="alert" className="room-workspace-alert">
          <span>{actionError.message}</span>
          <button type="button" onClick={clearActionError} aria-label="Ẩn thông báo"><X size={17} aria-hidden="true" /></button>
        </div>
      )}
      <InviteModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        target={{ roomId: room.id }}
        targetLabel={room.name}
      />
      {permissions.canModerate && (
        <WhiteboardPermissionsModal
          isOpen={isWhiteboardPermissionsOpen}
          members={connectedRoomMembers}
          currentUserId={currentUserId}
          myRank={myRank}
          rankOf={rankOf}
          pendingUserId={pendingRoomRoleUserId}
          error={actionError?.message ?? null}
          onClose={() => {
            setIsWhiteboardPermissionsOpen(false);
            clearActionError();
          }}
          onRoleChange={handleWhiteboardRoleChange}
          onTransferHost={handleTransferHost}
        />
      )}

      {/* Modal: Xác nhận xóa phòng học */}
      {isDeleteRoomModalOpen && (
        <DialogSurface onClose={() => { setIsDeleteRoomModalOpen(false); clearActionError(); }} dismissible={!isDeletingRoom} labelledBy="room-workspace-delete-title" tone="room" className="room-workspace-delete-dialog" style={{ borderRadius: 12, padding: isMobile ? 20 : 32, display: 'flex', flexDirection: 'column', position: 'relative', border: '1px solid var(--dialog-border)' }}>            <button
              onClick={() => { if (!isDeletingRoom) { setIsDeleteRoomModalOpen(false); clearActionError(); } }}
              disabled={isDeletingRoom}
              aria-label="Đóng xác nhận"
              style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: isDeletingRoom ? 'not-allowed' : 'pointer', color: 'var(--ui-muted)', fontSize: 18 }}
            >
              ✕
            </button>

            <h2 id="room-workspace-delete-title" style={{ fontSize: 18, fontWeight: 600, color: 'var(--ui-text)', marginBottom: 12, paddingRight: 20 }}>
              Xóa "{room.name}"?
            </h2>

            <p style={{ fontSize: 14, color: 'var(--ui-muted)', lineHeight: 1.5, marginBottom: 8 }}>
              Phòng học này sẽ không còn truy cập được nữa.
            </p>
            <p style={{ fontSize: 13, color: 'var(--ui-muted)', lineHeight: 1.5, marginBottom: 24 }}>
              Dữ liệu lịch sử (tin nhắn, thành viên, lịch sử kiểm duyệt) vẫn được lưu giữ. Thao tác này hiện chưa thể hoàn tác.
            </p>

            {actionError && (
              <div style={{ background: 'var(--ui-danger-soft)', border: '1px solid var(--ui-danger)', borderRadius: 8, padding: 12, color: 'var(--ui-danger)', fontSize: 13, marginBottom: 16 }}>
                {actionError.message}
              </div>
            )}

            <div className="room-workspace-delete-actions" style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button
                onClick={() => { if (!isDeletingRoom) { setIsDeleteRoomModalOpen(false); clearActionError(); } }}
                disabled={isDeletingRoom}
                style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: 'var(--ui-raised)', color: 'var(--ui-text)', border: 'none', fontSize: 14, fontWeight: 600, cursor: isDeletingRoom ? 'not-allowed' : 'pointer' }}
              >
                Hủy
              </button>
              <button
                onClick={handleConfirmDeleteRoom}
                disabled={isDeletingRoom}
                style={{ padding: '10px 16px', borderRadius: 6, backgroundColor: isDeletingRoom ? 'var(--ui-danger)' : '#DC2626', color: 'white', border: 'none', fontSize: 14, fontWeight: 600, cursor: isDeletingRoom ? 'not-allowed' : 'pointer' }}
              >
                {isDeletingRoom ? 'Đang xóa...' : 'Xóa phòng học'}
              </button>
            </div>
        </DialogSurface>
      )}

      {/* Main Workspace Body */}
      <main aria-label="Không gian học" className="room-workspace-body">
        
        {/* MODE A: LIVEKIT VIDEO CALL VIEW */}
        {activeMode === 'video' && (
          <div className="room-workspace-video">
            <ErrorBoundary key={room.id} fallback={<div role="alert">Không thể hiển thị video. Các điều khiển cuộc gọi vẫn khả dụng.</div>}>
            <MeetingVideoGrid
              members={members}
              currentUserId={currentUserId}
              currentUserName={currentUser.name}
              currentUserAvatarUrl={currentUser.avatarUrl}
              onRetryMembership={refetchMembers}
              rankOf={rankOf}
              onModerate={(userId, action) => moderate(userId, action)}
            />
            </ErrorBoundary>
          </div>
        )}

        {/* MODE C: BREAK GAME (Phấn Trắng) -- see src/activities, src/games/chalk */}
        {activeMode === 'game' && <div data-recording-surface="game" style={{flex:1,minWidth:0,minHeight:0,display:'flex'}}><GameStage onExit={exitGame} /></div>}

        {/* MODE B: WHITEBOARD & PRESENTATION VIEW */}
        {(activeMode === 'whiteboard' || whiteboardOpened) && (
          <div className="room-workspace-board" style={{display: activeMode === 'whiteboard' ? 'flex' : 'none'}}>
            
            <div className="room-workspace-boardbar" role="group" aria-label="Công cụ học tập">
              <button type="button" aria-pressed={activeBoardTab === 'whiteboard'} onClick={() => setActiveBoardTab('whiteboard')}>
                <Pencil size={16} aria-hidden="true" /><span>Bảng trắng chung</span>
              </button>
              <button type="button" aria-pressed={activeBoardTab === 'presentation'} onClick={() => setActiveBoardTab('presentation')}
                title={room.presentation_state?.file_name}>
                <span>{room.presentation_state?.file_name ? 'Trình chiếu · ' + room.presentation_state.file_name : 'Trình chiếu'}</span>
              </button>
            </div>
            {/* Canvas Area */}
            <div style={{flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden'}}>
              
              <div data-recording-surface="whiteboard" style={{position: 'absolute', inset: 0, display: activeBoardTab === 'whiteboard' ? 'block' : 'none'}}>
                <Suspense fallback={<FeatureLoading />}>
                <WhiteboardPanel
                  roomId={room.id}
                  initialState={room.whiteboard_state}
                  isReadonly={!permissions.canDraw}
                  editorIds={whiteboardEditorIds}
                  selfName={currentUser.name}
                />
                </Suspense>
              </div>
              {activeBoardTab === 'whiteboard' ? null : (
                <div data-recording-surface="presentation" style={{position: 'absolute', inset: 0, background: 'var(--ui-canvas)', backgroundImage: 'radial-gradient(var(--ui-border) 1px, transparent 1px)', backgroundSize: '24px 24px'}}>
                  <Suspense fallback={<FeatureLoading />}>
                  <PresentationViewer
                    roomId={room.id}
                    initialState={room.presentation_state}
                    isReadonly={!permissions.canDraw}
                  />
                  </Suspense>
                </div>
              )}

            </div>

          </div>
        )}

        {isSidebarOpen && (
          <aside id="room-workspace-sidepanel" className="room-workspace-sidepanel" aria-label="Tiện ích phòng học"
            onKeyDown={event => { if (event.key === 'Escape' && isMobile && !event.defaultPrevented) setIsSidebarOpen(false); }}>
            <div className="room-workspace-sidehead">
              <span>Tiện ích phòng học</span>
              <button type="button" className="room-workspace-icon" onClick={() => setIsSidebarOpen(false)} aria-label="Đóng thanh tiện ích">
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <MusicMiniBar onOpen={showMusic} />
            <nav className="room-workspace-sidetabs" aria-label="Mục tiện ích">
              <button type="button" className="room-workspace-tab" aria-pressed={activeSidebarTab === 'tasks'} onClick={() => setActiveSidebarTab('tasks')}>
                <Sparkles size={15} aria-hidden="true" /> Nhiệm vụ
              </button>
              <button type="button" className="room-workspace-tab" aria-pressed={activeSidebarTab === 'chat'} onClick={() => setActiveSidebarTab('chat')}>
                <MessageSquare size={15} aria-hidden="true" /> Trò chuyện
              </button>
              <MusicTabButton active={activeSidebarTab === 'music'} onClick={() => setActiveSidebarTab('music')} className="room-workspace-tab" />
            </nav>
            {activeSidebarTab === 'music' && <MusicSidebarPanel onClosed={closeMusicTab} />}

            {activeSidebarTab === 'tasks' && (
              <SessionTasksPanel
                roomId={room?.id ?? null}
                currentUserId={currentUserId}
                participants={participants}
                canEdit={isCurrentUserMember}
              />
            )}

            {/* TAB CONTENT: CHAT */}
            {activeSidebarTab === 'chat' && (
              <div className="room-workspace-chat">
                
                {/* Messages List */}
                <div className="room-workspace-chat-log">
                  {isMessagesLoading ? (
                    <div style={{display: 'flex', justifyContent: 'center', margin: '32px 0', color: 'var(--ui-muted)', fontSize: 13}}>
                      Đang tải tin nhắn...
                    </div>
                  ) : messagesError ? (
                    <div style={{margin: '16px 0', padding: '12px 14px', background: 'var(--ui-danger-soft)', border: '1px solid var(--ui-danger)', borderRadius: 8, color: 'var(--ui-danger)', fontSize: 12.5}}>
                      {messagesError.message}
                    </div>
                  ) : messages.length === 0 ? (
                    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '32px 0', color: 'var(--ui-muted)', fontSize: 13, textAlign: 'center', gap: 4}}>
                      <div>Chưa có tin nhắn nào trong phòng học này.</div>
                      <div>Hãy là người đầu tiên nói lời chào!</div>
                    </div>
                  ) : (
                    // Keyed by conversation so a crash here (and the boundary it trips) resets
                    // on room/conversation change instead of showing the fallback forever -- and
                    // so it can never take the sibling LiveKit meeting tree down with it (see
                    // ErrorBoundary.tsx).
                    <ErrorBoundary
                      key={room?.conversation_id ?? 'none'}
                      fallback={
                        <div style={{margin: '16px 0', padding: '12px 14px', background: 'var(--ui-danger-soft)', border: '1px solid var(--ui-danger)', borderRadius: 8, color: 'var(--ui-danger)', fontSize: 12.5}}>
                          Không thể hiển thị tin nhắn trong phòng học này.
                        </div>
                      }
                    >
                      {messages.map((m) => {
                        const display = senderDisplay(m);
                        return (
                          <div key={m.id} style={{display: 'flex', gap: 10, flexDirection: display.isSelf ? 'row-reverse' : 'row'}}>
                            <FramedAvatar userId={m.sender_id} size={32} initials={display.initial} color={display.color}
                              avatarUrl={display.avatarUrl} frame={display.frame} />
                            <div style={{maxWidth: '75%', display: 'flex', flexDirection: 'column', alignItems: display.isSelf ? 'flex-end' : 'flex-start'}}>
                              <div style={{display: 'flex', gap: '2px 6px', alignItems: 'baseline', flexWrap: 'wrap', overflowWrap: 'anywhere', justifyContent: display.isSelf ? 'flex-end' : 'flex-start', marginBottom: 4}}>
                                <span style={{color: 'var(--room-muted)', fontSize: 11, fontWeight: '600'}}>{display.name}</span>
                                <ConversationTimestamp value={m.created_at} />
                              </div>
                              <div style={{
                                padding: '10px 14px',
                                borderRadius: display.isSelf ? '14px 2px 14px 14px' : '2px 14px 14px 14px',
                                background: display.isSelf ? 'var(--ui-accent-soft)' : 'var(--ui-raised)',
                                color: display.isSelf ? 'var(--ui-accent-ink)' : 'var(--ui-text)',
                                fontSize: 13,
                                lineHeight: '1.4',
                                wordBreak: 'break-word'
                              }}>
                                {m.content && <div style={{marginBottom: m.attachment_path ? 6 : 0}}>{m.content}</div>}
                                {m.attachment_path && <MessageAttachmentImage messageId={m.id} initialUrl={m.attachment_url} />}
                              </div>
                              <MessageReactions
                                reactions={m.reactions}
                                isSelf={display.isSelf}
                                onSelect={(emoji) => handleReactionSelect(m, emoji)}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </ErrorBoundary>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Chat Input */}
                <div className="room-workspace-chat-compose">
                  {messageBan && <RestrictionBanner ban={messageBan} actionLabel="nhắn tin" />}
                  {(sendMessageError || imageAttachment.uploadError || imageAttachment.pickError) && (
                    <div style={{padding: '8px 12px', background: 'var(--ui-danger-soft)', border: '1px solid var(--ui-danger)', borderRadius: 8, color: 'var(--ui-danger)', fontSize: 12}}>
                      {sendMessageError?.message || imageAttachment.uploadError?.message || imageAttachment.pickError}
                    </div>
                  )}
                  {imageAttachment.previewUrl && (
                    <SelectedImagePreview
                      previewUrl={imageAttachment.previewUrl}
                      onRemove={imageAttachment.clearImage}
                      disabled={isSendingMessage || imageAttachment.isUploading}
                    />
                  )}
                  <div style={{display: 'flex', gap: 8, alignItems: 'center'}}>
                    <input
                      type="file"
                      accept={ALLOWED_IMAGE_ACCEPT}
                      ref={chatImageInputRef}
                      onChange={handleChatImageSelected}
                      style={{display: 'none'}}
                    />
                    <button
                      type="button"
                      onClick={() => chatImageInputRef.current?.click()}
                      disabled={!room?.conversation_id || isSendingMessage || !!messageBan}
                      aria-label="Đính kèm ảnh"
                      style={{background: 'var(--ui-raised)', border: '1px solid var(--ui-border-strong)', color: 'var(--ui-text)', padding: 10, borderRadius: 8, display: 'flex', cursor: !room?.conversation_id || isSendingMessage || messageBan ? 'default' : 'pointer', opacity: !room?.conversation_id || isSendingMessage || messageBan ? 0.6 : 1}}
                    >
                      <ImageIcon size={16} />
                    </button>
                    <input
                      type="text"
                      placeholder={messageBan ? 'Bạn đang bị hạn chế nhắn tin...' : 'Nhập tin nhắn vào phòng học...'}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && handleSendMessage()}
                      disabled={!room?.conversation_id || isSendingMessage || !!messageBan}
                      // 16px on phones: iOS Safari zooms the whole page into any smaller input.
                      className="room-workspace-chat-input"
                      style={{flex: 1, minWidth: 0, padding: '10px 14px', borderRadius: 8, fontSize: isMobile ? 16 : 13, opacity: !room?.conversation_id || isSendingMessage || messageBan ? 0.6 : 1}}
                    />
                    <button
                      type="button"
                      aria-label="Gửi tin nhắn"
                      onClick={handleSendMessage}
                      disabled={(!chatInput.trim() && !imageAttachment.hasImage) || !room?.conversation_id || isSendingMessage || imageAttachment.isUploading || !!messageBan}
                      style={{background: '#2563EB', border: 'none', color: 'white', padding: 10, borderRadius: 8, cursor: ((!chatInput.trim() && !imageAttachment.hasImage) || !room?.conversation_id || isSendingMessage || imageAttachment.isUploading || messageBan) ? 'default' : 'pointer', opacity: ((!chatInput.trim() && !imageAttachment.hasImage) || !room?.conversation_id || isSendingMessage || imageAttachment.isUploading || messageBan) ? 0.6 : 1}}
                    >
                      <Send size={16} />
                    </button>
                  </div>
                </div>
              </div>
            )}

          </aside>
        )}
      </main>

      <footer aria-label="Thanh công cụ phòng học" className="meeting-dock" style={{ flexShrink: 0 }}>
        <div className="meeting-toolbar">
          <div className="meeting-tool-group" role="group" aria-label="Thiết bị và trình chiếu">
            <MeetingControls disabled={false} />
          </div>
          <div className="meeting-tool-group" role="group" aria-label="Phụ đề và ghi hình">
            <MeetingCaptions roomId={room.id} clientSessionId={clientSessionId} members={members} />
            <InCallArchiveButton roomId={room.id} clientSessionId={clientSessionId} canManage={permissions.canManageRoom} />
          </div>
          <div className="meeting-tool-group" role="group" aria-label="Tương tác">
            <button type="button" onClick={handleToggleHand} className="meeting-tool"
              data-tone={currentUserHandRaised ? 'raised' : undefined}
              aria-pressed={currentUserHandRaised} aria-label={currentUserHandRaised ? 'Hạ tay' : 'Giơ tay phát biểu'}
              title={currentUserHandRaised ? 'Hạ tay' : 'Giơ tay phát biểu'}>
              <Hand size={21} aria-hidden="true" />
              <span>{currentUserHandRaised ? 'Hạ tay' : 'Giơ tay'}</span>
            </button>
            <ActivitiesButton disabled={!isCurrentUserMember} />
          </div>
          <button type="button" onClick={handleLeaveRoom} className="meeting-tool meeting-tool-leave"
            data-tone="leave" aria-label="Thoát phòng học" title="Thoát phòng học">
            <PhoneOff size={21} aria-hidden="true" /><span>Rời phòng</span>
          </button>
        </div>
      </footer>

    </div>
    </RoomActivitiesProvider>
    </MeetingProvider>
  );
}
