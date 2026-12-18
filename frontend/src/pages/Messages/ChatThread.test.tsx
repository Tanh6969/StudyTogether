import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatThread } from './ChatThread';
import { listConversationMessages, sendConversationMessage } from '../../lib/message.api';
import { ApiError, apiClient } from '../../lib/apiClient';
import { confirmAction } from '../../components/ui/appDialog';
import type { Message } from '../../lib/message.types';

const events = vi.hoisted(() => ({ insert: null as null | ((row: Message) => void), refresh: null as null | (() => Promise<void> | void) }));
vi.mock('../../hooks/useChannelMessagesRealtime', () => ({ useChannelMessagesRealtime: (_: string, fn: (row: Message) => void) => { events.insert = fn; } }));
vi.mock('../../hooks/useLiveCollectionRefresh', () => ({ useLiveCollectionRefresh: ({ onRefresh }: { onRefresh: () => Promise<void> | void }) => { events.refresh = onRefresh; } }));
vi.mock('../../hooks/useMessageReactionsRealtime', () => ({ useMessageReactionsRealtime: () => {} }));
vi.mock('../../lib/message.api', () => ({ listConversationMessages: vi.fn(), sendConversationMessage: vi.fn() }));
vi.mock('../../lib/apiClient', () => ({
  ApiError: class extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }, apiClient: { patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('../../components/ui/appDialog', () => ({ confirmAction: vi.fn() }));
vi.mock('../../components/chat/MessageReactions', () => ({ MessageReactions: () => null }));

const row = (id: string, content: string, minute: number, group = 'thread-a', sender = 'friend') => ({
  id, conversation_id: group, sender_id: sender, content, sender: { id: sender, display_name: 'An', username: 'an', avatar_url: null, role: 'user' },
  attachment_path: null, attachment_url: null, created_at: new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString(),
  updated_at: new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString(), reactions: [],
} as Message);
const list = vi.mocked(listConversationMessages);
const send = vi.mocked(sendConversationMessage);

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue({ items: [], next_cursor: null });
});

describe('ChatThread', () => {
  it('loads older pages once, in time order, and searches only loaded history', async () => {
    const newest = row('new', 'Tin mới', 3);
    const older = row('old', 'Tin cũ', 1);
    list.mockResolvedValueOnce({ items: [newest], next_cursor: 'next' })
      .mockResolvedValueOnce({ items: [newest, older], next_cursor: null });
    render(<ChatThread conversationId="thread-a" currentUserId="me" onActivity={vi.fn()} />);
    await screen.findByText('Tin mới');
    fireEvent.click(screen.getByRole('button', { name: 'Tải tin nhắn trước' }));
    await screen.findByText('Tin cũ');
    expect(list).toHaveBeenLastCalledWith('thread-a', 40, 'next');
    expect(screen.getAllByRole('listitem').map((item) => item.querySelector('p')?.textContent)).toEqual(['Tin cũ', 'Tin mới']);
    fireEvent.click(screen.getByRole('button', { name: 'Tìm tin nhắn' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm trong tin nhắn đã tải' }), { target: { value: 'cũ' } });
    expect(screen.queryByText('Tin mới')).not.toBeInTheDocument();
    expect(screen.getByText('1 kết quả trong tin đã tải')).toBeInTheDocument();
  });

  it('uses the persisted reply id, deduplicates realtime and marks each newest item once', async () => {
    const latest = row('other', 'Bạn khỏe không?', 1);
    const posted = { ...row('me-1', 'Mình khỏe', 2, 'thread-a', 'me'), reply_to: { id: 'other', sender_name: 'An', content: 'Bạn khỏe không?', has_attachment: false } };
    list.mockResolvedValueOnce({ items: [latest], next_cursor: null });
    send.mockImplementationOnce(async () => {
      events.insert?.(posted);
      return posted;
    });
    const onActivity = vi.fn();
    render(<ChatThread conversationId="thread-a" currentUserId="me" onActivity={onActivity} />);
    await screen.findByText('Bạn khỏe không?');
    await waitFor(() => expect(onActivity).toHaveBeenCalledWith('other'));
    fireEvent.click(screen.getByRole('button', { name: 'Trả lời tin nhắn' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Soạn tin nhắn' }), { target: { value: 'Mình khỏe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await screen.findByText('Mình khỏe');
    expect(send).toHaveBeenCalledExactlyOnceWith('thread-a', { content: 'Mình khỏe', attachment_path: null, reply_to_id: 'other' });
    expect(screen.getAllByText('Mình khỏe')).toHaveLength(1);
    list.mockResolvedValueOnce({ items: [posted, latest], next_cursor: null });
    await act(async () => { await events.refresh?.(); });
    expect(onActivity.mock.calls.map((call) => call[0])).toEqual(['other', 'me-1']);
  });

  it('keeps the draft on failed send and does not leak a prior thread result', async () => {
    send.mockRejectedValueOnce(new Error('offline'));
    let release!: (page: Awaited<ReturnType<typeof listConversationMessages>>) => void;
    const view = render(<ChatThread conversationId="thread-a" currentUserId="me" onActivity={vi.fn()} />);
    await screen.findByText(/Chưa có tin nhắn/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Soạn tin nhắn' }), { target: { value: 'Tin chưa gửi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Không gửi được tin nhắn');
    expect(screen.getByRole('textbox', { name: 'Soạn tin nhắn' })).toHaveValue('Tin chưa gửi');
    list.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    act(() => { void events.refresh?.(); });
    view.rerender(<ChatThread conversationId="thread-b" currentUserId="me" onActivity={vi.fn()} />);
    await act(async () => { release({ items: [row('late', 'Tin đến muộn', 4)], next_cursor: null }); });
    expect(screen.queryByText('Tin đến muộn')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Soạn tin nhắn' })).toHaveValue('');
  });

  it('clears visible history when the server revokes access to the open thread', async () => {
    list.mockResolvedValueOnce({ items: [row('private', 'Tin phải ẩn', 1)], next_cursor: null });
    render(<ChatThread conversationId="thread-a" currentUserId="me" onActivity={vi.fn()} />);
    await screen.findByText('Tin phải ẩn');
    list.mockRejectedValueOnce(Object.assign(new ApiError(403, 'forbidden'), { status: 403 }));
    await act(async () => { await events.refresh?.(); });
    expect(screen.queryByText('Tin phải ẩn')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Soạn tin nhắn' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Không tải được tin nhắn');
  });

  it('offers edit and delete only for own messages and calls the persisted API', async () => {
    const own = row('owned', 'Tin riêng', 1, 'thread-a', 'me');
    const quoted = { ...row('their', 'Tin của bạn khác', 2), reply_to: { id: 'owned', sender_name: 'Bạn', content: 'Bản trích của tin bị xóa', has_attachment: false } };
    list.mockResolvedValueOnce({ items: [quoted, own], next_cursor: null });
    vi.mocked(apiClient.patch).mockResolvedValueOnce({ ...own, content: 'Tin đã sửa' });
    vi.mocked(apiClient.delete).mockResolvedValueOnce(undefined);
    vi.mocked(confirmAction).mockResolvedValueOnce(true);
    render(<ChatThread conversationId="thread-a" currentUserId="me" onActivity={vi.fn()} />);
    await screen.findByText('Tin riêng');
    expect(screen.getAllByRole('button', { name: 'Sửa tin nhắn' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Sửa tin nhắn' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Nội dung đã sửa' }), { target: { value: 'Tin đã sửa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await screen.findByText('Tin đã sửa');
    expect(apiClient.patch).toHaveBeenCalledWith('/messages/owned', { content: 'Tin đã sửa' });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa tin nhắn' }));
    await waitFor(() => expect(screen.queryByText('Tin đã sửa')).not.toBeInTheDocument());
    expect(apiClient.delete).toHaveBeenCalledWith('/messages/owned');
    expect(screen.queryByText('Bản trích của tin bị xóa')).not.toBeInTheDocument();
  });
});

describe('channel thread', () => {
  it('uses the channel author slot and channel composer while the inbox defaults are unchanged', async () => {
    list.mockResolvedValueOnce({ items: [row('two', 'Tin của bạn học', 2), row('one', 'Nội dung kênh', 1, 'thread-a', 'me')], next_cursor: null });
    const author = vi.fn((message: Message) => <button type="button">Hồ sơ: {message.sender.display_name}</button>);
    const { container } = render(<ChatThread conversationId="thread-a" currentUserId="me" variant="channel" channelName="chung" renderSender={author} />);
    expect((await screen.findByText('Nội dung kênh')).closest('li')).toHaveAttribute('data-self', 'true');
    expect(screen.getByText('Tin của bạn học').closest('li')).not.toHaveAttribute('data-self');
    expect(screen.getAllByRole('button', { name: 'Hồ sơ: An' })).toHaveLength(2);
    expect(screen.getByRole('textbox', { name: 'Soạn tin nhắn cho kênh #chung' })).toBeInTheDocument();
    expect(container.querySelector('.chat-thread')).toHaveAttribute('data-variant', 'channel');
  });

  it('keeps history and search but hides all message mutations if sending is forbidden', async () => {
    list.mockResolvedValueOnce({ items: [row('one', 'Lịch sử kênh', 1, 'thread-a', 'me')], next_cursor: null });
    render(<ChatThread conversationId="thread-a" currentUserId="me" variant="channel" canSend={false} />);
    expect(await screen.findByText('Lịch sử kênh')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tìm tin nhắn trong kênh' })).toBeInTheDocument();
    expect(screen.getByText('Bạn chỉ có quyền xem tin nhắn trong kênh này.')).toBeInTheDocument();
    for (const name of ['Gửi', 'Trả lời tin nhắn', 'Sửa tin nhắn', 'Xóa tin nhắn']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });
});

describe('channel send receipts', () => {
  it('reports one persisted send to the original caller after a channel switch', async () => {
    let finish!: (message: Message) => void;
    send.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const originalCaller = vi.fn();
    const replacement = vi.fn();
    const view = render(<ChatThread conversationId="thread-a" currentUserId="me" variant="channel" onMessageSent={originalCaller} />);
    await screen.findByText(/Chưa có tin nhắn/);
    fireEvent.change(screen.getByRole('textbox', { name: 'Soạn tin nhắn' }), { target: { value: 'Đã gửi lúc chuyển kênh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    expect(send).toHaveBeenCalledTimes(1);
    view.rerender(<ChatThread conversationId="thread-b" currentUserId="me" variant="channel" onMessageSent={replacement} />);
    const posted = row('sent', 'Đã gửi lúc chuyển kênh', 2, 'thread-a', 'me');
    await act(async () => { finish(posted); });
    expect(originalCaller).toHaveBeenCalledExactlyOnceWith(posted);
    expect(replacement).not.toHaveBeenCalled();
    expect(screen.queryByText('Đã gửi lúc chuyển kênh')).not.toBeInTheDocument();
  });
});
