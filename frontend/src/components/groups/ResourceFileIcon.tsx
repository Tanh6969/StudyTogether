import { Archive, AudioLines, File, FileCode, FileText, FileType, FileSpreadsheet, Image, Presentation, Video } from 'lucide-react';
import { getResourceFileKind, type ResourceFileKind } from '../../lib/resourceFileKind';

const styles = {
  pdf:         { Icon: FileType,        color: '#B91C1C', background: '#FEF2F2', label: 'PDF' },
  document:    { Icon: FileText,        color: '#1D4ED8', background: '#EFF6FF', label: 'Văn bản' },
  spreadsheet: { Icon: FileSpreadsheet, color: '#047857', background: '#ECFDF5', label: 'Bảng tính' },
  slides:      { Icon: Presentation,    color: '#C2410C', background: '#FFF7ED', label: 'Bản trình chiếu' },
  image:       { Icon: Image,           color: '#6D28D9', background: '#F5F3FF', label: 'Hình ảnh' },
  video:       { Icon: Video,           color: '#BE185D', background: '#FDF2F8', label: 'Video' },
  audio:       { Icon: AudioLines,      color: '#0E7490', background: '#ECFEFF', label: 'Âm thanh' },
  archive:     { Icon: Archive,         color: '#92400E', background: '#FFFBEB', label: 'Tệp nén' },
  code:        { Icon: FileCode,        color: '#0F766E', background: '#F0FDFA', label: 'Mã hoặc dữ liệu' },
  text:        { Icon: FileText,        color: '#475569', background: '#F1F5F9', label: 'Văn bản thuần' },
  generic:     { Icon: File,            color: '#475569', background: '#F1F5F9', label: 'Tệp' },
} satisfies Record<ResourceFileKind, { Icon: typeof File; color: string; background: string; label: string }>;

export function ResourceFileIcon({ name, fileType }: { name: string; fileType: string | null }) {
  const { Icon, color, background, label } = styles[getResourceFileKind(name, fileType)];
  return (
    <span role="img" aria-label={label} title={label} style={{
      width: 36, height: 36, borderRadius: 8, display: 'inline-grid',
      placeItems: 'center', flexShrink: 0, color, background,
    }}>
      <Icon size={20} aria-hidden="true" />
    </span>
  );
}
