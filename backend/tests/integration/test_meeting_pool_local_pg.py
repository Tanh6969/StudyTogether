"""Local-only burst regression for the real room-connect API and database pool."""
import asyncio
import os
import time
import uuid
import pytest
from fastapi import Request, HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from app.main import app
from app.db.session import engine
from app.auth.dependencies import get_current_user
from app.auth.dto.auth_dto import CurrentUser

LOCAL = "postgresql+psycopg://mcppro@127.0.0.1:6544/studytogether_loadtest"

@pytest.mark.asyncio
async def test_twenty_parallel_room_connects_do_not_starve_database_pool():
    if os.environ.get("DATABASE_URL") != LOCAL:
        pytest.skip("Requires isolated loadtest database only")
    assert os.environ.get("MEETING_SESSION_DATABASE_URL") == LOCAL
    assert os.environ.get("LIVEKIT_URL") == "wss://test.invalid"
    users = [uuid.uuid4() for _ in range(30)]
    group, room = uuid.uuid4(), uuid.uuid4()
    async with engine.begin() as conn:
        await conn.execute(text("INSERT INTO profiles(id, display_name) VALUES (:id, 'Pool QA')"), [{"id":u} for u in users])
        await conn.execute(text("INSERT INTO groups(id,name,owner_id,is_public) VALUES (:g,'Pool QA',:u,false)"), {"g":group,"u":users[0]})
        await conn.execute(text("INSERT INTO study_rooms(id,group_id,name,host_id,status,max_participants,is_private) VALUES (:r,:g,'Pool QA',:u,'active',50,true)"), {"r":room,"g":group,"u":users[0]})
        await conn.execute(text("INSERT INTO group_members(group_id,user_id,role,status) VALUES (:g,:u,'member','active')"), [{"g":group,"u":u} for u in users])
        await conn.execute(text("INSERT INTO study_room_members(room_id,user_id,role,left_at) VALUES (:r,:u,'participant',now())"), [{"r":room,"u":u} for u in users])
    async def identity(request: Request):
        user = uuid.UUID(request.headers["x-local-test-id"])
        if user not in users: raise HTTPException(401)
        return CurrentUser(id=user,email="qa@example.invalid",role="authenticated")
    app.dependency_overrides[get_current_user] = identity
    try:
        async with AsyncClient(transport=ASGITransport(app=app),base_url="http://isolated.test") as client:
            async def connect(user):
                t=time.perf_counter()
                result=await client.post(f"/study-rooms/{room}/meeting/connect",headers={"x-local-test-id":str(user)},json={"client_session_id":str(uuid.uuid4())})
                assert result.status_code==200, result.text
                assert result.json()["token"]["participant_token"]
                return (time.perf_counter()-t)*1000
            for count in (20,30):
                times=await asyncio.wait_for(asyncio.gather(*(connect(u) for u in users[:count])), timeout=6)
                times.sort()
                print(f"POOL_REGRESSION users={count} successful={len(times)} p95_ms={times[(95*count+99)//100-1]:.1f} max_ms={times[-1]:.1f}")
    finally:
        app.dependency_overrides.pop(get_current_user,None)
        async with engine.begin() as conn:
            await conn.execute(text("DELETE FROM meeting_internal.media_session WHERE room_id=:r"),{"r":room})
            await conn.execute(text("DELETE FROM study_rooms WHERE id=:r"),{"r":room})
            await conn.execute(text("DELETE FROM groups WHERE id=:g"),{"g":group})
            await conn.execute(text("DELETE FROM profiles WHERE id=ANY(:ids)"),{"ids":users})
        await engine.dispose()
