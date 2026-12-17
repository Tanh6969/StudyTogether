-- PostgreSQL requires the new enum value to be committed before use in constraints and functions.
alter type public.conversation_type add value if not exists 'group_chat';
