"""Opt-in isolated PostgreSQL smoke for private chat (never run on a shared database).

Apply the repository migrations to a throwaway Database URL named studytogether_chat_test.
Use synthetic IDs only; the smoke exercises the ASGI API plus the authenticated SQL role.
"""
import asyncio
import ipaddress
import sys
import os
import uuid

import pytest
from sqlalchemy import insert, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError

from app.auth.dependencies import get_current_user
from app.auth.dto.auth_dto import CurrentUser
from app.core.config import settings
from app.db.session import async_session_factory
from app.main import app
from app.messages.entities.message_entity import Message

pytestmark = pytest.mark.skipif(
    os.environ.get("RUN_PRIVATE_CHAT_DB_SMOKE") != "1",
    reason="requires an isolated migrated PostgreSQL instance",
)


@pytest.fixture(scope="session")
def event_loop_policy():
    if sys.platform == "win32":
        return asyncio.WindowsSelectorEventLoopPolicy()
    return asyncio.DefaultEventLoopPolicy()


async def test_private_chat_api_and_rls(async_client):
    url = make_url(settings.database_url)
    assert url.host and ipaddress.ip_address(url.host).is_loopback
    assert url.database == "studytogether_chat_test"
    a, b, outsider = (uuid.uuid4() for _ in range(3))
    identifiers = [a, b, outsider]
    holder = {"id": a}

    async with async_session_factory() as db:
        for idx, user_id in enumerate(identifiers):
            await db.execute(text("INSERT INTO auth.users (id) VALUES (:id)"), {"id": user_id})
            await db.execute(
                text("INSERT INTO public.profiles (id, username, display_name) VALUES (:id, :name, :name)"),
                {"id": user_id, "name": f"synthetic_study_{idx}_{user_id.hex[:8]}"},
            )
        await db.commit()

    app.dependency_overrides[get_current_user] = lambda: CurrentUser(
        id=holder["id"], email="synthetic@example.invalid", role="authenticated"
    )
    try:
        created = await async_client.post("/conversations/group", json={"name": "Test Team", "user_ids": [str(b)]})
        assert created.status_code == 201, created.text
        chat = created.json()["id"]
        dm_response = await async_client.post("/conversations/direct", json={"user_id": str(b)})
        assert dm_response.status_code == 200, dm_response.text
        dm = dm_response.json()["id"]

        root = await async_client.post(f"/conversations/{chat}/messages", json={"content": "First"})
        assert root.status_code == 201, root.text
        message = root.json()["id"]
        holder["id"] = b
        response = await async_client.get("/conversations/inbox")
        assert response.status_code == 200, response.text
        inbox = response.json()
        assert inbox[0]["id"] == chat
        assert inbox[0]["last_message"]["content"] == "First"
        assert {participant["id"] for participant in inbox[0]["participants"]} == {str(a), str(b)}
        assert inbox[0]["unread_count"] == 1
        assert (await async_client.get("/conversations/inbox?limit=1")).json()[0]["id"] == chat
        older = await async_client.get(f"/conversations/inbox/{dm}")
        assert older.status_code == 200 and older.json()["id"] == dm
        assert (await async_client.get("/conversations/inbox/unread")).json() == {"unread_count": 1}

        root2 = await async_client.post(f"/conversations/{dm}/messages", json={"content": "Not in the group"})
        assert root2.status_code == 201, root2.text
        bad = await async_client.post(f"/conversations/{chat}/messages", json={"content": "bad", "reply_to_id": root2.json()["id"]})
        assert bad.status_code == 404
        replied = await async_client.post(f"/conversations/{chat}/messages", json={"content": "Second", "reply_to_id": message})
        assert replied.status_code == 201, replied.text
        child = replied.json()["id"]
        assert replied.json()["reply_to"]["content"] == "First"
        assert (await async_client.post(f"/conversations/{chat}/read", json={"message_id": message})).status_code == 204
        assert (await async_client.get("/conversations/inbox/unread")).json() == {"unread_count": 0}

        # A non-API caller cannot create a cross-thread link either.
        async with async_session_factory() as db:
            await db.execute(insert(Message).values(conversation_id=uuid.UUID(chat), sender_id=b,
                                                    content="invalid db reply", reply_to_id=uuid.UUID(root2.json()["id"])))
            with pytest.raises(IntegrityError):
                await db.commit()
            await db.rollback()

        # The same member/nonmember firewall applies to authenticated SQL and Realtime.
        for identity, expected in ((b, 2), (outsider, 0)):
            async with async_session_factory() as db:
                await db.execute(text("SET LOCAL ROLE authenticated"))
                await db.execute(text("SELECT set_config('request.jwt.claim.sub', :sub, true)"), {"sub": str(identity)})
                assert await db.scalar(text("SELECT count(id) FROM public.messages WHERE conversation_id=:id"), {"id": chat}) == expected
                assert await db.scalar(text("SELECT count(id) FROM public.conversations WHERE id=:id"), {"id": chat}) == int(bool(expected))
                assert await db.scalar(text("SELECT count(id) FROM public.conversation_members WHERE conversation_id=:id"), {"id": chat}) == int(bool(expected))

        holder["id"] = outsider
        assert (await async_client.get(f"/conversations/inbox/{chat}")).status_code == 404
        assert (await async_client.get(f"/conversations/{chat}/messages")).status_code == 403
        assert (await async_client.get(f"/messages/{message}/attachment-url")).status_code == 403

        holder["id"] = a
        assert (await async_client.delete(f"/messages/{message}")).status_code == 204
        response = await async_client.get(f"/messages/{child}")
        assert response.json()["reply_to"] is None
        assert (await async_client.delete(f"/conversations/group/{chat}/members/{a}")).status_code == 204
        assert (await async_client.get(f"/conversations/{chat}/messages")).status_code == 403
        holder["id"] = b
        changed = await async_client.patch(f"/conversations/group/{chat}", json={"name": "New owner"})
        assert changed.status_code == 200, changed.text
        assert changed.json()["created_by"] == str(b)
    finally:
        app.dependency_overrides.pop(get_current_user, None)
