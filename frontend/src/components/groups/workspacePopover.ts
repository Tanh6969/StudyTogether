type AnchorRect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
type ViewportRect = { left: number; top: number; width: number; height: number };

/** Position against the visible viewport rather than the host's clipped/scrolling layout. */
export function placeWorkspacePopover(anchor: AnchorRect, viewport: ViewportRect,
  { maxWidth = 340, maxHeight = 420, preferAbove = false }: { maxWidth?: number; maxHeight?: number; preferAbove?: boolean } = {}) {
  const gutter = 12;
  const gap = 8;
  const left = viewport.left + gutter;
  const right = viewport.left + viewport.width - gutter;
  const top = viewport.top + gutter;
  const bottom = viewport.top + viewport.height - gutter;
  const width = Math.max(0, Math.min(maxWidth, right - left));
  const x = Math.max(left, Math.min(anchor.right - width, right - width));
  const below = Math.max(0, bottom - anchor.bottom - gap);
  const above = Math.max(0, anchor.top - gap - top);
  // If neither side has room for meaningful controls, overlay the trigger row
  // instead of surrendering most of a short/zoomed viewport.
  if (Math.max(above, below) < 192) {
    return { left: x, top, width, maxHeight: Math.max(0, bottom - top) };
  }
  if (!(preferAbove && above >= 192) && (below >= Math.min(maxHeight, bottom - top) || below >= above)) {
    return { left: x, top: anchor.bottom + gap, width, maxHeight: Math.min(maxHeight, below) };
  }
  return { left: x, top: anchor.top - gap, width, maxHeight: Math.min(maxHeight, above), transform: 'translateY(-100%)' };
}
