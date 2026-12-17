# StudyTogether: private inbox

- Keep the classroom channel and meeting chat flows unchanged. Add an authenticated Inbox at /messages with per-conversation URLs; on mobile show the list or chat, never both in cramped widths.
- Reuse the canonical private conversation membership authorization and message routes. Extend them to named group conversations; only members can list, read, react, send or access an attachment. Only the group owner changes title/membership, and ownership is handed off if they leave. New members see the group's history; disclose that in the member picker.
- Deliver direct chat, group chat, text and image messages, reactions, visible send time, edit/delete own, replies, history with older-page loading, names/username discovery, unread counts and recency, and accessible state for failures. No public links or email lookup; do not store private content in client persistence.
- Build tests for membership isolation, authorized group management, same-conversation replies, cross-account state isolation, keyboard behavior and two-user local end-to-end chat. Apply additions only to the isolated local DB for acceptance; production and its data stay untouched.
