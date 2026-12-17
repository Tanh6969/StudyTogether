import type { ActivityCreate, ActivityUpdate, RoomActivity } from '../lib/activity.types';
import type { UserSummary } from '../lib/profile.types';

const KEY_PREFIX = 'studytogether_demo_activities:';
const fallback = new Map<string, RoomActivity[]>();

function read(key: string): RoomActivity[] {
  try { return JSON.parse(window.localStorage.getItem(key) ?? '[]') as RoomActivity[]; }
  catch { return fallback.get(key) ?? []; }
}

function write(key: string, rows: RoomActivity[]) {
  fallback.set(key, rows);
  try { window.localStorage.setItem(key, JSON.stringify(rows)); } catch { /* in-memory demo fallback */ }
}

/** Activity metadata shared across tabs in demo mode; a real room still uses its API. */
export function handleMockActivities(
  roomId: string, rest: string, method: string, body: unknown, viewer: UserSummary,
  hasJoined: boolean, userSummary: (id: string) => UserSummary,
): RoomActivity[] | RoomActivity {
  if (!hasJoined) throw new Error('Hãy vào phòng trước khi mở hoạt động.');
  const key = KEY_PREFIX + roomId;
  const rows = read(key).filter(row => !row.ended_at);
  if (rest === 'activities' && method === 'GET') return rows;
  const now = new Date().toISOString();
  const parts = rest.split('/');
  const existing = parts[1] ? rows.find(row => row.id === parts[1]) : undefined;
  const commit = (activity: RoomActivity) => {
    write(key, [...rows.filter(row => row.id !== activity.id), activity].filter(row => !row.ended_at));
    return activity;
  };
  if (rest === 'activities' && method === 'POST') {
    const input = body as ActivityCreate;
    if (input.kind !== 'game' || input.game !== 'chalk') throw new Error('Bản demo local chỉ hỗ trợ Phấn Trắng.');
    const active = rows.find(row => row.kind === input.kind);
    if (active) return commit({ ...active, participants: [...new Set([...active.participants, viewer.id])], updated_at: now });
    return commit({
      id: crypto.randomUUID(), room_id: roomId, kind: input.kind, game: input.game,
      host_user_id: viewer.id, status: 'lobby', participants: [viewer.id], settings: input.settings ?? {},
      snapshot: null, snapshot_at: null, created_at: now, updated_at: now, ended_at: null, host: viewer,
    });
  }
  if (!existing) throw new Error('Hoạt động không tồn tại hoặc đã kết thúc.');
  if (parts[2] === 'join' && method === 'POST') {
    return commit({ ...existing, participants: [...new Set([...existing.participants, viewer.id])], updated_at: now });
  }
  if (parts[2] === 'leave' && method === 'POST') {
    const remaining = existing.participants.filter(id => id !== viewer.id);
    const hostId = existing.host_user_id === viewer.id ? remaining[0] : existing.host_user_id;
    if (!hostId || !remaining.length) return commit({ ...existing, status: 'ended', ended_at: now, updated_at: now });
    return commit({ ...existing, participants: remaining, host_user_id: hostId, host: userSummary(hostId), updated_at: now });
  }
  if (method === 'DELETE' && parts.length === 2 && existing.host_user_id === viewer.id) {
    return commit({ ...existing, status: 'ended', ended_at: now, updated_at: now });
  }
  if (method === 'PATCH' && parts.length === 2) {
    const patch = body as ActivityUpdate;
    const takeover = patch.host_user_id === viewer.id && existing.participants.includes(viewer.id);
    if (existing.host_user_id !== viewer.id && !takeover) throw new Error('Chỉ chủ hoạt động được cập nhật.');
    if (takeover && existing.host_user_id !== viewer.id) {
      return commit({ ...existing, host_user_id: viewer.id, updated_at: now, host: viewer });
    }
    return commit({
      ...existing, updated_at: now, settings: patch.settings ?? existing.settings,
      status: patch.status ?? existing.status, snapshot: patch.snapshot ?? existing.snapshot,
      snapshot_at: patch.snapshot ? now : existing.snapshot_at,
    });
  }
  throw new Error('Tác vụ này không khả dụng trong bản demo local.');
}
