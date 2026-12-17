import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.db.enums import ConversationType


class DirectConversationCreate(BaseModel):
    user_id: uuid.UUID


class ConversationParticipant(BaseModel):
    """Deliberately a subset of ProfileResponse (no `bio`) -- the other DM participant's
    identity is needed to render a conversation list/header, not their full profile."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str | None
    display_name: str | None
    avatar_url: str | None
    avatar_frame: str | None = None


class ConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: ConversationType
    created_at: datetime
    other_participant: ConversationParticipant | None = None
    unread_count: int = 0


# A newly created group needs at least one distinct invitee beyond its creator.
MAX_CHAT_MEMBERS = 50
GroupChatName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


class GroupChatRename(BaseModel):
    name: GroupChatName


class GroupChatMembers(BaseModel):
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=MAX_CHAT_MEMBERS)


class GroupChatCreate(GroupChatRename, GroupChatMembers):
    pass


class ConversationRead(BaseModel):
    message_id: uuid.UUID | None = None


class InboxLastMessage(BaseModel):
    id: uuid.UUID
    sender_id: uuid.UUID
    content: str | None
    has_attachment: bool
    created_at: datetime


class InboxConversation(BaseModel):
    id: uuid.UUID
    type: Literal[ConversationType.DIRECT, ConversationType.GROUP_CHAT]
    name: str | None
    created_by: uuid.UUID
    created_at: datetime
    updated_at: datetime
    participants: list[ConversationParticipant]
    unread_count: int
    last_message: InboxLastMessage | None


class InboxUnread(BaseModel):
    unread_count: int
