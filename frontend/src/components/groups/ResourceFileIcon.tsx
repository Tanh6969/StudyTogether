import { Archive, AudioLines, File, FileCode, FileText, FileType, FileSpreadsheet, Image, Presentation, Video } from 'lucide-react';
import { getResourceFileKind, type ResourceFileKind } from '../../lib/resourceFileKind';

const styles = {
  pdf:         { Icon: FileType,        color: 'light-dark(#B91C1C, var(--ui-danger))', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', label: 'PDF' },
  document:    { Icon: FileText,        color: 'light-dark(#1D4ED8, var(--ui-accent-ink))', background: 'light-dark(#EFF6FF, var(--ui-accent-soft))', label: 'Văn bản' },
  spreadsheet: { Icon: FileSpreadsheet, color: 'light-dark(#047857, var(--ui-success))', background: 'light-dark(#ECFDF5, var(--ui-success-soft))', label: 'Bảng tính' },
  slides:      { Icon: Presentation,    color: 'light-dark(#C2410C, var(--ui-warning))', background: 'light-dark(#FFF7ED, var(--ui-warning-soft))', label: 'Bản trình chiếu' },
  image:       { Icon: Image,           color: 'light-dark(#6D28D9, var(--ui-violet))', background: 'light-dark(#F5F3FF, var(--ui-violet-soft))', label: 'Hình ảnh' },
  video:       { Icon: Video,           color: 'light-dark(#BE185D, var(--ui-violet))', background: 'light-dark(#FDF2F8, var(--ui-violet-soft))', label: 'Video' },
  audio:       { Icon: AudioLines,      color: 'light-dark(#0E7490, var(--ui-accent-ink))', background: 'light-dark(#ECFEFF, var(--ui-accent-soft))', label: 'Âm thanh' },
  archive:     { Icon: Archive,         color: 'light-dark(#92400E, var(--ui-warning))', background: 'light-dark(#FFFBEB, var(--ui-warning-soft))', label: 'Tệp nén' },
  code:        { Icon: FileCode,        color: 'light-dark(#0F766E, var(--ui-success))', background: 'light-dark(#F0FDFA, var(--ui-success-soft))', label: 'Mã hoặc dữ liệu' },
  text:        { Icon: FileText,        color: 'light-dark(#475569, var(--ui-muted))', background: 'light-dark(#F1F5F9, var(--ui-raised))', label: 'Văn bản thuần' },
  generic:     { Icon: File,            color: 'light-dark(#475569, var(--ui-muted))', background: 'light-dark(#F1F5F9, var(--ui-raised))', label: 'Tệp' },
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
