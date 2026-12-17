import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StudySelect } from './StudySelect';

const options = [
  { value: 'new', label: 'Mới nhất' },
  { value: 'disabled', label: 'Không khả dụng', disabled: true },
  { value: 'old', label: 'Cũ nhất' },
  { value: 'name', label: 'Tên A–Z' },
];
describe('StudySelect', () => {
  it('opens a branded listbox, skips disabled options, and commits with keyboard', () => {
    const onChange = vi.fn();
    render(<StudySelect label="Sắp xếp" value="new" onChange={onChange} options={options} />);
    const control = screen.getByRole('combobox', { name: 'Sắp xếp' });
    expect(control).toHaveTextContent('Mới nhất');
    control.focus();
    fireEvent.keyDown(control, { key: 'Enter' });
    const list = screen.getByRole('listbox');
    expect(list).toHaveClass('ui-popover');
    expect(within(list).getByRole('option', { name: 'Mới nhất' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(control, { key: 'ArrowDown' });
    expect(control).toHaveAttribute('aria-activedescendant', within(list).getByRole('option', { name: 'Cũ nhất' }).id);
    fireEvent.keyDown(control, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledExactlyOnceWith('old');
    expect(list).not.toBeInTheDocument();
    expect(control).toHaveFocus();
  });

  it('closes without a selection on Escape or outside clicks', () => {
    const onChange = vi.fn();
    render(<><button type="button">Bên ngoài</button><StudySelect label="Sắp xếp" value="old" onChange={onChange} options={options} /></>);
    const control = screen.getByRole('combobox');
    fireEvent.click(control);
    fireEvent.keyDown(control, { key: 'End' });
    fireEvent.keyDown(control, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.click(control);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Bên ngoài' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
