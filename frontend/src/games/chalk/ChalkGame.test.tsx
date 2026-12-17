import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ChalkGame } from './ChalkGame';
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
  await user.click(screen.getByRole('button', { name: 'Tự nhập' }));
  expect(screen.getByRole('button', { name: 'Dùng 0 từ này' })).toBeDisabled();
  await user.type(screen.getByRole('textbox', { name: 'Bộ từ tự nhập' }), 'Hình học, hinh hoc;{enter}Tích phân');
  await user.click(screen.getByRole('button', { name: 'Dùng 2 từ này' }));
  expect(game.updateSettings).toHaveBeenCalledWith({ manualWords: [
    { word: 'Hình học', difficulty: 2 }, { word: 'Tích phân', difficulty: 2 },
  ], packs: ['manual'] });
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
