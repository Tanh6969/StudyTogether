import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleMockActivities } from './activities';
import type { RoomActivity } from '../lib/activity.types';
import type { UserSummary } from '../lib/profile.types';

const user = (id: string): UserSummary => ({ id, username: id, display_name: id, avatar_url: null, role: 'user' });
const call = (route: string, method: string, viewer = 'host', body?: unknown, room = 'room') =>
  handleMockActivities(room, route, method, body, user(viewer), true, user);
const start = () => call('activities', 'POST', 'host', { kind: 'game', game: 'chalk' }) as RoomActivity;

describe('local mock activity lifecycle', () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shares the room game and joins exactly once per user', () => {
    const game = start();
    expect(call('activities', 'GET', 'guest')).toEqual([game]);
    const join = () => call('activities/' + game.id + '/join', 'POST', 'guest') as RoomActivity;
    expect(join().participants).toEqual(['host', 'guest']);
    expect(join().participants).toEqual(['host', 'guest']);
    expect(call('activities', 'GET', 'guest', undefined, 'other')).toEqual([]);
  });

  it('limits changes to host, transfers on host leave, and removes ended games', () => {
    const game = start();
    const base = 'activities/' + game.id;
    call(base + '/join', 'POST', 'guest');
    expect(() => call(base, 'PATCH', 'guest', { status: 'running' })).toThrow();
    const transferred = call(base + '/leave', 'POST', 'host') as RoomActivity;
    expect(transferred.host_user_id).toBe('guest');
    expect(transferred.participants).toEqual(['guest']);
    call(base, 'DELETE', 'guest');
    expect(call('activities', 'GET')).toEqual([]);
  });

  it('requires room participation', () => {
    expect(() => handleMockActivities('room', 'activities', 'GET', null, user('host'), false, user)).toThrow();
  });
});
