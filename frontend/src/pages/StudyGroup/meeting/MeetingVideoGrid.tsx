import { useEffect, useMemo, useState } from 'react';
import { FramedAvatar } from '../../../components/ui/FramedAvatar';
import type { ReactNode } from 'react';
import { Track } from 'livekit-client';
import { isTrackReference, useParticipants, useTracks, VideoTrack } from '@livekit/components-react';
import type { TrackReference } from '@livekit/components-react';
import { AlertTriangle, Loader2, Mic, MicOff, ScreenShare, Video, VideoOff, MoreVertical, UserX, Users } from 'lucide-react';
import type { StudyRoomMember } from '../../../lib/studyRoom.types';
import { getAvatarColor, getAvatarInitials } from '../../../utils/avatarUtils';
import { getDisplayName } from '../../../utils/userDisplay';
import { useMeetingContext } from './MeetingContext';
import './meeting-video-grid.css';
import { canActOn, RoomRank } from '../../../lib/roomPermissions';

interface MeetingStatusMessageProps {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  pending?: boolean;
  tone?: 'default' | 'error';
  action?: { label: string; onClick: () => void };
}

function MeetingStatusMessage({ icon, title, subtitle, pending = false, tone = 'default', action }: MeetingStatusMessageProps) {
  return (
    <div className="call-stage call-stage--status" data-tone={tone}>
      <div className="call-stage-status" role={tone === 'error' ? 'alert' : 'status'} aria-busy={pending || undefined}>
        <div className="call-stage-status-icon" aria-hidden="true">{icon}</div>
        <div className="call-stage-eyebrow">CUỘC GỌI NHÓM</div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
        {pending && <div className="call-stage-processing" aria-hidden="true"><span /></div>}
        {action && <button type="button" onClick={action.onClick} className="call-stage-status-action">{action.label}</button>}
      </div>
    </div>
  );
}

interface MeetingVideoGridProps {
  members: StudyRoomMember[];
  currentUserId: string | null;
  currentUserName: string;
  currentUserAvatarUrl?: string | null;
  /** Set when the meeting is known to be unavailable without asking the backend (room ended) --
   * a UX shortcut only; the backend still independently rejects the token request either way. */
  unavailableReason?: string;
  onRetryMembership?: () => void;
  /** UI permission hints; the API re-verifies rank and current room membership. */
  rankOf?: (userId: string) => RoomRank;
  onModerate?: (userId: string, action: 'mute' | 'kick') => Promise<void>;
}

export function MeetingVideoGrid({ members, currentUserId, currentUserName, currentUserAvatarUrl, unavailableReason, onRetryMembership, rankOf, onModerate }: MeetingVideoGridProps) {
  const { status, error, retry, connected, liveKitError, transferred } = useMeetingContext();

  if (transferred) {
    return <MeetingStatusMessage
      icon={<AlertTriangle size={32} color="#FBBF24" />}
      title="Cuộc gọi đã chuyển sang tab hoặc thiết bị khác"
      subtitle="Phiên này đã kết thúc. Bạn có thể quay về nhóm và chủ động tham gia lại nếu muốn chuyển cuộc gọi về đây."
    />;
  }

  if (unavailableReason) {
    return <MeetingStatusMessage icon={<VideoOff size={32} />} title={unavailableReason} />;
  }

  if (status === 'idle') {
    return <MeetingStatusMessage
      icon={<AlertTriangle size={32} color="#FBBF24" />}
      title="Chưa thể bắt đầu cuộc gọi"
      subtitle="Chưa xác nhận được bạn đang tham gia phòng học. Hãy kiểm tra lại tư cách thành viên."
      action={onRetryMembership ? { label: 'Kiểm tra lại', onClick: onRetryMembership } : undefined}
    />;
  }

  if (status === 'loading') {
    return <MeetingStatusMessage icon={<Loader2 size={28} className="call-stage-spinner" />} title="Đang xin quyền kết nối cuộc gọi..." subtitle="Đang xác nhận quyền tham gia phòng học của bạn." pending />;
  }

  if (status === 'error') {
    return (
      <MeetingStatusMessage
        icon={<AlertTriangle size={32} color="#F87171" />}
        title="Không thể kết nối cuộc gọi"
        subtitle={error?.message || 'Hãy kiểm tra kết nối mạng rồi thử tham gia lại.'}
        tone="error"
        action={{ label: 'Thử lại', onClick: retry }}
      />
    );
  }

  if (liveKitError) {
    return (
      <MeetingStatusMessage
        icon={<AlertTriangle size={32} color="#F87171" />}
        title="Không thể kết nối máy chủ video"
        subtitle={liveKitError.message || 'Hãy kiểm tra kết nối mạng rồi thử tham gia lại.'}
        tone="error"
        action={{ label: 'Kết nối lại', onClick: retry }}
      />
    );
  }

  if (!connected) {
    return <MeetingStatusMessage icon={<Loader2 size={28} className="call-stage-spinner" />} title="Đang thiết lập kết nối..." subtitle="Đang kết nối âm thanh và video với phòng học." pending />;
  }

  return (
    <ConnectedGrid
      members={members}
      currentUserId={currentUserId}
      currentUserName={currentUserName}
      currentUserAvatarUrl={currentUserAvatarUrl}
      rankOf={rankOf}
      onModerate={onModerate}
    />
  );
}

function ConnectedGrid({ members, currentUserId, currentUserName, currentUserAvatarUrl, rankOf, onModerate }: Omit<MeetingVideoGridProps, 'unavailableReason'>) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmKick, setConfirmKick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [moderationError, setModerationError] = useState<string | null>(null);
  const [moderationNotice, setModerationNotice] = useState<string | null>(null);
  const participants = useParticipants();
  const cameraTrackRefs = useTracks([Track.Source.Camera], { onlySubscribed: false });
  // Screen-share tracks are identified via LiveKit's own `Track.Source.ScreenShare`, never by
  // guessing from track/participant shape -- a participant can have both a camera track and a
  // screen-share track published at the same time, and this keeps the two from colliding.
  const screenShareTrackRefs = useTracks([Track.Source.ScreenShare], { onlySubscribed: false });

  const cameraTrackByIdentity = useMemo(() => {
    const map = new Map<string, TrackReference>();
    for (const trackRef of cameraTrackRefs) {
      if (isTrackReference(trackRef)) map.set(trackRef.participant.identity, trackRef);
    }
    return map;
  }, [cameraTrackRefs]);

  const activeScreenShares = useMemo(
    () => screenShareTrackRefs.filter((trackRef): trackRef is TrackReference => isTrackReference(trackRef) && !trackRef.publication.isMuted),
    [screenShareTrackRefs]
  );

  const memberByUserId = useMemo(() => new Map(members.map((m) => [m.user_id, m])), [members]);
  const participantByIdentity = useMemo(() => new Map(participants.map((p) => [p.identity, p])), [participants]);
  const selectedParticipant = selectedId ? participantByIdentity.get(selectedId) : null;
  const selectedMember = selectedId ? memberByUserId.get(selectedId) : null;
  const canModerateSelected = !!selectedMember && !selectedMember.left_at && !!selectedId && selectedId !== currentUserId && !!rankOf && !!currentUserId && canActOn(rankOf(currentUserId), rankOf(selectedId));
  useEffect(() => {
    if (!selectedId || busy) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setSelectedId(null); setConfirmKick(false); }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [selectedId, busy]);
  useEffect(() => {
    if (selectedId && (!selectedParticipant || !canModerateSelected) && !busy) {
      setSelectedId(null);
      setConfirmKick(false);
    }
  }, [selectedId, selectedParticipant, canModerateSelected, busy]);

  const runModeration = async (action: 'mute' | 'kick') => {
    if (!selectedId || !canModerateSelected || !onModerate || busy) return;
    setBusy(true);
    setModerationError(null);
    try {
      await onModerate(selectedId, action);
      setModerationNotice(action === 'kick' ? 'Đã mời thành viên rời khỏi cuộc gọi.' : 'Đã gửi lệnh tắt micro.');
      setSelectedId(null);
      setConfirmKick(false);
    } catch (error) {
      setModerationError(error instanceof Error ? error.message : 'Không thể thực hiện thao tác. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };
  const nameForIdentity = (identity: string) => {
    if (identity === currentUserId) return `${currentUserName} (Bạn)`;
    const member = memberByUserId.get(identity);
    if (member) return getDisplayName(member.user);
    return participantByIdentity.get(identity)?.name || 'Người dùng';
  };

  if (participants.length === 0) {
    return <MeetingStatusMessage icon={<Loader2 size={28} className="call-stage-spinner" />} title="Đang tham gia cuộc gọi..." subtitle="Kết nối đã sẵn sàng. Đang đồng bộ người tham gia." pending />;
  }

  return (
    <section className="call-stage call-stage--connected" aria-label="Sân khấu cuộc gọi">
      <header className="call-stage-header">
        <h2><Video size={16} aria-hidden="true" /> Cuộc gọi nhóm</h2>
        <div className="call-stage-presence">
          <span className="call-stage-connected-label"><i aria-hidden="true" /> Đã kết nối</span>
          <span><Users size={14} aria-hidden="true" /> {participants.length} người</span>
        </div>
      </header>
      {activeScreenShares.length > 0 && (
        <div className="call-stage-shares" data-multiple={activeScreenShares.length > 1 || undefined}>
          {activeScreenShares.map((trackRef) => (
            <div
              key={trackRef.publication.trackSid}
              className="call-stage-share"
            >
              <VideoTrack trackRef={trackRef} className="call-stage-media" />
              <div className="call-stage-share-badge">
                <ScreenShare size={14} aria-hidden="true" />
                <span>{nameForIdentity(trackRef.participant.identity)} đang chia sẻ màn hình</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="call-stage-grid"
        data-grid={participants.length === 1 ? 'solo' : participants.length > 4 ? 'crowd' : 'group'}
        data-share-open={activeScreenShares.length > 0 || undefined}
      >
      {participants.map((p) => {
        const isSelf = p.identity === currentUserId;
        const member = memberByUserId.get(p.identity);
        // Prefer the real Study Room member's profile (fresh, from the members API) over
        // the LiveKit-embedded `p.name` (only set once, at token creation -- see
        // study_room_router.create_meeting_token); `p.name` is a fallback for the rare case
        // where this participant isn't in our current members list (e.g. a race between
        // joining the call and the member roster refreshing), never a raw UUID fragment.
        const name = isSelf
          ? `${currentUserName} (Bạn)`
          : member
            ? getDisplayName(member.user)
            : p.name || 'Người dùng';
        const initial = getAvatarInitials(name);
        const color = getAvatarColor(name);
        const avatarUrl = isSelf ? currentUserAvatarUrl ?? null : member?.user.avatar_url ?? null;
        const cameraTrackRef = cameraTrackByIdentity.get(p.identity);
        const isCameraOn = !!cameraTrackRef && !cameraTrackRef.publication.isMuted;
        const isMicOn = p.isMicrophoneEnabled;
        const isHost = member?.role === 'host';
        const showModeration = !isSelf && !!member && !member.left_at && !!onModerate && !!rankOf && !!currentUserId && canActOn(rankOf(currentUserId), rankOf(p.identity));

        return (
          <div
            key={p.identity}
            className="call-stage-tile"
            data-speaking={p.isSpeaking || undefined}
            data-camera={isCameraOn ? 'on' : 'off'}
          >
            {isCameraOn && cameraTrackRef ? (
              <VideoTrack
                trackRef={cameraTrackRef}
                className={isSelf ? 'call-stage-media call-stage-media--mirrored' : 'call-stage-media'}
              />
            ) : (
              <div className="call-stage-avatar">
                <FramedAvatar userId={p.identity} size={64} initials={initial} color={color} avatarUrl={avatarUrl} frame={member?.user.avatar_frame ?? null} alt={name} />
              </div>
            )}

            {!isCameraOn && <span className="call-stage-camera-off" title="Camera đang tắt" aria-label="Camera đang tắt" role="img"><VideoOff size={14} aria-hidden="true" /></span>}
            <div className="call-stage-name">
              <span className="call-stage-name-text" title={name}>{name}</span>
              {isHost && <span className="call-stage-host" title="Chủ phòng">HOST</span>}
            </div>

            <div className="call-stage-tile-actions">
              <span className="call-stage-tile-mic" data-enabled={isMicOn || undefined} title={isMicOn ? 'Micro đang bật' : 'Micro đang tắt'} aria-label={isMicOn ? 'Micro đang bật' : 'Micro đang tắt'} role="img">
                {isMicOn ? <Mic size={15} aria-hidden="true" /> : <MicOff size={15} aria-hidden="true" />}
              </span>
              {showModeration && (
                <button type="button" aria-label={`Điều hành ${name}`} title={`Điều hành ${name}`}
                  onClick={() => { setSelectedId(p.identity); setConfirmKick(false); setModerationError(null); setModerationNotice(null); }}
                  className="call-stage-tile-menu">
                  <MoreVertical size={17} />
                </button>
              )}
            </div>
          </div>
        );
      })}
      </div>
      {participants.length === 1 && participants[0].identity === currentUserId && (
        <div className="call-stage-solo-note"><Users size={16} aria-hidden="true" /><span>Bạn đang ở trong phòng. Khi bạn học vào, họ sẽ hiện ở đây.</span></div>
      )}
      {moderationNotice && (
        <div role="status" style={{ color: '#BBF7D0', fontSize: 13, padding: 8 }}>
          {moderationNotice}
          <button type="button" onClick={() => setModerationNotice(null)} aria-label="Đóng thông báo" style={{ marginLeft: 12, color: 'white', background: 'none', border: 0, cursor: 'pointer' }}>×</button>
        </div>
      )}
      {selectedParticipant && canModerateSelected && (
        <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setSelectedId(null); }}
          style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(2, 6, 23, 0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-label="Điều hành thành viên" style={{ width: '100%', maxWidth: 380, background: '#1E293B', color: 'white', border: '1px solid #475569', padding: 20, borderRadius: 14, boxShadow: '0 16px 45px #020617' }}>
            <div style={{ fontWeight: 700, marginBottom: 8, fontSize: 16 }}>
              {confirmKick ? 'Xác nhận mời ra khỏi phòng' : 'Điều hành thành viên'}
            </div>
            <p style={{ color: '#CBD5E1', fontSize: 14, margin: '0 0 16px' }}>
              {nameForIdentity(selectedParticipant.identity)}
              {confirmKick ? ' sẽ bị ngắt khỏi cuộc gọi ngay lập tức.' : ' — thao tác chỉ áp dụng trong phòng học hiện tại.'}
            </p>
            {moderationError && <p role="alert" style={{ color: '#FCA5A5', fontSize: 13 }}>{moderationError}</p>}
            {confirmKick ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" disabled={busy} onClick={() => setConfirmKick(false)} style={moderationButtonStyle}>Quay lại</button>
                <button type="button" disabled={busy} onClick={() => void runModeration('kick')} style={{ ...moderationButtonStyle, background: '#B91C1C' }}>{busy ? 'Đang xử lý…' : 'Mời ra khỏi phòng'}</button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <button type="button" disabled={busy || !selectedParticipant.isMicrophoneEnabled} onClick={() => void runModeration('mute')} style={{ ...moderationButtonStyle, opacity: selectedParticipant.isMicrophoneEnabled ? 1 : 0.55 }}>
                  <MicOff size={16} /> {selectedParticipant.isMicrophoneEnabled ? 'Tắt micro của thành viên' : 'Micro đang tắt'}
                </button>
                <button type="button" disabled={busy} onClick={() => setConfirmKick(true)} style={{ ...moderationButtonStyle, background: '#7F1D1D' }}><UserX size={16} /> Mời ra khỏi phòng</button>
                <button type="button" disabled={busy} onClick={() => setSelectedId(null)} style={{ ...moderationButtonStyle, background: 'transparent' }}>Đóng</button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const moderationButtonStyle = { display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, borderRadius: 8, border: '1px solid #475569', background: '#334155', color: 'white', padding: '11px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' } as const;
