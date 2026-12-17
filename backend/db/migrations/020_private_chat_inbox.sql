-- Apply after 019 has committed. The API remains the only write path.
begin;
alter table public.conversations add column if not exists name text;
alter table public.conversation_members add column if not exists last_read_message_id uuid;
alter table public.conversations drop constraint if exists conversations_type_target_check;
alter table public.conversations add constraint conversations_type_target_check check (
  (type = 'channel' and channel_id is not null and room_id is null and name is null)
  or (type = 'room' and room_id is not null and channel_id is null and name is null)
  or (type = 'direct' and channel_id is null and room_id is null and name is null)
  or (type = 'group_chat' and channel_id is null and room_id is null and name is not null
      and name = btrim(name) and char_length(name) between 1 and 100)
);

create or replace function public.can_access_conversation(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations conv
    where conv.id = p_conversation_id
      and case
        when conv.type = 'channel' then public.can_access_channel(conv.channel_id)
        when conv.type = 'room' then public.can_access_room(conv.room_id)
        when conv.type in ('direct','group_chat') then exists (
          select 1 from public.conversation_members m
          where m.conversation_id = conv.id and m.user_id = (select auth.uid()))
        else false
      end
  );
$$;

-- Realtime only needs IDs and an activity timestamp. Use explicit column grants so
-- the browser cannot pull raw membership or conversation metadata beyond that.
revoke select on public.conversations, public.conversation_members from anon, authenticated;
grant select (id, type, updated_at) on public.conversations to authenticated;
grant select (id, conversation_id, user_id) on public.conversation_members to authenticated;

-- No raw mutation is granted. Member rows are visible only to their owner.
drop policy if exists private_conversations_select on public.conversations;
create policy private_conversations_select on public.conversations
  for select to authenticated using (type in ('direct','group_chat') and public.can_access_conversation(id));
drop policy if exists private_conversation_own_member_select on public.conversation_members;
create policy private_conversation_own_member_select on public.conversation_members
  for select to authenticated using (
    user_id = (select auth.uid()) and public.can_access_conversation(conversation_id)
    and exists (select 1 from public.conversations c where c.id = conversation_id and c.type in ('direct','group_chat'))
  );

do $$
declare tab text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tab in array array['conversations','conversation_members'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
           and schemaname = 'public' and tablename = tab) then
        execute format('alter publication supabase_realtime add table public.%I', tab);
      end if;
    end loop;
  end if;
end $$;

-- Query latest visible message on demand; store a lightweight order key instead of a
-- redundant message preview. Avoid setting historical modified_at to the migration time.
alter table public.conversations add column if not exists last_message_at timestamptz;
alter table public.conversations disable trigger conversations_set_updated_at;
update public.conversations c set last_message_at = latest.created_at
from (
  select distinct on (m.conversation_id) m.conversation_id, m.created_at
  from public.messages m join public.conversations c on c.id = m.conversation_id
  where c.type = 'direct'
  order by m.conversation_id, m.created_at desc, m.id desc
) latest
where latest.conversation_id = c.id and c.last_message_at is distinct from latest.created_at;
alter table public.conversations enable trigger conversations_set_updated_at;

create or replace function public.touch_private_conversation_message()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.conversations set last_message_at = new.created_at
    where id = new.conversation_id and type in ('direct','group_chat')
      and (last_message_at is null or last_message_at < new.created_at);
  return new;
end;
$$;
drop trigger if exists messages_touch_private_conversation on public.messages;
create trigger messages_touch_private_conversation after insert on public.messages
  for each row execute function public.touch_private_conversation_message();

-- Replies use two constraints so PostgreSQL 14 can clear only reply_to_id:
-- the single-column FK clears immediately and the deferred composite FK enforces
-- same-thread scope at commit, including non-API writes.
alter table public.messages add column if not exists reply_to_id uuid;
create unique index if not exists messages_conversation_reply_target_key
  on public.messages (conversation_id, id);
alter table public.messages drop constraint if exists messages_reply_to_delete_clear;
alter table public.messages add constraint messages_reply_to_delete_clear
  foreign key (reply_to_id) references public.messages (id) on delete set null;
alter table public.messages drop constraint if exists messages_reply_same_conversation;
alter table public.messages add constraint messages_reply_same_conversation
  foreign key (conversation_id, reply_to_id) references public.messages (conversation_id, id)
  deferrable initially deferred;
create index if not exists messages_reply_to_lookup on public.messages (conversation_id, reply_to_id)
  where reply_to_id is not null;

commit;
