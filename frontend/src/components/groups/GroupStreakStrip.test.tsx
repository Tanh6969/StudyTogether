import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGroupStreak, recordGroupMilestone } from '../../lib/rewards';
import { GroupStreakStrip } from './GroupStreakStrip';

vi.mock('../../lib/rewards', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/rewards')>(),
  getGroupStreak: vi.fn(),
  recordGroupMilestone: vi.fn(),
}));

const empty = {
  streak: 0, total_milestones: 0, current_week_key: '2026-W51',
  current_week_recorded: false, next_tier: 1, next_tier_items: ['ring-sky'],
  recent: [],
};

function renderStrip(isManager: boolean) {
  render(<MemoryRouter><GroupStreakStrip groupId="group-local" isManager={isManager} /></MemoryRouter>);
}

describe('themed group streak surface', () => {
  beforeEach(() => vi.resetAllMocks());

  it('uses a themed surface for the empty streak and preserves member-only permissions', async () => {
    vi.mocked(getGroupStreak).mockResolvedValueOnce(empty);
    renderStrip(false);
    const panel = await screen.findByRole('region', { name: 'Chuỗi nhóm' });
    expect(panel).toHaveClass('group-streak');
    expect(panel).not.toHaveStyle({ background: 'white' });
    expect(within(panel).getByText('Chưa có chuỗi')).toHaveClass('group-streak__title');
    expect(within(panel).getByRole('link', { name: 'Phần thưởng' })).toHaveAttribute('href', '/settings');
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps the weekly recording action and the success tone on the same surface', async () => {
    vi.mocked(getGroupStreak).mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...empty, streak: 1, total_milestones: 1, current_week_recorded: true });
    vi.mocked(recordGroupMilestone).mockResolvedValueOnce({
      milestone: { id: 'week-local', group_id: 'group-local', week_key: '2026-W51', note: '', recorded_by: null, created_at: '2026-12-17' },
      streak: 1, unlocked: ['ring-sky'],
    });
    renderStrip(true);
    await userEvent.click(await screen.findByRole('button', { name: 'Ghi nhận mốc tuần này' }));
    expect(recordGroupMilestone).toHaveBeenCalledExactlyOnceWith('group-local');
    expect(await screen.findByText('Tuần này đã ghi nhận')).toHaveClass('group-streak__success');
    expect(screen.getByText('Chuỗi nhóm: 1 tuần')).toBeInTheDocument();
    expect(screen.getByText('Vòng xanh')).toBeInTheDocument();
  });
});
