# Group workspace entry and channel messaging

- After standard sign-in, resolve the last accessible group for that account and open its task board. Keep explicit deep links and the discovery fallback unchanged.
- Reuse the Inbox conversation UI and API for group channels. A channel retains its own conversation and server-side membership rules; opening a direct or group DM never moves channel messages or grants channel access.
- Channel features include text and images, quoted replies, reactions, editing and deleting your own messages, timestamps, older history and search through loaded messages. Existing messaging restrictions remain in force.
- Clicking another person's avatar opens private-message, group-chat, and copy-username actions. The new-group dialog preselects that person, but creates a chat only after the user confirms.
- No database migration or production configuration change is needed.
- In a channel, the title and message tools share one toolbar. Search, notes and the roster occupy space only while in use. The message list fills the measured space above the composer; your messages appear on the right, incoming messages on the left.
