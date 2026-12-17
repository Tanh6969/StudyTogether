import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MessageReactions } from './MessageReactions';

afterEach(cleanup);
describe('message reaction picker', () => {
  it('opens in a portal, navigates by arrow keys and returns focus after choosing', () => {
    const onSelect = vi.fn();
    const { container } = render(<MessageReactions reactions={[]} isSelf={false} onSelect={onSelect} dark />);
    const trigger = screen.getByRole('button', { name: 'Thêm cảm xúc' });
    fireEvent.click(trigger);
    const picker = screen.getByRole('group', { name: 'Chọn cảm xúc' });
    expect(container).not.toContainElement(picker);
    expect(picker).toHaveClass('chat-overlay--dark');
    const first = within(picker).getByRole('button', { name: 'Thích' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const heart = within(picker).getByRole('button', { name: 'Yêu thích' });
    expect(heart).toHaveFocus();
    fireEvent.click(heart);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('❤️');
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('labels existing reactions and does not apply any reaction on Escape', () => {
    const onSelect = vi.fn();
    render(<MessageReactions reactions={[{emoji:'👍',count:3,reacted_by_me:true}]} isSelf onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: 'Thích, 3' })).toHaveAttribute('aria-pressed', 'true');
    const trigger = screen.getByRole('button', { name: 'Thêm cảm xúc' });
    fireEvent.click(trigger);
    const rage = screen.getByRole('button', { name: 'Phẫn nộ' });
    rage.focus();
    fireEvent.keyDown(rage, {key:'Escape'});
    expect(onSelect).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });
});
