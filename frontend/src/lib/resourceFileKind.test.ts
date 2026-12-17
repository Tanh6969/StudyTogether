import { describe, expect, it } from 'vitest';
import { getResourceFileKind } from './resourceFileKind';

describe('getResourceFileKind', () => {
  it.each([
    ['Hướng dẫn.PDF','application/octet-stream','pdf'],
    ['Chương 1.docx',null,'document'],
    ['Bảng điểm.XLSX',null,'spreadsheet'],
    ['Bài giảng.pptx',null,'slides'],
    ['portfolios.tar.gz',null,'archive'],
    ['layout.html',null,'code'],
    ['no extension','image/webp','image'],
    ['lesson','video/mp4','video'],
    ['lecture','audio/mpeg','audio'],
    ['readme','text/plain; charset=utf-8','text'],
    ['data','text/csv; charset=utf-8','spreadsheet'],
    ['renamed.pdf','image/png','image'],
    ['header.jpg','application/x-nonstandard','image'],
    ['.gitignore','application/octet-stream','generic'],
    ['file.unknown',null,'generic'],
  ] as const)('classifies %s with type %s as %s', (name, fileType, kind) => {
    expect(getResourceFileKind(name, fileType)).toBe(kind);
  });
});
