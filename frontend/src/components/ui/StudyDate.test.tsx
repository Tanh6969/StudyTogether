import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';
import { StudyDate } from './StudyDate';

describe('StudyDate', () => {
  it('supports discoverable ISO typing and rejects invalid and out-of-range dates without overwriting value', () => {
    const onChange = vi.fn();
    render(<StudyDate id="due" label="Hạn chót" value="2026-02-13" onChange={onChange} min="2026-02-01" max="2026-03-04" required />);
    const input = screen.getByRole('textbox', { name: 'Hạn chót' });
    expect(input).toHaveValue('2026-02-13');
    expect(input).toHaveAttribute('id', 'due');
    fireEvent.change(input, { target: { value: '2026-02-29' } });
    expect(input).toBeInvalid();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '2026-03-05' } });
    expect(input).toBeInvalid();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '2026-03-03' } });
    expect(input).toBeValid();
    expect(onChange).toHaveBeenCalledWith('2026-03-03');
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toBeInvalid();
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('uses a roving active date without changing focus, including across month boundaries', async () => {
    const user = userEvent.setup();
    function Field() {
      const [value, setValue] = useState('2026-01-31');
      return <StudyDate label="Ngày thử" value={value} onChange={setValue} />;
    }
    render(<Field />);
    const trigger = screen.getByRole('combobox', { name: 'Mở lịch: Ngày thử' });
    await user.click(trigger);
    expect(trigger).toHaveFocus();
    expect(screen.getByRole('grid')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}{Enter}');
    expect(screen.getByRole('textbox', { name: 'Ngày thử' })).toHaveValue('2026-02-01');
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('keeps the popover inside the parent modal and Escape dismisses only the calendar first', async () => {
    const user = userEvent.setup();
    const closeModal = vi.fn();
    render(<Modal title="Sửa kế hoạch" isOpen onClose={closeModal}>
      <StudyDate label="Ngày kết thúc" value="2026-12-10" min="2026-12-10" max="2026-12-12" onChange={vi.fn()} />
    </Modal>);
    const dialog = screen.getByRole('dialog', { name: 'Sửa kế hoạch' });
    const trigger = within(dialog).getByRole('combobox');
    await user.click(trigger);
    const grid = within(dialog).getByRole('grid');
    expect(within(grid).getByRole('gridcell', { selected: true })).toHaveAttribute('aria-label', expect.stringContaining('10'));
    expect(screen.getByRole('button', { name: 'Tháng trước' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tháng sau' })).toBeDisabled();
    await user.keyboard('{ArrowLeft}');
    expect(trigger.getAttribute('aria-activedescendant')).toMatch(/2026-12-10$/);
    await user.keyboard('{Escape}');
    expect(closeModal).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
    expect(within(dialog).queryByRole('grid')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(closeModal).toHaveBeenCalledOnce();
  });
});
