export const WORKSPACE_ENTRY_PATH = '/workspace';
import { getMyGroups, getMyMemberships } from './group.api';
import type { StudyRoom } from './studyRoom.types';

const keyFor = (userId: string) => 'studytogether.workspace:' + userId;
const safeId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);

export const groupPath = (id: string) => '/groups/' + encodeURIComponent(id);
const groupTaskBoardPath = (id: string) => groupPath(id) + '?tab=tasks';
export const roomPath = (id: string) => '/room/' + encodeURIComponent(id);

export function lastGroupId(userId: string): string | null {
  try {
    // The saved shape stays compatible with previously recorded workspace locations.
    const value: unknown = JSON.parse(window.localStorage.getItem(keyFor(userId)) ?? 'null');
    if (value && typeof value === 'object' && 'groupId' in value && safeId(value.groupId)) {
      return value.groupId;
    }
  } catch { /* A blocked or cleared store does not prevent opening a workspace. */ }
  return null;
}

export function rememberWorkspace(userId: string | null | undefined, groupId: string): void {
  if (!userId || !safeId(groupId)) return;
  try {
    if (lastGroupId(userId) !== groupId) {
      window.localStorage.setItem(keyFor(userId), JSON.stringify({ groupId }));
    }
  } catch { /* The workspace is still usable when storage is blocked. */ }
}

export const workspaceRooms = (rooms: StudyRoom[], groupId: string) =>
  rooms.filter((room) => room.group_id === groupId && room.status === 'active' && !room.deleted_at);

const timestamp = (value?: string | null): number => Date.parse(value ?? '') || 0;

export async function resolveWorkspace(userId: string): Promise<string> {
  const groups = await getMyGroups();
  if (!groups.length) return '/groups';
  const previous = lastGroupId(userId);
  const lastOpened = groups.find((group) => group.id === previous);
  if (lastOpened) return groupTaskBoardPath(lastOpened.id);
  if (groups.length === 1) return groupTaskBoardPath(groups[0].id);

  // Membership history includes left/banned rows, so it provides recency only;
  // /groups/mine remains the source of authority on accessible groups.
  const memberships = await getMyMemberships().catch(() => []);
  const joinedAt = new Map<string, number>();
  for (const membership of memberships) {
    if (membership.status !== 'active') continue;
    const joined = timestamp(membership.joined_at);
    joinedAt.set(membership.group_id, Math.max(joined, joinedAt.get(membership.group_id) ?? 0));
  }
  const preferred = [...groups].sort((a, b) =>
    (joinedAt.get(b.id) ?? 0) - (joinedAt.get(a.id) ?? 0) ||
    timestamp(b.updated_at) - timestamp(a.updated_at) ||
    timestamp(b.created_at) - timestamp(a.created_at) ||
    a.name.localeCompare(b.name, 'vi') || a.id.localeCompare(b.id)
  )[0];
  return groupTaskBoardPath(preferred.id);
}
