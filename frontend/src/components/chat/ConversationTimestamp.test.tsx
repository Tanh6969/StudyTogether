import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ConversationTimestamp } from './ConversationTimestamp';

it('shows an accessible, full local date and 24-hour time for the original event', () => {
  const stamp = '2026-12-17T17:05:09.123Z';
  const date = new Date(stamp);
  const two = (value: number) => String(value).padStart(2, '0');
  const visible = `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} · ${two(date.getHours())}:${two(date.getMinutes())}`;
  render(<ConversationTimestamp value={stamp} />);
  const time = screen.getByText(visible);
  expect(time.tagName).toBe('TIME');
  expect(time).toHaveAttribute('datetime', stamp);
});

it.each([undefined, null, '', 'invalid'])('never substitutes the current time for %s', (value) => {
  const { container } = render(<ConversationTimestamp value={value} />);
  expect(container.querySelector('time')).toBeNull();
  expect(container).toBeEmptyDOMElement();
});
