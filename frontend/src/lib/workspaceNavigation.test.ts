import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMyGroups, getMyMemberships } from './group.api';
import { rememberWorkspace, resolveWorkspace, workspaceRooms } from './workspaceNavigation';
import type { Group, GroupMember } from './group.types';
import type { StudyRoom } from './studyRoom.types';

vi.mock('./group.api', () => ({ getMyGroups: vi.fn(), getMyMemberships: vi.fn() }));
const group = (id: string, date: string = '2026-12-01') =>
  ({ id, name: id, updated_at: date, created_at: date }) as Group;
const member = (group_id: string, joined_at: string, status: GroupMember['status'] = 'active') =>
  ({ group_id, joined_at, status }) as GroupMember;
const room = (id: string, group_id: string) => ({ id, group_id, status: 'active', deleted_at: null }) as StudyRoom;

describe('authenticated study workspace', () => {
  const originalStorage = Object.getOwnPropertyDescriptor(window, 'localStorage');
  beforeEach(() => {
    const values = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', { configurable: true, value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } });
    vi.resetAllMocks();
  });
  afterEach(() => {
    if (originalStorage) Object.defineProperty(window, 'localStorage', originalStorage);
  });

  it('lands on the group, using last opened only for the authenticated user', async () => {
    rememberWorkspace('manh', 'group-a');
    rememberWorkspace('other', 'group-b');
    vi.mocked(getMyGroups).mockResolvedValue([group('group-a'), group('group-b')]);
    expect(await resolveWorkspace('other')).toBe('/groups/group-b?tab=tasks');
    expect(await resolveWorkspace('manh')).toBe('/groups/group-a?tab=tasks');
    expect(getMyMemberships).not.toHaveBeenCalled();
  });

  it('ignores a previous group after access is lost and uses most recent active affiliation, not alphabetical order', async () => {
    rememberWorkspace('manh', 'removed');
    vi.mocked(getMyGroups).mockResolvedValue([group('group-a', '2026-12-16'), group('group-b')]);
    vi.mocked(getMyMemberships).mockResolvedValue([
      member('group-a', '2026-11-01'),
      member('group-b', '2026-12-14'),
      member('group-a', '2026-12-16', 'left'),
      member('removed', '2026-12-17'),
    ]);
    expect(await resolveWorkspace('manh')).toBe('/groups/group-b?tab=tasks');
  });

  it('uses group update recency when history is unavailable and membership list still loads', async () => {
    vi.mocked(getMyGroups).mockResolvedValue([group('group-a'), group('group-b', '2026-12-07')]);
    vi.mocked(getMyMemberships).mockRejectedValue(new Error('history unavailable'));
    expect(await resolveWorkspace('me')).toBe('/groups/group-b?tab=tasks');
  });

  it('uses discovery only for no current membership, without selecting a room at startup', async () => {
    vi.mocked(getMyGroups).mockResolvedValueOnce([]).mockResolvedValueOnce([group('my-group')]);
    expect(await resolveWorkspace('me')).toBe('/groups');
    expect(await resolveWorkspace('me')).toBe('/groups/my-group?tab=tasks');
    expect(getMyMemberships).not.toHaveBeenCalled();
  });

  it('still filters available rooms for manual navigation', () => {
    const active = room('r1', 'my-group');
    expect(workspaceRooms([
      active, room('r2','other-group'), { ...room('r3', 'my-group'), status: 'ended' },
      { ...room('r4', 'my-group'), deleted_at: '2026-12-17' },
    ], 'my-group')).toEqual([active]);
  });
});
