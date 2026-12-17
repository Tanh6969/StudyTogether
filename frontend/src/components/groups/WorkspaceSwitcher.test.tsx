import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { getMyGroups } from '../../lib/group.api';
import { listStudyRoomsByGroup } from '../../lib/studyRoom.api';
import type { Group } from '../../lib/group.types';
import type { StudyRoom } from '../../lib/studyRoom.types';

vi.mock('../../lib/group.api', () => ({ getMyGroups: vi.fn() }));
vi.mock('../../lib/studyRoom.api', () => ({ listStudyRoomsByGroup: vi.fn() }));
const asGroup = (id: string, name: string) => ({ id, name } as Group);
const asRoom = (id: string, group_id: string, name: string) =>
  ({ id, group_id, name, status: 'active' } as StudyRoom);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getMyGroups).mockResolvedValue([asGroup('a', 'Group A'), asGroup('b', 'Group B')]);
  vi.mocked(listStudyRoomsByGroup).mockImplementation(async (id) => id === 'a'
    ? [asRoom('r1', 'a', 'Current room'), asRoom('r2', 'a', 'Other room')]
    : [asRoom('r3', 'b', 'Room in B')]);
});
afterEach(cleanup);
const triggerName = /Chuyển nhóm hoặc phòng học/;

describe('WorkspaceSwitcher', () => {
  it('marks the displayed group instead of offering a redundant action, but opens another group', async () => {
    const onNavigate = vi.fn();
    render(<MemoryRouter initialEntries={['/groups/a/']}><WorkspaceSwitcher groupId="a" onNavigate={onNavigate} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    expect(await screen.findByText('Đang ở nhóm này')).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('button', {name: 'Mở không gian nhóm'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox'));
    const alternative = screen.getByRole('option', { name: 'Group B' });
    fireEvent.pointerDown(alternative);
    fireEvent.click(alternative);
    expect(screen.queryByText('Đang ở nhóm này')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', {name: 'Mở không gian nhóm'}));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/groups/b');
  });

  it('can return from a room to the parent group workspace using the leave-aware callback', async () => {
    const onNavigate = vi.fn();
    render(<MemoryRouter initialEntries={['/room/r1']}><WorkspaceSwitcher groupId="a" roomId="r1" onNavigate={onNavigate} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    fireEvent.click(await screen.findByRole('button', {name: 'Về không gian nhóm'}));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/groups/a');
  });
  it('only loads after it is opened, marks the current room, then leaves via selected target', async () => {
    const onNavigate = vi.fn();
    render(<MemoryRouter initialEntries={['/room/r1']}><WorkspaceSwitcher groupId="a" roomId="r1" onNavigate={onNavigate} /></MemoryRouter>);
    expect(getMyGroups).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: triggerName }));
    const current = await screen.findByRole('button', { name: /Current room/ });
    expect(current).toBeDisabled();
    expect(current).toHaveAttribute('aria-current', 'location');
    const groupPicker = screen.getByRole('combobox');
    groupPicker.focus();
    fireEvent.keyDown(groupPicker, { key: 'ArrowDown' });
    fireEvent.keyDown(groupPicker, { key: 'ArrowDown' });
    fireEvent.keyDown(groupPicker, { key: 'Enter' });
    expect(screen.queryByRole('button', { name: /Other room/ })).not.toBeInTheDocument();
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Room in B' }));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith('/room/r3');
    expect(screen.getByRole('button', { name: triggerName })).toHaveAttribute('aria-expanded', 'false');
  });

  it('can close on Escape without navigating or leaving the room', async () => {
    const onNavigate = vi.fn();
    render(<MemoryRouter><WorkspaceSwitcher groupId="a" onNavigate={onNavigate} /></MemoryRouter>);
    const trigger = screen.getByRole('button', { name: triggerName });
    fireEvent.click(trigger);
    const picker = await screen.findByRole('combobox');
    picker.focus();
    fireEvent.click(picker);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(picker, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(picker, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
