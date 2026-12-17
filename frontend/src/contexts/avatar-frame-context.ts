import { createContext } from 'react';

/** Only the signed-in profile is live. Other users use their server-supplied frame;
 * reward previews deliberately omit a user ID so they always show the previewed frame. */
export const AvatarFrameContext = createContext<{ userId: string; frame: string | null } | null>(null);
