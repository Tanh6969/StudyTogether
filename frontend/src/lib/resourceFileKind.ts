const extensions = {
  pdf: ['pdf'],
  document: ['doc', 'docx', 'odt', 'rtf', 'pages'],
  spreadsheet: ['xls', 'xlsx', 'xlsm', 'ods', 'csv', 'tsv', 'numbers'],
  slides: ['ppt', 'pptx', 'pps', 'ppsx', 'odp', 'key'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'heic', 'bmp', 'avif', 'tif', 'tiff'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'],
  audio: ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'opus'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz'],
  code: ['html', 'css', 'js', 'ts', 'tsx', 'py', 'java', 'json', 'xml', 'sql', 'yaml', 'yml'],
  text: ['txt', 'md', 'log'],
} as const;

export type ResourceFileKind = keyof typeof extensions | 'generic';

const kindByExtension = new Map<string, ResourceFileKind>(
  Object.entries(extensions).flatMap(([kind, values]) =>
    values.map((extension) => [extension, kind as ResourceFileKind] as const)),
);

const kindByMime = new Map<string, ResourceFileKind>([
  ['application/pdf', 'pdf'],
  ['application/msword', 'document'],
  ['application/rtf', 'document'],
  ['text/rtf', 'document'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'document'],
  ['application/vnd.oasis.opendocument.text', 'document'],
  ['application/vnd.ms-excel', 'spreadsheet'],
  ['application/vnd.ms-excel.sheet.macroenabled.12', 'spreadsheet'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'spreadsheet'],
  ['application/vnd.oasis.opendocument.spreadsheet', 'spreadsheet'],
  ['text/csv', 'spreadsheet'],
  ['text/tab-separated-values', 'spreadsheet'],
  ['application/vnd.ms-powerpoint', 'slides'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'slides'],
  ['application/vnd.openxmlformats-officedocument.presentationml.slideshow', 'slides'],
  ['application/vnd.oasis.opendocument.presentation', 'slides'],
  ['application/zip', 'archive'],
  ['application/x-zip-compressed', 'archive'],
  ['application/vnd.rar', 'archive'],
  ['application/x-rar-compressed', 'archive'],
  ['application/x-7z-compressed', 'archive'],
  ['application/x-tar', 'archive'],
  ['application/gzip', 'archive'],
  ['application/json', 'code'],
  ['application/xml', 'code'],
  ['text/xml', 'code'],
  ['text/html', 'code'],
  ['text/css', 'code'],
  ['text/javascript', 'code'],
  ['application/javascript', 'code'],
  ['text/markdown', 'text'],
]);

// Display metadata only. Authorization and handling never depend on this label.
export function getResourceFileKind(name: string, fileType: string | null): ResourceFileKind {
  const mime = fileType?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const kind = kindByMime.get(mime);
  if (kind) return kind;
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  const filename = name.trim();
  const separator = filename.lastIndexOf('.');
  const extension = separator > 0 ? filename.slice(separator + 1).toLowerCase() : '';
  return kindByExtension.get(extension) ?? (mime.startsWith('text/') ? 'text' : 'generic');
}
