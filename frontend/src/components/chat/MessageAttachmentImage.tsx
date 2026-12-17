import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { getMessageAttachmentUrl } from '../../lib/attachment.api';
import './chatOverlays.css';

interface Props { messageId: string; initialUrl?: string | null }

/** Image URLs stay ephemeral and are requested via the authorized message endpoint. */
export function MessageAttachmentImage({ messageId, initialUrl }: Props) {
  const [url, setUrl] = useState<string | null>(initialUrl || null);
  const [failed, setFailed] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setIsOpen(false); openButton.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    setFailed(false);
    setIsOpen(false);
    if (initialUrl) { setUrl(initialUrl); return; }
    let current = true;
    setUrl(null);
    getMessageAttachmentUrl(messageId).then(
      (result) => { if (current) setUrl(result.url); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [messageId, initialUrl]);

  useEffect(() => {
    if (!isOpen || failed || !url) return;
    closeButton.current?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      else if (event.key === 'Tab') { event.preventDefault(); closeButton.current?.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen, failed, url, close]);

  if (failed) return <p className="chat-attachment__status">Không thể tải ảnh.</p>;

  if (!url) return <div className="chat-attachment__placeholder" role="status" aria-label="Đang tải ảnh" />;

  return (
    <>
      <button ref={openButton} type="button" className="chat-attachment__thumbnail" aria-label="Mở hình ảnh đính kèm"
        aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
        <img src={url} alt="Hình ảnh đính kèm" onError={() => { setFailed(true); setIsOpen(false); }} />
      </button>
      {isOpen && createPortal(
        <div className="chat-lightbox" role="dialog" aria-modal="true" aria-label="Hình ảnh đính kèm"
          onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
          <figure className="chat-lightbox__figure">
            <div className="chat-lightbox__header">
              <span>Hình ảnh đính kèm</span>
              <button ref={closeButton} type="button" className="chat-overlay-icon" onClick={close} aria-label="Đóng ảnh">
                <X aria-hidden="true" size={20} />
              </button>
            </div>
            <img src={url} alt="Hình ảnh đính kèm" />
          </figure>
        </div>, document.body
      )}
    </>
  );
}
