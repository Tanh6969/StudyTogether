import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RoomWorkspaceHeader } from './RoomWorkspaceHeader';

const props = {
  name: 'Giải tích giữa kỳ',
  roomStatus: '2 người đang học',
  role: 'Chủ phòng',
  elapsed: '00:04:10',
  switcher: <button type="button">Chuyển nhóm/phòng</button>,
  sidebarOpen: false,
  onToggleSidebar: vi.fn(),
};

describe('RoomWorkspaceHeader', () => {
  it('keeps room identity and the sidebar action separate from room management', () => {
    const openSide = vi.fn();
    render(<RoomWorkspaceHeader {...props} onToggleSidebar={openSide} />);
    expect(screen.getByRole('heading', { name: props.name })).toBeInTheDocument();
    expect(screen.getByText(props.role)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tùy chọn phòng' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mở tiện ích phòng' }));
    expect(openSide).toHaveBeenCalledOnce();
  });

  it('exposes only permitted actions and invokes the existing handler', () => {
    const invite = vi.fn();
    render(<RoomWorkspaceHeader {...props} onInvite={invite} />);
    const trigger = screen.getByRole('button', { name: 'Tùy chọn phòng' });
    fireEvent.click(trigger);
    const panel = screen.getByRole('group', { name: 'Tùy chọn phòng' });
    expect(within(panel).queryByText('Xóa phòng học')).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', {name: 'Mời thêm người'}));
    expect(invite).toHaveBeenCalledOnce();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on Escape and returns keyboard focus to the options button', () => {
    render(<RoomWorkspaceHeader {...props} onPermissions={vi.fn()} />);
    const trigger = screen.getByRole('button', {name: 'Tùy chọn phòng'});
    fireEvent.click(trigger);
    const option = screen.getByRole('button', {name: 'Quyền trong phòng'});
    option.focus();
    fireEvent.keyDown(option, {key: 'Escape'});
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('group', {name: 'Tùy chọn phòng'})).not.toBeInTheDocument();
  });
});
