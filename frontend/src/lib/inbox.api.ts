import { apiClient } from './apiClient';

export interface ChatPerson {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  avatar_frame?: string | null;
}

export interface InboxConversation {
  id: string;
  type: 'direct' | 'group_chat';
  name: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  participants: ChatPerson[];
  unread_count: number;
  last_message: {
    id: string;
    sender_id: string;
    content: string | null;
    has_attachment: boolean;
    created_at: string;
  } | null;
}

const base = '/conversations';
const groupPath = (id: string) => base + '/group/' + encodeURIComponent(id);

export const listInbox = (signal?: AbortSignal) =>
  apiClient.get<InboxConversation[]>(base + '/inbox', { signal });
export const getInboxThread = (id: string, signal?: AbortSignal) =>
  apiClient.get<InboxConversation>(base + '/inbox/' + encodeURIComponent(id), { signal });
export const getInboxUnread = (signal?: AbortSignal) =>
  apiClient.get<{ unread_count: number }>(base + '/inbox/unread', { signal });
export const searchChatPeople = (q: string, signal?: AbortSignal) =>
  apiClient.get<ChatPerson[]>(base + '/people?' + new URLSearchParams({ q }).toString(), { signal });
export const openDirect = (userId: string) =>
  apiClient.post<{ id: string }>(base + '/direct', { user_id: userId });
export const createChatGroup = (name: string, userIds: string[]) =>
  apiClient.post<InboxConversation>(base + '/group', { name, user_ids: userIds });
export const renameChatGroup = (id: string, name: string) =>
  apiClient.patch<InboxConversation>(groupPath(id), { name });
export const addChatMembers = (id: string, userIds: string[]) =>
  apiClient.post<InboxConversation>(groupPath(id) + '/members', { user_ids: userIds });
export const removeChatMember = (id: string, userId: string) =>
  apiClient.delete<void>(groupPath(id) + '/members/' + encodeURIComponent(userId));
export const markInboxRead = (id: string, messageId: string) =>
  apiClient.post<void>(base + '/' + encodeURIComponent(id) + '/read', { message_id: messageId });
