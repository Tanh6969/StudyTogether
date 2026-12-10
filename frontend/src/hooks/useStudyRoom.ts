import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './useAuth';
import { USE_MOCK } from '../mocks/config';
import { useStudyRoomMembersRealtime } from './useStudyRoomMembersRealtime';
import { useRoomModerationRealtime } from './useRoomModerationRealtime';
import { ApiError } from '../lib/apiClient';
import { getOwnedMediaSession } from '../lib/meetingOwnerState';
import { listGroupMembers } from '../lib/group.api';
import type { GroupMember } from '../lib/group.types';
import { RoomRank, roomPermissionsFor, roomRankOf } from '../lib/roomPermissions';
import {
  deleteStudyRoom,
  getStudyRoom,
  getStudyRoomSession,
  getRoomSnapshot,
  joinStudyRoom,
  leaveStudyRoom,
  leaveStudyRoomOnUnload,
  listStudyRoomMembers,
  listStudyRoomModeration,
  logStudyRoomModeration,
  transferStudyRoomHost,
  updateStudyRoomMemberRole,
} from '../lib/studyRoom.api';
import type {
  ModerationAction,
  RoomModerationAction,
  StudyRoom,
  StudyRoomMember,
  StudyRoomMemberRole,
} from '../lib/studyRoom.types';

export interface StudyRoomError {
  status: number | null;
  message: string;
}

function toStudyRoomError(err: unknown): StudyRoomError {
  if (err instanceof ApiError) {
    return { status: err.status, message: err.message };
  }
  return { status: null, message: err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.' };
}

/** Derives, per user, the outcome of the most recent action in `pair` from the (newest-first) moderation log. */
function latestActionUserSet(
  actions: RoomModerationAction[],
  pair: [ModerationAction, ModerationAction]
): Set<string> {
  const [onAction] = pair;
  const seen = new Set<string>();
  const on = new Set<string>();
  for (const action of actions) {
    if (action.action !== pair[0] && action.action !== pair[1]) continue;
    if (seen.has(action.target_user_id)) continue;
    seen.add(action.target_user_id);
    if (action.action === onAction) on.add(action.target_user_id);
  }
  return on;
}

export function useStudyRoom(roomId: string | undefined) {
  const { user, isLoggedIn } = useAuth();
  const currentUserId = user?.id ?? null;

  const [room, setRoom] = useState<StudyRoom | null>(null);
  const [members, setMembers] = useState<StudyRoomMember[]>([]);
  const [sessionMember, setSessionMember] = useState<StudyRoomMember | null>(null);
  const [sessionResolved, setSessionResolved] = useState(false);
  const [sessionError, setSessionError] = useState<StudyRoomError | null>(null);
  const [moderationActions, setModerationActions] = useState<RoomModerationAction[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [roomError, setRoomError] = useState<StudyRoomError | null>(null);
  const [membersError, setMembersError] = useState<StudyRoomError | null>(null);
  const [actionError, setActionError] = useState<StudyRoomError | null>(null);
  // All member-list refresh paths share one revision, so a slow old response cannot
  // overwrite the result of a newer refresh or a successful join/leave.
  const roomRequestRevision = useRef(0);
  const memberRequestRevision = useRef(0);
  const sessionRequestRevision = useRef(0);
  const moderationRequestRevision = useRef(0);
  const groupRequestRevision = useRef(0);

  const loadRoom = useCallback(async () => {
    const revision = ++roomRequestRevision.current;
    if (!roomId) {
      setRoom(null);
      setRoomError({ status: null, message: 'Thiếu mã phòng học.' });
      setLoading(false);
      return;
    }
    setLoading(true);
    setRoomError(null);
    try {
      const data = await getStudyRoom(roomId);
      if (revision === roomRequestRevision.current) setRoom(data);
    } catch (err) {
      if (revision === roomRequestRevision.current) {
        setRoom(null);
        setRoomError(toStudyRoomError(err));
      }
    } finally {
      if (revision === roomRequestRevision.current) setLoading(false);
    }
  }, [roomId]);

  // Refresh metadata without unmounting an active LiveKit connection. A temporary
  // network error is not evidence that a previously loaded room has disappeared.
  const refreshRoom = useCallback(async () => {
    if (!roomId) return;
    const revision = ++roomRequestRevision.current;
    try {
      const data = await getStudyRoom(roomId);
      if (revision !== roomRequestRevision.current) return;
      setRoom(data);
      setRoomError(null);
    } catch (err) {
      if (revision !== roomRequestRevision.current) return;
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        setRoomError(toStudyRoomError(err));
        setRoom(null);
      } else {
        console.warn('[StudyRoom] Background refresh failed; retaining active call', err);
      }
    }
  }, [roomId]);

  // The current user's authority is not inferred from the roster: a roster GET
  // may fail or be stale while the authenticated user has an active session.
  const loadSession = useCallback(async () => {
    if (!roomId || !isLoggedIn) return;
    const revision = ++sessionRequestRevision.current;
    try {
      const snapshot = await getStudyRoomSession(roomId);
      if (revision !== sessionRequestRevision.current) return;
      setSessionMember(snapshot.member);
      setSessionResolved(true);
      setSessionError(null);
    } catch (err) {
      if (revision !== sessionRequestRevision.current) return;
      if (err instanceof ApiError && [401, 403, 404].includes(err.status)) {
        setSessionMember(null);
        setSessionResolved(true);
      }
      // Transient session-read failures preserve a last confirmed join. The
      // LiveKit token endpoint still independently checks server permissions.
      setSessionError(toStudyRoomError(err));
    }
  }, [roomId, isLoggedIn]);

  const loadMembers = useCallback(async () => {
    if (!roomId || !isLoggedIn) return;
    const revision = ++memberRequestRevision.current;
    try {
      const data = await listStudyRoomMembers(roomId, true);
      if (revision !== memberRequestRevision.current) return;
      setMembers(data);
      setMembersError(null);
    } catch (err) {
      if (revision !== memberRequestRevision.current) return;
      // Transport failure is UNKNOWN, not an empty roster. An explicit permission
      // denial or missing room, by contrast, must invalidate local participation.
      if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
        setMembers([]);
        // The roster's visibility gate and /session share active group access.
        // Never retain local participation after an explicit access denial.
        sessionRequestRevision.current++;
        setSessionMember(null);
        setSessionResolved(true);
        setSessionError(toStudyRoomError(err));
      }
      setMembersError(toStudyRoomError(err));
    }
  }, [roomId, isLoggedIn]);

  const loadModeration = useCallback(async () => {
    if (!roomId || !isLoggedIn) return;
    const revision = ++moderationRequestRevision.current;
    try {
      const data = await listStudyRoomModeration(roomId);
      if (revision !== moderationRequestRevision.current) return;
      setModerationActions(data);
    } catch (err) {
      if (revision !== moderationRequestRevision.current) return;
      // Supplementary data failure must not interrupt video; retain the last
      // known indicators and emit a diagnostic rather than silently hiding it.
      console.warn('[StudyRoom] Moderation history unavailable', err);
    }
  }, [roomId, isLoggedIn]);

  // Group roles feed the room ranks (owner > host > group moderator > editor > participant,
  // lib/roomPermissions.ts). UX-only: the backend re-checks the same rule on every request.
  // A stale response or same-component :id navigation must never grant access
  // to another room or show its previous members/moderation data.
  const activeRoom = room?.id === roomId ? room : null;
  const groupId = activeRoom?.group_id ?? null;
  const loadGroupMembers = useCallback(async () => {
    const revision = ++groupRequestRevision.current;
    if (!groupId || !isLoggedIn) return;
    try {
      const data = await listGroupMembers(groupId);
      if (revision === groupRequestRevision.current) setGroupMembers(data);
    } catch (err) {
      if (revision !== groupRequestRevision.current) return;
      if (err instanceof ApiError && [401, 403, 404].includes(err.status)) setGroupMembers([]);
      else console.warn('[StudyRoom] Group role refresh failed; retaining confirmed roles', err);
    }
  }, [groupId, isLoggedIn]);

  const snapshotScope = useRef('');
  snapshotScope.current = [roomId, groupId, currentUserId].join(':');
  const loadSnapshot = useCallback(async () => {
    if (!roomId || !groupId || !isLoggedIn) return;
    const scope = [roomId, groupId, currentUserId].join(':');
    const membersRev = ++memberRequestRevision.current;
    const sessionRev = ++sessionRequestRevision.current;
    const groupRev = ++groupRequestRevision.current;
    try {
      const data = await getRoomSnapshot(roomId);
      if (snapshotScope.current !== scope) return;
      if (data.session.room_id !== roomId) throw new Error('Room snapshot scope mismatch');
      if (membersRev === memberRequestRevision.current) {
        setMembers(data.members);
        setMembersError(null);
      }
      if (sessionRev === sessionRequestRevision.current) {
        setSessionMember(data.session.member);
        setSessionResolved(true);
        setSessionError(null);
      }
      if (groupRev === groupRequestRevision.current) setGroupMembers(data.group_members);
    } catch (err) {
      if (snapshotScope.current !== scope) return;
      const denied = err instanceof ApiError && [401, 403, 404].includes(err.status);
      const error = toStudyRoomError(err);
      if (membersRev === memberRequestRevision.current) {
        if (denied) setMembers([]);
        setMembersError(error);
      }
      if (sessionRev === sessionRequestRevision.current) {
        if (denied) {
          setSessionMember(null);
          setSessionResolved(true);
        }
        setSessionError(error);
      }
      if (groupRev === groupRequestRevision.current && denied) setGroupMembers([]);
    }
  }, [roomId, groupId, currentUserId, isLoggedIn]);

  useEffect(() => {
    loadRoom();
  }, [loadRoom]);

  useEffect(() => {
    if (!activeRoom) return;
    if (USE_MOCK) {
      void loadMembers();
      void loadSession();
    } else {
      void loadSnapshot();
    }
  }, [activeRoom?.id, loadMembers, loadSession, loadSnapshot]);

  useEffect(() => {
    setGroupMembers([]);
    if (USE_MOCK) void loadGroupMembers();
    return () => { groupRequestRevision.current++; };
  }, [loadGroupMembers]);

  // `members` otherwise only refreshes after the current user's own join/leave/moderate
  // action -- an already-open tab never learns when someone ELSE joins or leaves, so the
  // member count/list silently goes stale (e.g. sidebar stuck showing "(2)" after a 3rd and
  // 4th person join). useStudyRoomMembersRealtime (below) is the primary, near-instant fix
  // once docs/db/migrations/026_enable_study_room_members_realtime.sql has been run live; this
  // poll is a resilience fallback that keeps working even if that Realtime channel is still
  // pending, disconnects, or misses an event (documented gap: Postgres Changes evaluates RLS
  // against an UPDATE's post-image, see 026's header) -- worst case is a 10s-stale count
  // instead of an indefinitely-stale one.
  const reconciliation = useRef<{ key: string; pending: boolean } | null>(null);
  const reconcileMembership = useCallback(() => {
    if (!roomId) return;
    const key = roomId + ':' + (currentUserId ?? '');
    if (reconciliation.current?.key === key) {
      reconciliation.current.pending = true;
      return;
    }
    const run = { key, pending: false };
    reconciliation.current = run;
    void (async () => {
      do {
        run.pending = false;
        if (USE_MOCK) await Promise.all([loadMembers(), loadSession(), loadGroupMembers()]);
        else await loadSnapshot();
      } while (run.pending && reconciliation.current === run);
      if (reconciliation.current === run) reconciliation.current = null;
    })();
  }, [roomId, currentUserId, loadMembers, loadSession, loadGroupMembers, loadSnapshot]);
  useEffect(() => () => { reconciliation.current = null; }, [roomId, currentUserId]);

  useEffect(() => {
    if (!activeRoom) return;
    const interval = setInterval(reconcileMembership, 10000);
    return () => clearInterval(interval);
  }, [activeRoom?.id, reconcileMembership]);

  // Near-instant member list refresh on any INSERT/UPDATE to this room's study_room_members
  // rows (join/leave/kick/role-change) -- see useStudyRoomMembersRealtime.ts and 026's header.
  useStudyRoomMembersRealtime(activeRoom ? roomId ?? null : null, reconcileMembership);
  // Raised hands / moderation mutes: without this, another participant's hand only showed
  // up after a full reload (see db/migrations/005_room_tasks.sql).

  // Session authority is never inferred from a possibly stale/shared roster.
  // No /session response yet means unconfirmed access, not active membership.
  const currentMember = sessionResolved && sessionMember?.room_id === roomId ? sessionMember : null;

  const isCurrentUserMember = !!currentMember && !currentMember.left_at;

  // Read protected moderation data only after room membership is confirmed.
  // The chat hook already uses the same participation boundary.
  useEffect(() => {
    if (activeRoom && isCurrentUserMember) {
      void loadModeration();
    } else {
      // A late response from a prior membership generation must not reveal
      // moderation data after the user has left or been removed.
      moderationRequestRevision.current++;
      setModerationActions([]);
    }
  }, [activeRoom?.id, isCurrentUserMember, loadModeration]);
  useRoomModerationRealtime(activeRoom && isCurrentUserMember ? roomId ?? null : null, loadModeration);

  const activeMembers = useMemo(() => members.filter((m) => m.room_id === roomId), [members, roomId]);
  const memberView = useMemo(() =>
    currentMember
      ? [...activeMembers.filter((member) => member.user_id !== currentUserId), currentMember]
      : activeMembers.filter((member) => member.user_id !== currentUserId),
    [activeMembers, currentMember, currentUserId]
  );
  const rankOf = useCallback(
    (userId: string | null | undefined) => roomRankOf(userId, groupMembers, memberView),
    [groupMembers, memberView]
  );
  const myRank = rankOf(currentUserId);
  const permissions = useMemo(() => roomPermissionsFor(myRank), [myRank]);
  // Everyone whose board strokes count: rank >= EDITOR (backend: can_edit_whiteboard).
  const whiteboardEditorIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of groupMembers) if (rankOf(m.user_id) >= RoomRank.EDITOR) ids.add(m.user_id);
    return ids;
  }, [groupMembers, rankOf]);

  // Best-effort membership cleanup for tab close/reload/navigation-away, so a browser
  // departure doesn't leave `study_room_members.left_at` stale/NULL indefinitely (the
  // explicit "Rời phòng" button already calls `leave()` directly -- this only covers the
  // paths that skip it). `left_at` here means "explicitly left this room's membership", not
  // "currently connected to the LiveKit call" (see StudyRoomsService.leave / can_access_room)
  // -- the backend `leave` endpoint is idempotent, so firing this redundantly (e.g. right
  // after an explicit leave, or on every dev-mode double-mount) is harmless, just wasted.
  //
  // Two triggers, covering the two ways this page goes away:
  // - `pagehide`: tab close, reload, or a full browser navigation. `beforeunload` is
  //   deliberately not used -- it isn't reliably fired on mobile and defeats the back/forward
  //   cache, whereas `pagehide` fires in both the unload and bfcache-eligible cases.
  // - the effect's own cleanup: an in-SPA route change away from this room (e.g. clicking a
  //   nav link instead of "Rời phòng") unmounts this hook without ever firing `pagehide`.
  // A ref (not `isCurrentUserMember` in the cleanup's closure) is required for the second
  // case: effect cleanups close over the render they were created in, so without it the
  // cleanup could act on a stale membership flag from whenever the effect last re-ran.
  // Retain the previous room's own join generation until its effect cleanup
  // runs. Clearing this ref synchronously on a :id change makes navigation
  // silently skip the previous room's conditional leave.
  const activeJoinGenerationRef = useRef<{ roomId: string; joinedAt: string } | null>(null);
  if (isCurrentUserMember && currentMember?.joined_at && roomId) {
    activeJoinGenerationRef.current = { roomId, joinedAt: currentMember.joined_at };
  } else if (activeJoinGenerationRef.current?.roomId === roomId) {
    activeJoinGenerationRef.current = null;
  }

  useEffect(() => {
    if (!roomId) return;
    const leaveThisRoomIfActive = () => {
      const generation = activeJoinGenerationRef.current;
      if (generation?.roomId === roomId) {
        // Only the media-owning tab may submit an unload leave. The backend
        // independently checks its current session ID, so a superseded tab
        // cannot revoke the membership of its replacement.
        const mediaSessionId = getOwnedMediaSession(roomId);
        if (mediaSessionId) leaveStudyRoomOnUnload(roomId, generation.joinedAt, mediaSessionId);
      }
    };
    window.addEventListener('pagehide', leaveThisRoomIfActive);
    return () => {
      window.removeEventListener('pagehide', leaveThisRoomIfActive);
      leaveThisRoomIfActive();
    };
  }, [roomId]);

  // Derived, real-data-backed indicators from the moderation audit log (latest action per user wins).
  // These are NOT LiveKit/media state — see studyRoom.types.ts ModerationAction.
  const handRaisedUserIds = useMemo(
    () => latestActionUserSet(moderationActions, ['raise_hand', 'lower_hand']),
    [moderationActions]
  );
  const moderationMutedUserIds = useMemo(
    () => latestActionUserSet(moderationActions, ['mute', 'unmute']),
    [moderationActions]
  );

  const join = useCallback(async (confirmedMember?: StudyRoomMember) => {
    if (!roomId) return;
    setActionError(null);
    try {
      // POST /join is the authoritative acknowledgement for this user's session;
      // a separate roster GET must never turn a successful join into an idle call.
      const member = confirmedMember ?? await joinStudyRoom(roomId);
      if (member.room_id !== roomId || member.user_id !== currentUserId || member.left_at) {
        throw new Error('Invalid room membership acknowledgement');
      }
      sessionRequestRevision.current++;
      setSessionMember(member);
      setSessionResolved(true);
      setSessionError(null);
      memberRequestRevision.current++;
      setMembers((previous) => [...previous.filter((entry) => entry.user_id !== member.user_id), member]);
      setMembersError(null);
      // Fetch the full roster independently; a transient failure retains the join acknowledgement.
      void loadMembers();
    } catch (err) {
      setActionError(toStudyRoomError(err));
      throw err;
    }
  }, [roomId, currentUserId, loadMembers]);

  const leave = useCallback(async () => {
    if (!roomId) return;
    setActionError(null);
    try {
      // A stale tab cannot close a newer join generation in another tab.
      // A successful conditional response still reports the database membership;
      // if its generation changed, close only this tab's local UI.
      const joinedAt = currentMember?.joined_at;
      // Without our own confirmed generation, we do not own the right to
      // close the account's newer participation (possibly from another tab).
      if (!joinedAt) return;
      const member = await leaveStudyRoom(roomId, joinedAt, getOwnedMediaSession(roomId));
      sessionRequestRevision.current++;
      const superseded = !!joinedAt && member.joined_at !== joinedAt;
      setSessionMember(superseded ? null : member);
      setSessionResolved(true);
      setSessionError(null);
      memberRequestRevision.current++;
      if (!superseded) {
        setMembers((previous) => [...previous.filter((entry) => entry.user_id !== member.user_id), member]);
        void loadMembers();
      }
    } catch (err) {
      setActionError(toStudyRoomError(err));
      throw err;
    }
  }, [roomId, currentMember?.joined_at, loadMembers]);

  const moderate = useCallback(
    async (targetUserId: string, action: ModerationAction) => {
      if (!roomId || !currentUserId) return;
      setActionError(null);
      try {
        const result = await logStudyRoomModeration(roomId, currentUserId, targetUserId, action);
        await Promise.all([loadMembers(), loadModeration()]);
        if ((action === 'mute' || action === 'kick') && result.media_enforcement !== 'applied') {
          throw new Error(result.media_error || 'Máy chủ gọi video chưa xác nhận thao tác.');
        }
      } catch (err) {
        setActionError(toStudyRoomError(err));
        throw err;
      }
    },
    [roomId, currentUserId, loadMembers, loadModeration]
  );

  /** Soft delete (see docs/db/migrations/010_soft_delete_study_rooms.sql). Deliberately does
   * NOT call loadRoom() afterward -- the room is no longer normally accessible, so the caller
   * (StudyRoom.tsx) is responsible for navigating away on success. */
  const deleteRoom = useCallback(async () => {
    if (!roomId) return;
    setActionError(null);
    try {
      await deleteStudyRoom(roomId);
    } catch (err) {
      setActionError(toStudyRoomError(err));
      throw err;
    }
  }, [roomId]);

  const changeMemberRole = useCallback(
    async (userId: string, role: Exclude<StudyRoomMemberRole, 'host'>) => {
      if (!roomId) return;
      setActionError(null);
      try {
        await updateStudyRoomMemberRole(roomId, userId, role);
        await loadMembers();
      } catch (err) {
        setActionError(toStudyRoomError(err));
        throw err;
      }
    },
    [roomId, loadMembers]
  );

  const transferHost = useCallback(
    async (userId: string) => {
      if (!roomId) return;
      setActionError(null);
      try {
        await transferStudyRoomHost(roomId, userId);
        await Promise.all([loadMembers(), refreshRoom()]);
      } catch (err) {
        setActionError(toStudyRoomError(err));
        throw err;
      }
    },
    [roomId, loadMembers, refreshRoom]
  );

  return {
    room: activeRoom,
    members: activeMembers,
    loading,
    roomError,
    membersError,
    sessionError,
    actionError,
    clearActionError: () => setActionError(null),
    currentUserId,
    currentMember,
    isCurrentUserMember,
    rankOf,
    myRank,
    permissions,
    whiteboardEditorIds,
    handRaisedUserIds,
    moderationMutedUserIds,
    join,
    leave,
    deleteRoom,
    moderate,
    changeMemberRole,
    transferHost,
    refetchMembers: reconcileMembership,
    refetchRoom: refreshRoom,
  };
}
