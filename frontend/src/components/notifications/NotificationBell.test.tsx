import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationBell } from './NotificationBell';

const { selectCategory, markAll } = vi.hoisted(() => ({ selectCategory: vi.fn(), markAll: vi.fn() }));
vi.mock('../../contexts/notification-context', () => ({
  useNotifications: () => ({
    notifications: [], unreadCounts: { total: 3, group: 1, goal: 2 },
    isLoading: false, activeCategory: 'all', setActiveCategory: selectCategory,
    markAsRead: vi.fn(), markAllAsRead: markAll,
  }),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Notification dropdown', () => {
  it('has wrapping filter controls, preserves mark-all behavior, and restores focus on Escape', () => {
    render(<MemoryRouter><NotificationBell /></MemoryRouter>);
    const bell = screen.getByRole('button', { name: 'Thông báo' });
    fireEvent.click(bell);
    const panel = screen.getByRole('region', { name: 'Thông báo' });
    expect(bell).toHaveAttribute('aria-expanded', 'true');
    expect(bell).toHaveAttribute('aria-controls', panel.id);
    expect(within(panel).getByRole('button', { name: /Tất cả/ })).toHaveAttribute('aria-pressed', 'true');
    const goal = within(panel).getByRole('button', { name: /Mục tiêu/ });
    fireEvent.click(goal);
    expect(selectCategory).toHaveBeenCalledExactlyOnceWith('goal');
    fireEvent.click(within(panel).getByRole('button', { name: 'Đánh dấu tất cả đã đọc' }));
    expect(markAll).toHaveBeenCalledExactlyOnceWith();
    goal.focus();
    fireEvent.keyDown(goal, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Thông báo' })).not.toBeInTheDocument();
    expect(bell).toHaveFocus();
  });

  it('opens the mobile panel via a portal and dismisses it on outside press', () => {
    const { container } = render(<MemoryRouter><NotificationBell variant="tab" placement="above" /><button>Outside</button></MemoryRouter>);
    const bell = screen.getByRole('button', { name: 'Thông báo' });
    fireEvent.click(bell);
    const panel = screen.getByRole('region', { name: 'Thông báo' });
    expect(container).not.toContainElement(panel);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Outside' }));
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });
});
