import { X } from 'lucide-react';
import './chatOverlays.css';

interface Props { previewUrl: string; onRemove: () => void; disabled?: boolean }

/** The caller continues to own and revoke the preview's object URL. */
export function SelectedImagePreview({ previewUrl, onRemove, disabled }: Props) {
  return (
    <div className="chat-attachment__selected">
      <img src={previewUrl} alt="Ảnh sẽ được gửi" />
      <button type="button" className="chat-overlay-icon" onClick={onRemove} disabled={disabled}
        aria-label="Bỏ chọn ảnh" title="Bỏ chọn ảnh">
        <X aria-hidden="true" size={15} />
      </button>
    </div>
  );
}
