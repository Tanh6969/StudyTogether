import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ApiError } from '../../lib/apiClient';
import { updateGroup } from '../../lib/group.api';
import { GroupSettingsModal } from './GroupSettingsModal';
import type { Group, GroupMember } from '../../lib/group.types';

vi.mock('../../lib/group.api', () => ({
  updateGroup: vi.fn(),
  uploadGroupBackground: vi.fn(),
  removeGroupBackground: vi.fn(),
}));

const mockedUpdateGroup = vi.mocked(updateGroup);

function member(overrides: Partial<GroupMember> = {}): GroupMember {
  const userId = overrides.user_id ?? 'user-2';
  return {
    id: 'member-2',
    group_id: 'group-1',
    user_id: userId,
    role: 'member',
    status: 'active',
    joined_at: new Date().toISOString(),
    user: { id: userId, username: 'student', display_name: 'Student', avatar_url: null, role: 'user' },
    ...overrides,
  };
}

function baseGroup(overrides: Partial<Group> = {}): Group {
  return {
    id: 'group-1',
    name: 'Nhóm Python',
    description: 'Mô tả cũ',
    avatar_url: null,
    background_url: null,
    owner_id: 'user-1',
    invite_code: 'abc123',
    is_public: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

describe('GroupSettingsModal', () => {
  beforeEach(() => {
    mockedUpdateGroup.mockReset();
  });

  function renderModal(group = baseGroup(), onUpdated = vi.fn(), onClose = vi.fn(), isOwner = true) {
    const onPromote = vi.fn();
    const onDemote = vi.fn();
    render(
      <GroupSettingsModal
        isOpen
        group={group}
        members={[member()]}
        onClose={onClose}
        onUpdated={onUpdated}
        isOwner={isOwner}
        pendingMemberId={null}
        memberActionError={null}
        onPromote={onPromote}
        onDemote={onDemote}
        onRemove={vi.fn()}
      />
    );
    return { onUpdated, onClose, onPromote, onDemote };
  }

  it('keeps the selected tab and unsaved fields on same-group refreshes', () => {
    const group = baseGroup();
    const props = {
      isOpen: true, group, members: [member()], onClose: vi.fn(), onUpdated: vi.fn(),
      isOwner: true, pendingMemberId: null, memberActionError: null, onPromote: vi.fn(), onDemote: vi.fn(), onRemove: vi.fn(),
    };
    const { rerender } = render(<GroupSettingsModal {...props} />);
    fireEvent.change(screen.getByLabelText('Tên nhóm *'), { target: { value: 'Bản nháp' } });
    fireEvent.click(screen.getByRole('tab', { name: 'Thành viên & vai trò' }));
    rerender(<GroupSettingsModal {...props} group={{ ...group }} pendingMemberId="member-2" />);
    expect(screen.getByRole('tab', { name: 'Thành viên & vai trò' })).toHaveAttribute('aria-selected', 'true');
    rerender(<GroupSettingsModal {...props} group={{ ...group, description: 'Mô tả mới từ máy chủ' }} members={[member({ role: 'moderator' })]} />);
    expect(screen.getByText('Thu hồi quyền')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Giao diện' }));
    rerender(<GroupSettingsModal {...props} group={{ ...group, background_url: '/new.webp', description: 'Mô tả mới từ máy chủ' }} />);
    expect(screen.getByRole('tab', { name: 'Giao diện' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('img', { name: 'Hình nền nhóm' })).toHaveAttribute('src', '/new.webp');
    fireEvent.click(screen.getByRole('tab', { name: 'Tổng quan' }));
    expect(screen.getByLabelText('Tên nhóm *')).toHaveValue('Bản nháp');
    expect(screen.getByLabelText('Mô tả')).toHaveValue('Mô tả mới từ máy chủ');
  });

  it('starts a new settings session when reopened or switched to another group', () => {
    const props = {
      isOpen: true, group: baseGroup(), members: [member()], onClose: vi.fn(), onUpdated: vi.fn(),
      isOwner: true, pendingMemberId: null, memberActionError: null, onPromote: vi.fn(), onDemote: vi.fn(), onRemove: vi.fn(),
    };
    const { rerender } = render(<GroupSettingsModal {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Giao diện' }));
    rerender(<GroupSettingsModal {...props} isOpen={false} />);
    rerender(<GroupSettingsModal {...props} />);
    expect(screen.getByRole('tab', { name: 'Tổng quan' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Giao diện' }));
    rerender(<GroupSettingsModal {...props} group={baseGroup({ id: 'other', name: 'Nhóm mới' })} />);
    expect(screen.getByLabelText('Tên nhóm *')).toHaveValue('Nhóm mới');
  });

  it('offers removal for an active non-owner only in the owner settings', () => {
    const onRemove = vi.fn();
    const props = {
      isOpen: true, group: baseGroup(), members: [member(), member({ id: 'owner', user_id: 'user-1', role: 'owner' }), member({ id: 'left', status: 'left' })],
      onClose: vi.fn(), onUpdated: vi.fn(), isOwner: true, pendingMemberId: null, memberActionError: null, onPromote: vi.fn(), onDemote: vi.fn(), onRemove,
    };
    const { rerender } = render(<GroupSettingsModal {...props} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Thành viên & vai trò' }));
    const [kick] = screen.getAllByTitle('Xóa khỏi nhóm');
    expect(screen.getAllByTitle('Xóa khỏi nhóm')).toHaveLength(1);
    fireEvent.click(kick);
    expect(onRemove).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'member-2' }));
    rerender(<GroupSettingsModal {...props} pendingMemberId="member-2" />);
    expect(screen.getByTitle('Xóa khỏi nhóm')).toBeDisabled();
    rerender(<GroupSettingsModal {...props} isOwner={false} />);
    expect(screen.queryByTitle('Xóa khỏi nhóm')).not.toBeInTheDocument();
  });

  it('loads current values into the form', () => {
    renderModal(baseGroup({ name: 'Nhóm Toán', description: 'Ôn thi', is_public: false }));
    expect(screen.getByDisplayValue('Nhóm Toán')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Ôn thi')).toBeInTheDocument();
  });

  it('lets the group owner grant moderator permissions from group settings', () => {
    const { onPromote } = renderModal();

    fireEvent.click(screen.getByRole('tab', { name: 'Thành viên & vai trò' }));
    fireEvent.click(screen.getByTitle('Cấp quyền điều hành viên'));

    expect(onPromote).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-2', role: 'member' }));
  });

  it('does not expose role controls to a moderator viewing group settings', () => {
    renderModal(baseGroup(), vi.fn(), vi.fn(), false);
    fireEvent.click(screen.getByRole('tab', { name: 'Thành viên & vai trò' }));

    expect(screen.queryByTitle('Cấp quyền điều hành viên')).not.toBeInTheDocument();
    expect(screen.getByText('Chỉ trưởng nhóm mới có thể cấp hoặc thu hồi quyền moderator.')).toBeInTheDocument();
  });

  it('shows only the selected settings category', () => {
    renderModal();

    expect(screen.getByLabelText('Tên nhóm *')).toBeInTheDocument();
    expect(screen.queryByText('Hình nền nhóm')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Giao diện' }));

    expect(screen.getByText('Hình nền nhóm')).toBeInTheDocument();
    expect(screen.queryByLabelText('Tên nhóm *')).not.toBeInTheDocument();
  });

  it('saves edited fields and reports the updated group', async () => {
    const group = baseGroup();
    const updated = { ...group, name: 'Nhóm mới', description: 'Mô tả mới', is_public: false };
    mockedUpdateGroup.mockResolvedValue(updated);
    const { onUpdated } = renderModal(group);

    fireEvent.change(screen.getByDisplayValue('Nhóm Python'), { target: { value: 'Nhóm mới' } });
    fireEvent.change(screen.getByDisplayValue('Mô tả cũ'), { target: { value: 'Mô tả mới' } });
    fireEvent.click(screen.getByText('Riêng tư'));
    fireEvent.click(screen.getByText('Lưu thay đổi'));

    await waitFor(() =>
      expect(mockedUpdateGroup).toHaveBeenCalledWith('group-1', {
        name: 'Nhóm mới',
        description: 'Mô tả mới',
        is_public: false,
      })
    );
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(updated));
    expect(await screen.findByText('Đã lưu thay đổi')).toBeInTheDocument();
  });

  it('shows a backend error and keeps the form editable on failure', async () => {
    mockedUpdateGroup.mockRejectedValue(new ApiError(403, 'Only the group owner can update this group'));
    const { onUpdated } = renderModal();

    fireEvent.click(screen.getByText('Lưu thay đổi'));

    await waitFor(() =>
      expect(screen.getByText('Only the group owner can update this group')).toBeInTheDocument()
    );
    expect(onUpdated).not.toHaveBeenCalled();
    expect(screen.getByText('Lưu thay đổi')).not.toBeDisabled();
  });

  it('rejects an empty name client-side without calling the API', () => {
    renderModal();
    fireEvent.change(screen.getByDisplayValue('Nhóm Python'), { target: { value: '   ' } });
    expect(screen.getByText('Lưu thay đổi')).toBeDisabled();
  });

  it('prevents duplicate submissions while a save is pending', async () => {
    let resolveSave: (value: Group) => void = () => {};
    mockedUpdateGroup.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        })
    );
    renderModal();

    const saveButton = screen.getByText('Lưu thay đổi');
    fireEvent.click(saveButton);
    fireEvent.click(screen.getByText('Đang lưu...'));

    expect(mockedUpdateGroup).toHaveBeenCalledTimes(1);
    resolveSave(baseGroup());
    await waitFor(() => expect(screen.getByText('Lưu thay đổi')).toBeInTheDocument());
  });
});
