import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ChalkGame } from './ChalkGame';
import { generateWordPack } from '../../lib/activity.api';
import { createInitialState, toPublic } from './engine/engine';
import type { ChalkGameApi } from './useChalkGame';

vi.mock('../../lib/activity.api', () => ({ generateWordPack: vi.fn() }));
vi.mock('./ChalkCanvas', () => ({ ChalkCanvas: () => null, BOARD_H: 450, BOARD_W: 800 }));

function gameApi(state = createInitialState()): ChalkGameApi {
  return {
    isHost: true, hostId: 'a', state: toPublic(state),
    myWord: null, myOptions: null, strokes: [], live: {},
    chalkLeft: 1, closeCallAt: 0, blockedMessage: null,
    hostToLocal: (at) => at,
    start: vi.fn(), restart: vi.fn(), cancel: vi.fn(), updateSettings: vi.fn(), pickWord: vi.fn(),
    guess: vi.fn(), reportText: vi.fn(), strokeMove: vi.fn(), strokeEnd: vi.fn(() => []),
    undo: vi.fn(), clear: vi.fn(), useChalk: vi.fn(),
  };
}
const props = { roomId: 'room', currentUserId: 'a', people: {}, isManager: false, isParticipant: true,
  onJoin: vi.fn(), onLeave: vi.fn(), onEnd: vi.fn(), onExit: vi.fn() };

it('lets the host save a manual deck without replacing the AI deck', async () => {
  const game = gameApi();
  const user = userEvent.setup();
  render(<ChalkGame game={game} {...props} />);
  const trigger = screen.getByRole('button', { name: 'Tự nhập' });
  await user.click(trigger);
  const dialog = screen.getByRole('dialog', { name: 'Bộ từ tự nhập' });
  const draft = within(dialog).getByRole('textbox', { name: 'Danh sách từ' });
  expect(draft).toHaveFocus();
  expect(within(dialog).getByRole('button', { name: 'Dùng 0 từ này' })).toBeDisabled();
  await user.type(draft, 'Bản chưa lưu');
  await user.keyboard('{Escape}');
  expect(game.updateSettings).not.toHaveBeenCalled();
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  expect(screen.getByRole('textbox', { name: 'Danh sách từ' })).toHaveValue('');
  await user.type(screen.getByRole('textbox', { name: 'Danh sách từ' }), 'Hình học, hinh hoc;{enter}Tích phân');
  await user.click(screen.getByRole('button', { name: 'Dùng 2 từ này' }));
  expect(game.updateSettings).toHaveBeenCalledWith({ manualWords: [
    { word: 'Hình học', difficulty: 2 }, { word: 'Tích phân', difficulty: 2 },
  ], packs: ['manual'] });
});

it('previews AI words in a separate dialog with focus and enforces the six-term minimum', async () => {
  const words = ['Hình học', 'Gia tốc', 'Hàm số', 'Tích phân', 'Đại số', 'Xác suất', 'Đạo hàm']
    .map(word => ({ word, difficulty: 2 as const }));
  vi.mocked(generateWordPack).mockResolvedValueOnce({ topic: 'Ôn tập Toán', words });
  const game = gameApi();
  const user = userEvent.setup();
  render(<ChalkGame game={game} {...props} />);
  const trigger = screen.getByRole('button', { name: 'Ôn bài' });
  await user.click(trigger);
  const dialog = await screen.findByRole('dialog', { name: 'Bộ từ Ôn bài' });
  expect(within(dialog).getByRole('button', { name: 'Hủy' })).toHaveFocus();
  await user.click(within(dialog).getByRole('button', { name: 'Bỏ từ Hình học' }));
  expect(within(dialog).getByRole('button', { name: 'Dùng 6 từ này' })).toBeEnabled();
  await user.click(within(dialog).getByRole('button', { name: 'Bỏ từ Gia tốc' }));
  expect(within(dialog).getByRole('button', { name: 'Dùng 5 từ này' })).toBeDisabled();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(game.updateSettings).not.toHaveBeenCalled();
});

it('prevents guests from opening either deck editor', () => {
  render(<ChalkGame game={{ ...gameApi(), isHost: false }} {...props} />);
  expect(screen.getByRole('button', { name: 'Tự nhập' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Ôn bài' })).toBeDisabled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('counts down from the host-aligned deadline through answer reveal', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(50_000);
    const game = gameApi({ ...createInitialState(), phase: 'turn_end', phaseStartedAt: 49_000, phaseEndsAt: 54_000 });
    game.hostToLocal = (at) => at - 1000;
    render(<ChalkGame game={game} {...props} />);
    expect(screen.getByRole('timer', { name: 'Còn 3 giây' })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(3100));
    expect(screen.getByRole('timer', { name: 'Còn 0 giây' })).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it('reserves the lobby for setup and shows original timestamps in the active guess log', () => {
  const { rerender } = render(<ChalkGame game={gameApi()} {...props} />);
  const start = screen.getByRole('button', { name: 'Vào chơi' });
  expect(start.closest('.chalk-lobby-actions')).not.toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Câu đoán' })).not.toBeInTheDocument();

  const at = Date.parse('2026-12-17T17:15:00Z');
  const game = gameApi({ ...createInitialState(), phase: 'drawing', feed: [
    { id: 1, userId: 'a', text: 'Quả táo', kind: 'guess', at },
  ] });
  rerender(<ChalkGame game={game} {...props} />);
  expect(screen.getByText(/Quả táo/).parentElement?.querySelector('time'))
    .toHaveAttribute('datetime', '2026-12-17T17:15:00.000Z');
});
