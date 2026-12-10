import { apiClient } from './apiClient';
import type { GroupMember } from './group.types';
import type {
  ModerationAction,
  PresentationState,
  RoomModerationAction,
  StudyRoom,
  StudyRoomCreate,
  StudyRoomMember,
  StudyRoomMemberRole,
  StudyRoomSession,
} from './studyRoom.types';

export function getStudyRoom(roomId: string): Promise<StudyRoom> {
  return apiClient.get<StudyRoom>(`/study-rooms/${roomId}`);
}

/** Used by StudyGroupDetail.tsx to link to real room ids instead of mock ones. */
export function listStudyRoomsByGroup(groupId: string): Promise<StudyRoom[]> {
  return apiClient.get<StudyRoom[]>(`/study-rooms/?group_id=${groupId}`);
}

/**
 * Host is always the authenticated caller, derived server-side (see
 * study_room_router.create_room) -- StudyRoomCreate has no host_id field to send. The
 * backend also requires the caller to be an active owner or moderator of `data.group_id`
 * (is_group_manager) -- a plain member gets 403.
 */
export function createStudyRoom(data: StudyRoomCreate): Promise<StudyRoom> {
  return apiClient.post<StudyRoom>('/study-rooms/', data);
}

/** Caller is always derived from the bearer token on the backend; no user id is ever sent. */
/** Backend-owned state of the caller, independent of the UI roster. */
export function getStudyRoomSession(roomId: string): Promise<StudyRoomSession> {
  return apiClient.get<StudyRoomSession>(`/study-rooms/${roomId}/session`);
}

export interface RoomSnapshot {
  members: StudyRoomMember[];
  session: StudyRoomSession;
  group_members: GroupMember[];
}

export function getRoomSnapshot(roomId: string): Promise<RoomSnapshot> {
  return apiClient.get<RoomSnapshot>('/study-rooms/' + roomId + '/snapshot');
}

export function joinStudyRoom(roomId: string): Promise<StudyRoomMember> {
  return apiClient.post<StudyRoomMember>(`/study-rooms/${roomId}/join`);
}

/** Backend derives the leaving member from the bearer token — this can only leave the caller's own membership. */
export function leaveStudyRoom(roomId: string, joinedAt?: string, clientSessionId?: string | null): Promise<StudyRoomMember> {
  // Explicit leave of a known join generation is atomic at the database boundary.
  // The server must never evict LiveKit when that generation was superseded.
  const generation = joinedAt
    ? `?expected_joined_at=${encodeURIComponent(joinedAt)}&disconnect_livekit=true${clientSessionId ? `&client_session_id=${encodeURIComponent(clientSessionId)}` : ''}`
    : '';
  return apiClient.post<StudyRoomMember>(`/study-rooms/${roomId}/leave${generation}`);
}

/**
 * Fire-and-forget variant of `leaveStudyRoom` for page-unload cleanup (see
 * `useStudyRoom`'s `pagehide`/unmount handling) — closing the tab, reloading, or navigating
 * away doesn't guarantee an ordinary `await`ed request completes, so this uses `fetch`'s
 * `keepalive` option to give the request a chance to finish after the page starts
 * unloading. The backend leave endpoint is idempotent (safe to call even if the caller
 * already left), and the caller can't observe the outcome anyway since the page is on its
 * way out — errors are deliberately swallowed.
 */
export function leaveStudyRoomOnUnload(roomId: string, joinedAt: string, clientSessionId: string): void {
  // Version the request by membership join time: a delayed unload must never revoke
  // a new login's session. The server also skips LiveKit eviction for this path.
  apiClient.post<StudyRoomMember>(
    `/study-rooms/${roomId}/leave?expected_joined_at=${encodeURIComponent(joinedAt)}&client_session_id=${encodeURIComponent(clientSessionId)}`,
    undefined,
    { keepalive: true },
  ).catch(() => {});
}

export function updateWhiteboardState(roomId: string, state: Record<string, any>): Promise<StudyRoom> {
  return apiClient.put<StudyRoom>(`/study-rooms/${roomId}/whiteboard`, state);
}

/** `state: null` clears the shared deck. Host/moderator only -- enforced server-side
 * (can_edit_whiteboard), same authority as the whiteboard. */
export function updatePresentationState(roomId: string, state: PresentationState | null): Promise<StudyRoom> {
  return apiClient.put<StudyRoom>(`/study-rooms/${roomId}/presentation`, state);
}

export function listStudyRoomMembers(roomId: string, activeOnly: boolean): Promise<StudyRoomMember[]> {
  return apiClient.get<StudyRoomMember[]>(`/study-rooms/${roomId}/members?active_only=${activeOnly}`);
}

/** Actual people connected to the LiveKit call. Never equate this with
 * /members?active_only=true (DB membership without an explicit leave). */
export function listStudyRoomPresence(roomId: string): Promise<StudyRoomMember[]> {
  return apiClient.get<StudyRoomMember[]>(`/study-rooms/${roomId}/presence`);
}

export function listStudyRoomModeration(roomId: string): Promise<RoomModerationAction[]> {
  return apiClient.get<RoomModerationAction[]>(`/study-rooms/${roomId}/moderation`);
}

/**
 * `room_id`/`moderator_id` are required fields on the backend's RoomModerationActionCreate DTO,
 * but the server always overwrites both with the path room id and the authenticated caller's id
 * (see study_room_router.log_moderation) — the values sent here are never trusted as identity.
 */
export function logStudyRoomModeration(
  roomId: string,
  currentUserId: string,
  targetUserId: string,
  action: ModerationAction,
  reason?: string
): Promise<RoomModerationAction> {
  return apiClient.post<RoomModerationAction>(`/study-rooms/${roomId}/moderation`, {
    room_id: roomId,
    moderator_id: currentUserId,
    target_user_id: targetUserId,
    action,
    reason: reason ?? null,
  });
}

/** Host, or an active group owner/moderator of the room's group -- enforced server-side.
 * Soft delete: the StudyRoom row, its Conversation, all historical Messages, members, and
 * moderation history remain in the database (see
 * docs/db/migrations/010_soft_delete_study_rooms.sql); it only becomes inaccessible. Acting
 * identity (deleted_by) is always derived from the bearer token, never sent by the client. */
export function deleteStudyRoom(roomId: string): Promise<void> {
  return apiClient.delete<void>(`/study-rooms/${roomId}`);
}

/** Grant ('editor') or revoke ('participant') drawing rights. Backend requires the caller to
 * strictly outrank the target -- see lib/roomPermissions.ts. */
export function updateStudyRoomMemberRole(
  roomId: string,
  userId: string,
  role: Exclude<StudyRoomMemberRole, 'host'>
): Promise<StudyRoomMember> {
  return apiClient.put<StudyRoomMember>(
    `/study-rooms/${roomId}/members/${userId}/role?role=${encodeURIComponent(role)}`
  );
}

/** Hand the room's single host role to someone currently inside the room (owner or current
 * host only). The previous host becomes a participant. */
export function transferStudyRoomHost(roomId: string, userId: string): Promise<StudyRoomMember> {
  return apiClient.post<StudyRoomMember>(`/study-rooms/${roomId}/host`, { user_id: userId });
}
