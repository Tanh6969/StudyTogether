import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { MessagesPage } from './MessagesPage';
import * as inbox from '../../lib/inbox.api';
import type { InboxConversation } from '../../lib/inbox.api';

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'self' } }) }));
vi.mock('../../hooks/useLiveCollectionRefresh', () => ({ useLiveCollectionRefresh: () => {} }));
vi.mock('./ChatThread', () => ({
  ChatThread: ({ conversationId, onActivity }: { conversationId: string; onActivity: (id?: string) => void }) =>
    <section aria-label="Nội dung tin nhắn"><p>{conversationId}</p><button onClick={() => onActivity('message-1')}>Đã hiển thị tin</button></section>,
}));
vi.mock('../../lib/inbox.api', () => ({
  listInbox: vi.fn(), getInboxThread: vi.fn(), searchChatPeople: vi.fn(), openDirect: vi.fn(), createChatGroup: vi.fn(),
  renameChatGroup: vi.fn(), addChatMembers: vi.fn(), removeChatMember: vi.fn(), markInboxRead: vi.fn(),
}));

const self = { id: 'self', username: 'toi', display_name: 'Tôi', avatar_url: null };
const lan = { id: 'lan', username: 'lan', display_name: 'Lan', avatar_url: null };
const minh = { id: 'minh', username: 'minh', display_name: 'Minh', avatar_url: null };
const direct: InboxConversation = {
  id: 'dm-1', type: 'direct', name: null, created_by: self.id,
  created_at: '2026-12-17T13:00:00Z', updated_at: '2026-12-17T13:00:00Z',
  participants: [self, lan], unread_count: 2, last_message: null,
};
function renderInbox(route = '/messages') {
  return render(<MemoryRouter initialEntries={[route]}><Routes>
    <Route path="/messages" element={<MessagesPage />} />
    <Route path="/messages/:conversationId" element={<MessagesPage />} />
  </Routes></MemoryRouter>);
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(inbox.listInbox).mockResolvedValue([direct]);
  vi.mocked(inbox.getInboxThread).mockRejectedValue(new Error('not found'));
  vi.mocked(inbox.markInboxRead).mockResolvedValue(undefined);
});
it('opens a private thread and acknowledges only the message the pane has shown', async () => {
  renderInbox();
  fireEvent.click(await screen.findByRole('link', { name: /Lan/ }));
  const chat = await screen.findByRole('region', { name: 'Nội dung tin nhắn' });
  expect(within(chat).getByText('dm-1')).toBeInTheDocument();
  expect(inbox.markInboxRead).not.toHaveBeenCalled();
  fireEvent.click(within(chat).getByRole('button', { name: 'Đã hiển thị tin' }));
  expect(inbox.markInboxRead).toHaveBeenCalledWith('dm-1', 'message-1');
});
it('does not open a thread absent from the caller’s inbox', async () => {
  renderInbox('/messages/not-shared');
  expect(await screen.findByText('Không thể mở cuộc trò chuyện này.')).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Nội dung tin nhắn' })).not.toBeInTheDocument();
});
it('creates a distinct group chat from selected people and a name', async () => {
  const group: InboxConversation = { ...direct, id: 'group-1', type: 'group_chat', name: 'Ôn SQL', participants: [self, lan, minh] };
  vi.mocked(inbox.searchChatPeople).mockResolvedValue([lan, minh]);
  vi.mocked(inbox.createChatGroup).mockImplementation(async () => {
    vi.mocked(inbox.listInbox).mockResolvedValue([group, direct]);
    return group;
  });
  renderInbox();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm chat' }));
  const dialog = screen.getByRole('dialog', { name: 'Tạo nhóm chat' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Tên nhóm chat' }), { target: { value: 'Ôn SQL' } });
  fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Tìm người dùng' }), { target: { value: 'la' } });
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Lan/ }));
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Minh/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo nhóm chat' }));
  expect(inbox.createChatGroup).toHaveBeenCalledWith('Ôn SQL', ['lan', 'minh']);
  const region = await screen.findByRole('region', { name: 'Nội dung tin nhắn' });
  expect(within(region).getByText('group-1')).toBeInTheDocument();
});

it('resolves an authorized older conversation outside the first inbox page', async () => {
  vi.mocked(inbox.getInboxThread).mockResolvedValue({ ...direct, id: 'older' });
  renderInbox('/messages/older');
  expect(await screen.findByText('older')).toBeVisible();
  expect(inbox.getInboxThread).toHaveBeenCalledWith('older', expect.any(AbortSignal));
});
