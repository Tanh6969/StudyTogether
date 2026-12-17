import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.auth.dependencies import get_current_user
from app.auth.dto.auth_dto import CurrentUser
from app.conversations.dto.conversation_dto import ConversationParticipant, InboxConversation
from app.conversations.entities.conversation_entity import Conversation, ConversationMember
from app.conversations.routers import conversation_router
from app.conversations.services.private_chat_service import PrivateChatError, PrivateChatService
from app.db.enums import ConversationType
from app.db.session import get_db_session
from app.main import app
from app.messages.routers import message_router


@pytest.fixture
def actor():
    user = CurrentUser(id=uuid.uuid4(), email="private@example.invalid", role="authenticated")

    async def session():
        yield AsyncMock()

    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db_session] = session
    yield user
    del app.dependency_overrides[get_current_user]
    del app.dependency_overrides[get_db_session]


def sample(actor):
    return InboxConversation(
        id=uuid.uuid4(), type=ConversationType.GROUP_CHAT, name="Revision", created_by=actor.id,
        created_at=datetime.now(timezone.utc), updated_at=datetime.now(timezone.utc),
        participants=[ConversationParticipant(id=actor.id, username="team", display_name="Team", avatar_url=None)],
        unread_count=2, last_message=None,
    )


async def test_inbox_and_badge_shape(async_client, actor, monkeypatch):
    item = sample(actor)
    inbox = AsyncMock(return_value=[item])
    unread = AsyncMock(return_value=3)
    monkeypatch.setattr(conversation_router.private_chat_service, "list_inbox", inbox)
    monkeypatch.setattr(conversation_router.private_chat_service, "unread_total", unread)

    response = await async_client.get("/conversations/inbox?limit=7&offset=6")
    assert response.status_code == 200
    assert response.json()[0]["type"] == "group_chat"
    assert response.json()[0]["last_message"] is None
    assert "email" not in response.json()[0]["participants"][0]
    assert inbox.await_args.args[1:] == (actor.id, 7, 6)
    badge = await async_client.get("/conversations/inbox/unread")
    assert badge.json() == {"unread_count": 3}


async def test_people_minimum_and_safe_profile_subset(async_client, actor, monkeypatch):
    match = ConversationParticipant(id=uuid.uuid4(), username="hi", display_name="Hieu", avatar_url=None)
    search = AsyncMock(return_value=[match])
    monkeypatch.setattr(conversation_router.private_chat_service, "search_people", search)
    bad = await async_client.get("/conversations/people", params={"q": " h "})
    assert bad.status_code == 422
    search.assert_not_awaited()
    response = await async_client.get("/conversations/people", params={"q": " Hieu ", "limit": 5})
    assert response.json()[0]["id"] == str(match.id)
    assert "email" not in response.json()[0]
    assert search.await_args.args[1:] == (actor.id, "Hieu", 5)


async def test_group_create_and_member_owner_denied(async_client, actor, monkeypatch):
    item = sample(actor)
    actor2 = uuid.uuid4()
    create = AsyncMock(return_value=SimpleNamespace(id=item.id))
    add_members = AsyncMock(side_effect=PrivateChatError(403, "Only the group owner can add members"))
    remove = AsyncMock()
    monkeypatch.setattr(conversation_router.private_chat_service, "create_group", create)
    monkeypatch.setattr(conversation_router.private_chat_service, "list_inbox", AsyncMock(return_value=[item]))
    monkeypatch.setattr(conversation_router.private_chat_service, "add_members", add_members)
    monkeypatch.setattr(conversation_router.private_chat_service, "remove_member", remove)
    response = await async_client.post("/conversations/group", json={"name": "  Revision  ", "user_ids": [str(actor2)]})
    assert response.status_code == 201
    assert response.json() == item.model_dump(mode="json")
    assert create.await_args.args[1:] == (actor.id, "Revision", [actor2])
    denied = await async_client.post(f"/conversations/group/{item.id}/members", json={"user_ids": [str(actor2)]})
    assert denied.status_code == 403
    left = await async_client.delete(f"/conversations/group/{item.id}/members/{actor.id}")
    assert left.status_code == 204 and not left.content
    assert remove.await_args.args[1:] == (item.id, actor.id, actor.id)


async def test_member_leave_transfers_creator_and_non_owner_cannot_remove(monkeypatch):
    service = PrivateChatService()
    owner, member, other = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    convo = Conversation(id=uuid.uuid4(), type=ConversationType.GROUP_CHAT, created_by=owner, name="R")
    roster = [ConversationMember(conversation_id=convo.id, user_id=user) for user in (owner, member, other)]
    monkeypatch.setattr(service, "_locked_group", AsyncMock(return_value=(convo, roster)))
    session = AsyncMock()
    with pytest.raises(PrivateChatError) as denied:
        await service.remove_member(session, convo.id, member, other)
    assert denied.value.status == 403
    session.delete.assert_not_awaited()
    await service.remove_member(session, convo.id, owner, owner)
    assert convo.created_by == member
    session.delete.assert_awaited_once_with(roster[0])
    session.flush.assert_awaited_once()


async def test_group_read_receipt_rejects_wrong_thread_message(async_client, actor, monkeypatch):
    item = sample(actor)
    conversation = Conversation(id=item.id, type=ConversationType.GROUP_CHAT, created_by=actor.id, name=item.name)
    receipt = AsyncMock(side_effect=ValueError("Message not found in this conversation"))
    monkeypatch.setattr(conversation_router.conversation_service, "get_by_id", AsyncMock(return_value=conversation))
    monkeypatch.setattr(conversation_router, "is_conversation_member", AsyncMock(return_value=True))
    monkeypatch.setattr(conversation_router.conversation_service, "mark_read", receipt)
    message_id = uuid.uuid4()
    response = await async_client.post(f"/conversations/{item.id}/read", json={"message_id": str(message_id)})
    assert response.status_code == 404
    assert receipt.await_args.args[1:] == (item.id, actor.id, message_id)


async def test_cross_thread_reply_is_rejected_without_authoring_new_message(async_client, actor, monkeypatch):
    item = sample(actor)
    chat = Conversation(id=item.id, type=ConversationType.GROUP_CHAT, created_by=actor.id, name=item.name)
    target, create = AsyncMock(return_value=False), AsyncMock()
    monkeypatch.setattr(message_router.conversation_service, "get_by_id", AsyncMock(return_value=chat))
    monkeypatch.setattr(message_router, "can_send_to_conversation", AsyncMock(return_value=True))
    monkeypatch.setattr(message_router.message_service, "reply_target_exists", target)
    monkeypatch.setattr(message_router.message_service, "create", create)
    message_id = uuid.uuid4()
    response = await async_client.post(f"/conversations/{chat.id}/messages", json={"content": "Hello", "reply_to_id": str(message_id)})
    assert response.status_code == 404
    assert target.await_args.args[1:] == (chat.id, message_id)
    create.assert_not_awaited()


async def test_inbox_deep_link_is_membership_scoped(async_client, actor, monkeypatch):
    item = sample(actor)
    lookup = AsyncMock(side_effect=[[item], []])
    monkeypatch.setattr(conversation_router.private_chat_service, "list_inbox", lookup)

    found = await async_client.get(f"/conversations/inbox/{item.id}")
    assert found.status_code == 200
    assert found.json()["id"] == str(item.id)
    assert lookup.await_args.args[1:] == (actor.id, 1)
    assert lookup.await_args.kwargs == {"conversation_id": item.id}

    hidden = uuid.uuid4()
    denied = await async_client.get(f"/conversations/inbox/{hidden}")
    assert denied.status_code == 404
    assert denied.json() == {"detail": "Conversation not found"}
    assert lookup.await_args.kwargs == {"conversation_id": hidden}
