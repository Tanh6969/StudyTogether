import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { DialogSurface, Modal } from './Modal';
import { confirmAction, promptAction } from './appDialog';

afterEach(cleanup);

describe('application dialogs', () => {
  it('traps keyboard focus and restores it to the trigger after Escape', () => {
    function Example() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Mở</button><Modal isOpen={open} title="Kiểm tra" onClose={() => setOpen(false)}><button>Cuối</button></Modal></>;
    }
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Mở' });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Kiểm tra' });
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(within(dialog).getByRole('button', { name: 'Cuối' })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(within(dialog).getByRole('button', { name: 'Đóng hộp thoại' })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(dialog).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('only dismisses the top dialog and never dismisses a busy surface', () => {
    const closeOuter = vi.fn();
    const closeInner = vi.fn();
    const { rerender } = render(
      <>
        <DialogSurface label="Ngoài" onClose={closeOuter}>Nội dung</DialogSurface>
        <DialogSurface label="Trong" onClose={closeInner} dismissible={false}>Đang lưu</DialogSurface>
      </>,
    );
    let inner = screen.getByRole('dialog', { name: 'Trong' });
    expect(inner).toHaveFocus();
    fireEvent.keyDown(inner, { key: 'Escape' });
    fireEvent.mouseDown(inner.parentElement!);
    expect(closeOuter).not.toHaveBeenCalled();
    expect(closeInner).not.toHaveBeenCalled();
    rerender(
      <>
        <DialogSurface label="Ngoài" onClose={closeOuter}>Nội dung</DialogSurface>
        <DialogSurface label="Trong" onClose={closeInner}>Đã lưu</DialogSurface>
      </>,
    );
    inner = screen.getByRole('dialog', { name: 'Trong' });
    fireEvent.keyDown(inner, { key: 'Escape' });
    expect(closeInner).toHaveBeenCalledOnce();
    expect(closeOuter).not.toHaveBeenCalled();
  });
  it('resolves cancel and confirm separately and focuses the safe option', async () => {
    let result!: Promise<boolean>;
    await act(async () => { result = confirmAction('Xóa nội dung?'); });
    expect(screen.getByRole('button', { name: 'Hủy' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await expect(result).resolves.toBe(false);
    await act(async () => { result = confirmAction('Xóa nội dung?'); });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await expect(result).resolves.toBe(true);
  });

  it('preserves a prompt initial value, rejects empty values and trims saves', async () => {
    let result!: Promise<string | null>;
    await act(async () => { result = promptAction('Tên mới', 'Tên cũ'); });
    const input = screen.getByRole('textbox', { name: 'Tên mới' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Tên cũ');
    fireEvent.change(input, { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Lưu' })).toBeDisabled();
    fireEvent.change(input, { target: { value: '  Ôn tập  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await expect(result).resolves.toBe('Ôn tập');
  });
});
