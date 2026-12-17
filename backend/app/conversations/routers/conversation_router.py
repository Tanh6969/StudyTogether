import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user
from app.auth.dto.auth_dto import CurrentUser
from app.conversations.dto.conversation_dto import (
    ConversationParticipant,
    ConversationResponse,
    DirectConversationCreate,
    ConversationRead,
    GroupChatCreate,
    GroupChatMembers,
    GroupChatRename,
    InboxConversation,
    InboxUnread,
)
from app.conversations.entities.conversation_entity import Conversation
from app.conversations.services.conversation_service import ConversationsService
from app.core.permissions import is_conversation_member
from app.conversations.services.private_chat_service import PRIVATE_TYPES, PrivateChatError, PrivateChatService
from app.db.enums import ConversationType
from app.db.session import get_db_session
from app.profiles.services.profile_service import ProfilesService

router = APIRouter(prefix="/conversations", tags=["Conversations"])
conversation_service = ConversationsService()
profiles_service = ProfilesService()
private_chat_service = PrivateChatService()


async def _to_response(
    session: AsyncSession, conversation: Conversation, current_user_id: uuid.UUID, unread_count: int = 0
) -> ConversationResponse:
    other_participant = None
    for member in await conversation_service.list_members(session, conversation.id):
        if member.user_id == current_user_id:
            continue
        profile = await profiles_service.get_by_id(session, member.user_id)
        if profile is not None:
            other_participant = ConversationParticipant.model_validate(profile)
        break
    return ConversationResponse(
        id=conversation.id,
        type=conversation.type,
        created_at=conversation.created_at,
        other_participant=other_participant,
        unread_count=unread_count,
    )


@router.post("/direct", response_model=ConversationResponse, status_code=status.HTTP_200_OK)
async def create_or_get_direct_conversation(
    data: DirectConversationCreate,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    """Idempotent: returns the existing direct conversation for this pair if one already
    exists (regardless of who opened it first), otherwise creates it. Always 200, never 201
    -- the caller can't distinguish "created" from "already existed" from the response, by
    design, since both are the same steady-state resource."""
    if data.user_id == current_user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot start a direct conversation with yourself")

    target = await profiles_service.get_by_id(session, data.user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")

    try:
        conversation = await conversation_service.get_or_create_direct(session, current_user.id, data.user_id)
        await session.commit()
    except Exception as e:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not create direct conversation: {str(e)}",
        )

    unread_map = await conversation_service.count_unread_for_user(session, current_user.id, [conversation.id])
    return await _to_response(session, conversation, current_user.id, unread_map.get(conversation.id, 0))


@router.get("/direct", response_model=list[ConversationResponse])
async def list_direct_conversations(
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    """List the direct conversations for the current user, including unread counts. Requires authentication."""
    conversations = await conversation_service.list_direct_for_user(session, current_user.id)
    unread_map = await conversation_service.count_unread_for_user(
        session, current_user.id, [conversation.id for conversation in conversations]
    )
    return [
        await _to_response(session, conversation, current_user.id, unread_map.get(conversation.id, 0))
        for conversation in conversations
    ]


@router.post("/{conversation_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_conversation_read(
    conversation_id: uuid.UUID,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    data: ConversationRead | None = None,
):
    """Mark a private inbox thread through the last displayed message, or until now for legacy clients."""
    conversation = await conversation_service.get_by_id(session, conversation_id)
    if conversation is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    if conversation.type not in PRIVATE_TYPES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only private conversations support read tracking")
    if not await is_conversation_member(session, conversation.id, current_user.id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have access to this conversation")
    try:
        if data is not None and data.message_id is not None:
            await conversation_service.mark_read(session, conversation.id, current_user.id, data.message_id)
        else:
            await conversation_service.mark_read(session, conversation.id, current_user.id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    await session.commit()


@router.get("/inbox", response_model=list[InboxConversation])
async def list_inbox(
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0, le=100_000),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    return await private_chat_service.list_inbox(session, current_user.id, limit, offset)


@router.get("/inbox/unread", response_model=InboxUnread)
async def unread_inbox(
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    return InboxUnread(unread_count=await private_chat_service.unread_total(session, current_user.id))


@router.get("/inbox/{conversation_id}", response_model=InboxConversation)
async def get_inbox_conversation(
    conversation_id: uuid.UUID,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    return await _inbox_entry(session, current_user.id, conversation_id)


@router.get("/people", response_model=list[ConversationParticipant])
async def find_people(
    q: str = Query(..., max_length=80),
    limit: int = Query(20, ge=1, le=40),
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Enter at least two characters")
    return await private_chat_service.search_people(session, current_user.id, query, limit)


def _group_error(exc: PrivateChatError) -> HTTPException:
    return HTTPException(exc.status, str(exc))


async def _inbox_entry(session: AsyncSession, user_id: uuid.UUID, conversation_id: uuid.UUID) -> InboxConversation:
    inbox = await private_chat_service.list_inbox(session, user_id, 1, conversation_id=conversation_id)
    if not inbox:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    return inbox[0]


@router.post("/group", status_code=status.HTTP_201_CREATED, response_model=InboxConversation)
async def create_group_chat(
    data: GroupChatCreate,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    try:
        chat = await private_chat_service.create_group(session, current_user.id, data.name, data.user_ids)
    except PrivateChatError as exc:
        raise _group_error(exc) from exc
    response = await _inbox_entry(session, current_user.id, chat.id)
    await session.commit()
    return response


@router.patch("/group/{conversation_id}", response_model=InboxConversation)
async def rename_group_chat(
    conversation_id: uuid.UUID,
    data: GroupChatRename,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    try:
        await private_chat_service.rename_group(session, conversation_id, current_user.id, data.name)
    except PrivateChatError as exc:
        raise _group_error(exc) from exc
    response = await _inbox_entry(session, current_user.id, conversation_id)
    await session.commit()
    return response


@router.post("/group/{conversation_id}/members", response_model=InboxConversation)
async def add_group_chat_members(
    conversation_id: uuid.UUID,
    data: GroupChatMembers,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    try:
        await private_chat_service.add_members(session, conversation_id, current_user.id, data.user_ids)
    except PrivateChatError as exc:
        raise _group_error(exc) from exc
    response = await _inbox_entry(session, current_user.id, conversation_id)
    await session.commit()
    return response


@router.delete("/group/{conversation_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_group_chat_member(
    conversation_id: uuid.UUID,
    user_id: uuid.UUID,
    current_user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
):
    try:
        await private_chat_service.remove_member(session, conversation_id, current_user.id, user_id)
    except PrivateChatError as exc:
        raise _group_error(exc) from exc
    await session.commit()
