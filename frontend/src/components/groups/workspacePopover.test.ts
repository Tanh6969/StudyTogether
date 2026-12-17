import { describe, expect, it } from 'vitest';
import { placeWorkspacePopover } from './workspacePopover';

describe('workspace switcher viewport placement', () => {
  it('anchors below when the header has enough room and clamps at the viewport edge', () => {
    const position = placeWorkspacePopover(
      { left: 1000, right: 1110, top: 10, bottom: 50 },
      { left: 0, top: 0, width: 1080, height: 760 },
    );
    expect(position).toEqual({ left: 728, top: 58, width: 340, maxHeight: 420 });
  });
  it('opens above a low anchor rather than clipping the bottom of the menu', () => {
    const position = placeWorkspacePopover(
      { left: 80, right: 154, top: 460, bottom: 505 },
      { left: 0, top: 0, width: 800, height: 550 },
    );
    expect(position).toEqual({ left: 12, top: 452, width: 340, maxHeight: 420, transform: 'translateY(-100%)' });
  });
  it('uses an internally scrolling viewport overlay if neither side fits on a zoomed, short screen', () => {
    const viewport = { left: 50, top: 60, width: 245, height: 300 };
    const position = placeWorkspacePopover({ left: 54, right: 129, top: 185, bottom: 220 }, viewport);
    expect(position).toEqual({ left: 62, top: 72, width: 221, maxHeight: 276 });
  });
});
