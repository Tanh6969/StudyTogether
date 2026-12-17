import uuid
from datetime import datetime, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.conversations.entities.conversation_entity import Conversation, ConversationMember
from app.db.enums import ConversationType
from app.messages.entities.message_entity import Message


def unread_after_watermark():
    return or_(
        Message.created_at > ConversationMember.last_read_at,
        and_(
            Message.created_at == ConversationMember.last_read_at,
            ConversationMember.last_read_message_id.is_not(None),
            Message.id > ConversationMember.last_read_message_id,
        ),
    )


class ConversationsService:
    async def get_by_id(self, session: AsyncSession, conversation_id: uuid.UUID) -> Conversation | None:
        return await session.get(Conversation, conversation_id)

    async def lock_private_group(self, session: AsyncSession, conversation: Conversation) -> None:
        """Serialize group message mutations with roster changes before checking membership."""
        if conversation.type == ConversationType.GROUP_CHAT:
            await session.execute(select(Conversation.id).where(Conversation.id == conversation.id).with_for_update())

    async def get_by_channel_id(self, session: AsyncSession, channel_id: uuid.UUID) -> Conversation | None:
        result = await session.execute(select(Conversation).where(Conversation.channel_id == channel_id))
        return result.scalar_one_or_none()

    async def create_for_channel(
        self, session: AsyncSession, channel_id: uuid.UUID, created_by: uuid.UUID
    ) -> Conversation:
        conversation = Conversation(type=ConversationType.CHANNEL, channel_id=channel_id, created_by=created_by)
        session.add(conversation)
        await session.flush()
        return conversation

    # --- room conversations ---

    async def get_by_room_id(self, session: AsyncSession, room_id: uuid.UUID) -> Conversation | None:
        result = await session.execute(select(Conversation).where(Conversation.room_id == room_id))
        return result.scalar_one_or_none()

    async def create_for_room(self, session: AsyncSession, room_id: uuid.UUID, created_by: uuid.UUID) -> Conversation:
        """Mirrors create_for_channel. `conversations_room_id_key` (partial unique index,
        migration 004) guarantees at most one ROOM conversation per room at the DB level --
        a second call for the same room_id raises IntegrityError on flush rather than
        silently creating a duplicate."""
        conversation = Conversation(type=ConversationType.ROOM, room_id=room_id, created_by=created_by)
        session.add(conversation)
        await session.flush()
        return conversation

    # --- direct (1-1) conversations ---

    async def get_direct_by_pair(
        self, session: AsyncSession, user_a_id: uuid.UUID, user_b_id: uuid.UUID
    ) -> Conversation | None:
        """Order-independent lookup: A/B and B/A both resolve to the same row."""
        min_id, max_id = sorted((user_a_id, user_b_id))
        result = await session.execute(
            select(Conversation).where(
                Conversation.type == ConversationType.DIRECT,
                Conversation.direct_user_min_id == min_id,
                Conversation.direct_user_max_id == max_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_or_create_direct(
        self, session: AsyncSession, user_a_id: uuid.UUID, user_b_id: uuid.UUID
    ) -> Conversation:
        """Idempotently resolve the single direct conversation between two users.

        Race safety: a plain select-then-insert is not sufficient under concurrent
        requests (see migration 006's header). The pair (sorted so A->B and B->A agree)
        is unique-constrained at the DB level; a losing concurrent insert here raises
        IntegrityError on flush, which is caught, the SAVEPOINT it ran in is rolled back
        (not the whole session/transaction), and the row the winner committed is re-fetched.
        """
        existing = await self.get_direct_by_pair(session, user_a_id, user_b_id)
        if existing is not None:
            return existing

        min_id, max_id = sorted((user_a_id, user_b_id))
        try:
            async with session.begin_nested():
                conversation = Conversation(
                    type=ConversationType.DIRECT,
                    created_by=user_a_id,
                    direct_user_min_id=min_id,
                    direct_user_max_id=max_id,
                )
                session.add(conversation)
                await session.flush()
                session.add(ConversationMember(conversation_id=conversation.id, user_id=min_id))
                session.add(ConversationMember(conversation_id=conversation.id, user_id=max_id))
                await session.flush()
        except IntegrityError:
            existing = await self.get_direct_by_pair(session, user_a_id, user_b_id)
            if existing is None:
                raise
            return existing

        return conversation

    async def is_member(self, session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        result = await session.execute(
            select(ConversationMember.id).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == user_id,
            )
        )
        return result.scalar_one_or_none() is not None

    async def list_members(self, session: AsyncSession, conversation_id: uuid.UUID) -> list[ConversationMember]:
        result = await session.execute(
            select(ConversationMember).where(ConversationMember.conversation_id == conversation_id)
        )
        return list(result.scalars().all())

    async def list_direct_for_user(self, session: AsyncSession, user_id: uuid.UUID) -> list[Conversation]:
        result = await session.execute(
            select(Conversation)
            .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
            .where(Conversation.type == ConversationType.DIRECT, ConversationMember.user_id == user_id)
            .order_by(Conversation.created_at.desc())
        )
        return list(result.scalars().all())

    async def mark_read(
        self, session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID, message_id: uuid.UUID | None = None
    ) -> None:
        result = await session.execute(
            select(ConversationMember).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == user_id,
            ).with_for_update()
        )
        member = result.scalar_one_or_none()
        if member is None:
            return
        timestamp = datetime.now(timezone.utc)
        if message_id is not None:
            timestamp = await session.scalar(
                select(Message.created_at).where(Message.id == message_id, Message.conversation_id == conversation_id)
            )
            if timestamp is None:
                raise ValueError("Message not found in this conversation")
        # A delayed receipt in another tab may not rewind the cursor.
        if member.last_read_at is not None and (
            timestamp < member.last_read_at or (timestamp == member.last_read_at and message_id is not None and
            (member.last_read_message_id is None or message_id <= member.last_read_message_id))
        ):
            return
        member.last_read_at = timestamp
        member.last_read_message_id = message_id
        await session.flush()

    async def count_unread_for_user(
        self, session: AsyncSession, user_id: uuid.UUID, conversation_ids: list[uuid.UUID]
    ) -> dict[uuid.UUID, int]:
        """Batched unread count for every conversation_id at once (one query per
        GET/POST response build, not one per conversation). Joins each conversation's
        Message rows to the caller's own ConversationMember row (for last_read_at),
        excludes the caller's own messages, and counts anything newer, grouped by
        conversation."""
        if not conversation_ids:
            return {}
        result = await session.execute(
            select(Message.conversation_id, func.count(Message.id))
            .join(
                ConversationMember,
                and_(
                    ConversationMember.conversation_id == Message.conversation_id,
                    ConversationMember.user_id == user_id,
                ),
            )
            .where(
                Message.conversation_id.in_(conversation_ids),
                Message.sender_id != user_id,
                unread_after_watermark(),
            )
            .group_by(Message.conversation_id)
        )
        return {row[0]: row[1] for row in result.all()}
