import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from './index';
import { getMyGroups } from '../lib/group.api';
import type { Group } from '../lib/group.types';

const auth = vi.hoisted(() => ({ id: 'a' }));
vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({ isLoggedIn: !!auth.id, user: auth.id ? { id: auth.id } : null, loading: false }),
}));
vi.mock('../lib/group.api', () => ({ getMyGroups: vi.fn(), getMyMemberships: vi.fn() }));
vi.mock('../components/layout/Layout', async () => {
  const { Link, Outlet } = await import('react-router-dom');
  return { Layout: () => <><Link to="/">StudyTogether</Link><Outlet /></> };
});
vi.mock('../pages/StudyGroup/StudyGroups', () => ({ StudyRooms: () => <h1>Discover groups</h1> }));
vi.mock('../pages/StudyGroup/StudyGroupDetail', async () => {
  const { useParams, useSearchParams } = await import('react-router-dom');
  return { StudyGroupDetail: () => <h1>Group {useParams().id}{useSearchParams()[0].get('tab') === 'tasks' ? ' Task board' : ''}</h1> };
});
vi.mock('../pages/StudyGroup/studyRoomPage', async () => {
  const { useParams } = await import('react-router-dom');
  return { LazyStudyRoom: () => <h1>Room {useParams().id}</h1> };
});
vi.mock('../pages/LoginPage', async () => {
  const { useLocation } = await import('react-router-dom');
  return { LoginPage: () => <h1>{useLocation().state ? 'Unexpected return state' : 'Sign in'}</h1> };
});

beforeEach(() => {
  auth.id = 'a';
  vi.clearAllMocks();
  vi.mocked(getMyGroups).mockImplementation(async () => [{ id: 'group-' + auth.id } as Group]);
});
afterEach(cleanup);

describe('workspace entry routing', () => {
  it.each(['/', '/groups'])('opens Discovery directly from %s without picking a group', async (path) => {
    render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Discover groups' })).toBeInTheDocument();
    expect(getMyGroups).not.toHaveBeenCalled();
  });

  it('goes from the group back to Discovery when the logo is clicked', async () => {
    const { userEvent } = await import('@testing-library/user-event');
    render(<MemoryRouter initialEntries={['/groups/group-a']}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Group group-a' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'StudyTogether' }));
    expect(await screen.findByRole('heading', { name: 'Discover groups' })).toBeInTheDocument();
  });
  it('lands in the signed-in group workspace, not a room lobby', async () => {
    render(<MemoryRouter initialEntries={['/workspace']}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Group group-a Task board' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Room / })).not.toBeInTheDocument();
  });

  it('honors an explicit room route while signed in and resets it when the account changes', async () => {
    const app = () => <MemoryRouter initialEntries={['/room/explicit-room']}><AppRoutes /></MemoryRouter>;
    const { rerender } = render(app());
    expect(await screen.findByRole('heading', { name: 'Room explicit-room' })).toBeInTheDocument();
    auth.id = 'b';
    rerender(app());
    expect(await screen.findByRole('heading', { name: 'Group group-b Task board' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Room explicit-room' })).not.toBeInTheDocument();
  });

  it('does not carry a signed-out protected route into the next account login', async () => {
    auth.id = '';
    render(<MemoryRouter initialEntries={['/room/previous-account']}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
