import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GroupChannelPane } from './GroupChannelPane';
import type { Channel } from '../../lib/channel.types';

vi.mock('../Messages/ChatThread', () => ({
  ChatThread: (props: { conversationId: string; channelName: string; canSend: boolean; renderSender: (message: unknown) => React.ReactNode; toolbarStart?: React.ReactNode; toolbarActions?: React.ReactNode; toolbarPanel?: React.ReactNode }) => (
    <div data-testid="shared-chat">
      {props.toolbarStart}{props.toolbarActions}{props.toolbarPanel}
      <span>{props.conversationId}:{props.channelName}:{props.canSend ? 'write' : 'read'}</span>
      {props.renderSender({ sender_id: 'peer', sender: { id: 'peer', display_name: 'Lan', username: 'lan', role: 'moderator' } })}
    </div>
  ),
}));
vi.mock('./ChannelMemberActions', () => ({
  ChannelMemberActions: ({ person, label }: { person: { id: string }; label?: React.ReactNode }) => <button aria-label={person.id}>{label}</button>,
}));
const channel = { id: 'channel', name: 'chung', is_private: false, conversation_id: 'conversation' } as Channel;

describe('GroupChannelPane', () => {
  it('shows channel identity and uses the shared thread with the author action', () => {
    render(<GroupChannelPane channel={channel} loading={false} currentUserId="me" />);
    expect(screen.getByRole('heading', { name: '#chung' })).toBeInTheDocument();
    expect(screen.getByText('conversation:chung:write')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'peer' })).toBeInTheDocument();
    expect(screen.getByText('Lan')).toBeInTheDocument();
  });
  it('shows the existing moderation notice and mounts the channel read-only', () => {
    render(<GroupChannelPane channel={{ ...channel, is_private: true }} loading={false} currentUserId="me" restriction={{ expires_at: null, reason: 'Kiểm thử' } as never} />);
    expect(screen.getByText('Kênh riêng')).toBeInTheDocument();
    expect(screen.getByText('conversation:chung:read')).toBeInTheDocument();
    expect(screen.getByText(/Kiểm thử/)).toBeInTheDocument();
  });
  it('keeps notes collapsed and shows the member and channel actions in the toolbar', () => {
    const toggle = vi.fn();
    render(<GroupChannelPane channel={channel} loading={false} currentUserId="me"
      notes={<p>Ghi chú thử nghiệm</p>} membersVisible={false} onToggleMembers={toggle}
      actions={<button type="button">Tham gia bằng mã</button>} />);
    const notes = screen.getByRole('button', { name: 'Ghi chú' });
    expect(notes).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Ghi chú thử nghiệm')).not.toBeInTheDocument();
    expect(screen.getByTestId('shared-chat')).toContainElement(screen.getByRole('button', { name: 'Tham gia bằng mã' }));
    fireEvent.click(notes);
    expect(notes).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Ghi chú thử nghiệm')).toBeInTheDocument();
    fireEvent.click(notes);
    expect(screen.queryByText('Ghi chú thử nghiệm')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hiện danh sách thành viên' }));
    expect(toggle).toHaveBeenCalledOnce();
  });
  it('does not mount a thread before the channel or signed-in user is known', () => {
    const { rerender } = render(<GroupChannelPane channel={{ ...channel, conversation_id: null }} loading={false} currentUserId="me" />);
    expect(screen.queryByTestId('shared-chat')).not.toBeInTheDocument();
    rerender(<GroupChannelPane channel={channel} loading={false} currentUserId={null} />);
    expect(screen.queryByTestId('shared-chat')).not.toBeInTheDocument();
  });
});
