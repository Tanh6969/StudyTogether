import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { ChannelMemberActions } from './ChannelMemberActions';
import { createChatGroup, openDirect, searchChatPeople, type InboxConversation } from '../../lib/inbox.api';

vi.mock('../../lib/inbox.api', () => ({
  createChatGroup: vi.fn(), openDirect: vi.fn(), searchChatPeople: vi.fn(),
}));

const lan = { id: 'lan', username: 'lan', display_name: 'Lan', avatar_url: null };
const minh = { id: 'minh', username: 'minh', display_name: 'Minh', avatar_url: null };
function Destination() {
  const { id } = useParams();
  return <h1>{id}</h1>;
}
function setup(currentUserId = 'self') {
  render(<MemoryRouter><Routes>
    <Route path="/" element={<ChannelMemberActions person={lan} currentUserId={currentUserId} />} />
    <Route path="/messages/:id" element={<Destination />} />
  </Routes></MemoryRouter>);
}
const trigger = () => screen.getByRole('button', { name: 'Tùy chọn cho Lan' });

beforeEach(() => vi.resetAllMocks());

it('renders a non-interactive avatar for self', () => {
  setup('lan');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('supports keyboard navigation and Escape focus restoration', () => {
  setup();
  trigger().focus();
  fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
  const direct = screen.getByRole('menuitem', { name: 'Nhắn riêng' });
  expect(direct).toHaveFocus();
  fireEvent.keyDown(direct, { key: 'ArrowDown' });
  expect(screen.getByRole('menuitem', { name: 'Tạo nhóm chat' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(trigger()).toHaveFocus();
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

it('opens a private thread once despite repeated activation', async () => {
  let resolve!: (value: { id: string }) => void;
  vi.mocked(openDirect).mockImplementation(() => new Promise(done => { resolve = done; }));
  setup();
  fireEvent.click(trigger());
  const direct = screen.getByRole('menuitem', { name: 'Nhắn riêng' });
  fireEvent.click(direct);
  fireEvent.click(direct);
  expect(openDirect).toHaveBeenCalledExactlyOnceWith('lan');
  resolve({ id: 'dm-lan' });
  expect(await screen.findByRole('heading', { name: 'dm-lan' })).toBeInTheDocument();
});

it('leaves direct-message errors inline with the menu still open', async () => {
  vi.mocked(openDirect).mockRejectedValue(new Error('network'));
  setup();
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole('menuitem', { name: 'Nhắn riêng' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Không thể mở cuộc trò chuyện');
  expect(screen.getByRole('menu')).toBeInTheDocument();
});

it('preselects the member, allows removal, and only creates after explicit submission', async () => {
  vi.mocked(searchChatPeople).mockResolvedValue([lan, minh]);
  vi.mocked(createChatGroup).mockResolvedValue({ id: 'chat-group' } as InboxConversation);
  setup();
  fireEvent.click(trigger());
  fireEvent.click(screen.getByRole('menuitem', { name: 'Tạo nhóm chat' }));
  const dialog = screen.getByRole('dialog', { name: 'Tạo nhóm chat' });
  const submit = within(dialog).getByRole('button', { name: 'Tạo nhóm chat' });
  expect(within(dialog).getByRole('button', { name: 'Bỏ chọn Lan' })).toBeInTheDocument();
  expect(createChatGroup).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Bỏ chọn Lan' }));
  expect(within(dialog).queryByRole('button', { name: 'Bỏ chọn Lan' })).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Tên nhóm chat' }), { target: { value: 'Ôn SQL' } });
  fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Tìm người dùng' }), { target: { value: 'la' } });
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Lan/ }));
  expect(submit).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Minh/ }));
  expect(createChatGroup).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(createChatGroup).toHaveBeenCalledExactlyOnceWith('Ôn SQL', ['lan', 'minh']));
  expect(await screen.findByRole('heading', { name: 'chat-group' })).toBeInTheDocument();
});
