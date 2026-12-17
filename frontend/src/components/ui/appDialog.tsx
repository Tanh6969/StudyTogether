import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Modal } from './Modal';

let isShowing = false;

function openAction(message: string, initial?: string): Promise<string | null> {
  if (isShowing) return Promise.resolve(null);
  isShowing = true;
  const mount = document.createElement('div');
  document.body.append(mount);
  const root = createRoot(mount);
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      root.unmount();
      mount.remove();
      isShowing = false;
      resolve(value);
    };
    root.render(<ActionDialog message={message} initial={initial} finish={finish} />);
  });
}

function ActionDialog({ message, initial, finish }: {
  message: string;
  initial?: string;
  finish: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial ?? '');
  return <Modal isOpen onClose={() => finish(null)} title={initial === undefined ? 'Xác nhận thao tác' : message}>
    <form className="app-dialog-form" onSubmit={event => {
      event.preventDefault();
      if (initial === undefined || value.trim()) finish(value.trim());
    }}>
      {initial === undefined ? <p>{message}</p> : (
        <input aria-label={message} value={value} onChange={event => setValue(event.target.value)} data-dialog-initial-focus />
      )}
      <div className="app-dialog-actions">
        <button type="button" onClick={() => finish(null)} data-dialog-initial-focus={initial === undefined ? '' : undefined}>Hủy</button>
        <button type="submit" disabled={initial !== undefined && !value.trim()}>{initial === undefined ? 'Xác nhận' : 'Lưu'}</button>
      </div>
    </form>
  </Modal>;
}

export async function confirmAction(message: string): Promise<boolean> {
  return (await openAction(message)) !== null;
}

export function promptAction(message: string, initial = ''): Promise<string | null> {
  return openAction(message, initial);
}
