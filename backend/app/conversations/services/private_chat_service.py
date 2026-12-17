import uuid
from datetime import datetime, timezone

from sqlalchemy import case, func, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession

from app.conversations.dto.conversation_dto import (
    MAX_CHAT_MEMBERS,
    ConversationParticipant,
    InboxConversation,
    InboxLastMessage,
)
from app.conversations.entities.conversation_entity import Conversation, ConversationMember
from app.conversations.services.conversation_service import ConversationsService, unread_after_watermark
from app.db.enums import ConversationType
from app.messages.entities.message_entity import Message
from app.profiles.entities.profile_entity import Profile


PRIVATE_TYPES = (ConversationType.DIRECT, ConversationType.GROUP_CHAT)


class PrivateChatError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


class PrivateChatService:
    _participant_fields = (
        Profile.id, Profile.username, Profile.display_name, Profile.avatar_url, Profile.avatar_frame,
    )

    async def search_people(
        self, session: AsyncSession, user_id: uuid.UUID, query: str, limit: int
    ) -> list[ConversationParticipant]:
        # Escape ILIKE wildcards supplied by the user; match only public name and username.
        escaped = query.replace("!", "!!").replace("%", "!%").replace("_", "!_")
        prefix, substring = escaped + "%", "%" + escaped + "%"
        prefix_match = or_(Profile.username.ilike(prefix, escape="!"), Profile.display_name.ilike(prefix, escape="!"))
        rows = (await session.execute(
            select(*self._participant_fields)
            .where(Profile.id != user_id, or_(Profile.username.ilike(substring, escape="!"),
                                             Profile.display_name.ilike(substring, escape="!")))
            .order_by(case((prefix_match, 0), else_=1), func.lower(func.coalesce(Profile.display_name, Profile.username)), Profile.id)
            .limit(limit)
        )).all()
        return [ConversationParticipant.model_validate(row) for row in rows]

    async def list_inbox(
        self, session: AsyncSession, user_id: uuid.UUID, limit: int = 100, offset: int = 0,
        *, conversation_id: uuid.UUID | None = None,
    ) -> list[InboxConversation]:
        activity = func.greatest(Conversation.updated_at, Conversation.last_message_at)
        page = (
            select(Conversation.id)
            .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
            .where(ConversationMember.user_id == user_id, Conversation.type.in_(PRIVATE_TYPES))
            .order_by(activity.desc(), Conversation.id.desc())
            .limit(limit).offset(offset)
        )
        if conversation_id is not None:
            page = page.where(Conversation.id == conversation_id)
        page = page.subquery("inbox_page")
        # One indexed lookup per conversation in the bounded page, including empty threads.
        latest = (
            select(Message.id, Message.sender_id, func.left(Message.content, 1000).label("content"), Message.created_at,
                   Message.attachment_path.is_not(None).label("has_attachment"))
            .where(Message.conversation_id == Conversation.id)
            .order_by(Message.created_at.desc(), Message.id.desc()).limit(1)
            .correlate(Conversation).lateral("latest")
        )
        rows = (await session.execute(
            select(Conversation, latest)
            .join(page, page.c.id == Conversation.id)
            .outerjoin(latest, true())
            .order_by(activity.desc(), Conversation.id.desc())
            .execution_options(populate_existing=True)
        )).all()
        if not rows:
            return []
        conversation_ids = [row[0].id for row in rows]
        member_rows = (await session.execute(
            select(ConversationMember.conversation_id, *self._participant_fields)
            .join(Profile, Profile.id == ConversationMember.user_id)
            .where(ConversationMember.conversation_id.in_(conversation_ids))
            .order_by(ConversationMember.joined_at, Profile.id)
        )).all()
        participants: dict[uuid.UUID, list[ConversationParticipant]] = {}
        for row in member_rows:
            participants.setdefault(row.conversation_id, []).append(ConversationParticipant.model_validate(row))
        unread = await ConversationsService().count_unread_for_user(session, user_id, conversation_ids)
        return [
            InboxConversation(
                id=conversation.id, type=conversation.type, name=conversation.name, created_by=conversation.created_by,
                created_at=conversation.created_at, updated_at=max(conversation.updated_at, created_at or conversation.updated_at),
                participants=participants.get(conversation.id, []), unread_count=unread.get(conversation.id, 0),
                last_message=None if message_id is None else InboxLastMessage(
                    id=message_id, sender_id=sender, content=content, has_attachment=has_attachment, created_at=created_at
                ),
            )
            for conversation, message_id, sender, content, created_at, has_attachment in rows
        ]

    async def unread_total(self, session: AsyncSession, user_id: uuid.UUID) -> int:
        count = await session.scalar(
            select(func.count(Message.id))
            .select_from(ConversationMember)
            .join(Conversation, Conversation.id == ConversationMember.conversation_id)
            .join(Message, Message.conversation_id == Conversation.id)
            .where(ConversationMember.user_id == user_id, Conversation.type.in_(PRIVATE_TYPES),
                   Message.sender_id != user_id, unread_after_watermark())
        )
        return int(count or 0)

    async def _existing_profiles(self, session: AsyncSession, ids: set[uuid.UUID]) -> None:
        found = (await session.execute(select(Profile.id).where(Profile.id.in_(ids)))).scalars().all()
        if len(found) != len(ids):
            raise PrivateChatError(404, "One or more users were not found")

    async def create_group(
        self, session: AsyncSession, created_by: uuid.UUID, name: str, user_ids: list[uuid.UUID]
    ) -> Conversation:
        invited = set(user_ids) - {created_by}
        if not invited:
            raise PrivateChatError(400, "Choose at least one other member")
        if len(invited) + 1 > MAX_CHAT_MEMBERS:
            raise PrivateChatError(400, "A group chat can have at most 50 members")
        await self._existing_profiles(session, invited)
        chat = Conversation(type=ConversationType.GROUP_CHAT, created_by=created_by, name=name)
        session.add(chat)
        await session.flush()
        session.add_all([ConversationMember(conversation_id=chat.id, user_id=user_id)
                         for user_id in [created_by, *sorted(invited)]])
        await session.flush()
        return chat

    async def _locked_group(
        self, session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID
    ) -> tuple[Conversation, list[ConversationMember]]:
        # Lock the conversation, not just its current members: the cap and transfer rule
        # must see one current roster when add/remove/leave race with one another.
        chat = (await session.execute(
            select(Conversation).where(Conversation.id == conversation_id, Conversation.type == ConversationType.GROUP_CHAT)
            .with_for_update().execution_options(populate_existing=True)
        )).scalar_one_or_none()
        if chat is None:
            raise PrivateChatError(404, "Group chat not found")
        members = list((await session.execute(
            select(ConversationMember)
            .where(ConversationMember.conversation_id == conversation_id)
            .order_by(ConversationMember.joined_at, ConversationMember.user_id)
        )).scalars())
        if not any(member.user_id == user_id for member in members):
            raise PrivateChatError(404, "Group chat not found")
        return chat, members

    async def rename_group(
        self, session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID, name: str
    ) -> None:
        chat, _ = await self._locked_group(session, conversation_id, user_id)
        if chat.created_by != user_id:
            raise PrivateChatError(403, "Only the group owner can rename this chat")
        chat.name = name
        await session.flush()

    async def add_members(
        self, session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID, user_ids: list[uuid.UUID]
    ) -> None:
        chat, members = await self._locked_group(session, conversation_id, user_id)
        if chat.created_by != user_id:
            raise PrivateChatError(403, "Only the group owner can add members")
        new_ids = set(user_ids) - {member.user_id for member in members}
        if not new_ids:
            return
        if len(members) + len(new_ids) > MAX_CHAT_MEMBERS:
            raise PrivateChatError(400, "A group chat can have at most 50 members")
        await self._existing_profiles(session, new_ids)
        session.add_all([ConversationMember(conversation_id=chat.id, user_id=member_id) for member_id in sorted(new_ids)])
        chat.updated_at = datetime.now(timezone.utc)
        await session.flush()

    async def remove_member(
        self, session: AsyncSession, conversation_id: uuid.UUID, actor_id: uuid.UUID, target_id: uuid.UUID
    ) -> None:
        chat, members = await self._locked_group(session, conversation_id, actor_id)
        if target_id != actor_id and actor_id != chat.created_by:
            raise PrivateChatError(403, "Only the group owner can remove another member")
        target = next((member for member in members if member.user_id == target_id), None)
        if target is None:
            raise PrivateChatError(404, "Group chat member not found")
        if chat.created_by == target_id:
            successor = next((member.user_id for member in members if member.user_id != target_id), None)
            if successor is not None:
                chat.created_by = successor
            # An empty chat remains unreadable rather than deleting messages/files in SQL.
        chat.updated_at = datetime.now(timezone.utc)
        await session.delete(target)
        await session.flush()
