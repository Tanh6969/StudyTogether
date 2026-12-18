import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GroupChannelPane } from './GroupChannelPane';
import type { Channel } from '../../lib/channel.types';

vi.mock('../Messages/ChatThread', () => ({
  ChatThread: (props: { conversationId: string; channelName: string; canSend: boolean; renderSender: (message: unknown) => React.ReactNode }) => (
    <div data-testid="shared-chat">
      <span>{props.conversationId}:{props.channelName}:{props.canSend ? 'write' : 'read'}</span>
      {props.renderSender({ sender_id: 'peer', sender: { id: 'peer', display_name: 'Lan', username: 'lan', role: 'moderator' } })}
    </div>
  ),
}));
vi.mock('./ChannelMemberActions', () => ({
  ChannelMemberActions: ({ person }: { person: { id: string } }) => <button>{person.id}</button>,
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
  it('does not mount a thread before the channel or signed-in user is known', () => {
    const { rerender } = render(<GroupChannelPane channel={{ ...channel, conversation_id: null }} loading={false} currentUserId="me" />);
    expect(screen.queryByTestId('shared-chat')).not.toBeInTheDocument();
    rerender(<GroupChannelPane channel={channel} loading={false} currentUserId={null} />);
    expect(screen.queryByTestId('shared-chat')).not.toBeInTheDocument();
  });
});
