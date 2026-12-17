import json
import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit

import pytest
from livekit import api
from livekit.api import TokenVerifier

from app.auth.dependencies import get_current_user
from app.auth.dto.auth_dto import CurrentUser
from app.core import permissions
from app.core.config import settings
from app.db.enums import GroupMemberRole, MemberStatus, ProfileRole, StudyRoomMemberRole, StudyRoomStatus
from app.db.session import get_db_session
from app.groups.entities.group_entity import GroupMember
from app.main import app
from app.meetings.services import meeting_recording_service
from app.meetings.services.livekit_service import study_room_livekit_name
from app.profiles.entities.profile_entity import Profile
from app.study_rooms.entities.study_room_entity import StudyRoom, StudyRoomMember
from app.study_rooms.routers import study_room_router

AUTH_HEADERS = {"Authorization": "Bearer testtoken"}


async def _fake_db_session():
    yield AsyncMock()


@pytest.fixture(autouse=True)
def override_db_session():
    app.dependency_overrides[get_db_session] = _fake_db_session
    yield
    app.dependency_overrides.pop(get_db_session, None)


@pytest.fixture
def fake_user():
    return CurrentUser(id=uuid.uuid4(), email="user@example.com", role="authenticated")


@pytest.fixture
def as_fake_user(fake_user):
    app.dependency_overrides[get_current_user] = lambda: fake_user
    yield fake_user
    app.dependency_overrides.pop(get_current_user, None)


def _make_room(status: StudyRoomStatus = StudyRoomStatus.ACTIVE, host_id: uuid.UUID | None = None) -> StudyRoom:
    return StudyRoom(
        id=uuid.uuid4(),
        group_id=uuid.uuid4(),
        name="Room",
        host_id=host_id or uuid.uuid4(),
        status=status,
        max_participants=50,
    )


def _room_member(
    room_id: uuid.UUID, user_id: uuid.UUID, role: StudyRoomMemberRole = StudyRoomMemberRole.PARTICIPANT
) -> StudyRoomMember:
    return StudyRoomMember(room_id=room_id, user_id=user_id, role=role)


def _mock_active_group_membership(monkeypatch):
    """can_join_room_meeting -> can_access_room now also requires current active Group
    membership (2026-08-18 parity fix) -- mock it active by default so these tests keep
    isolating the Room-membership/lifecycle axis they were written for. Ignores args, so it
    applies uniformly regardless of which room/group is being checked."""
    monkeypatch.setattr(
        permissions.groups_service,
        "get_member",
        AsyncMock(return_value=GroupMember(role=GroupMemberRole.MEMBER, status=MemberStatus.ACTIVE)),
    )


def _mock_no_group_membership(monkeypatch):
    monkeypatch.setattr(permissions.groups_service, "get_member", AsyncMock(return_value=None))


def _verify(token: str):
    """Decode the token via LiveKit's own verifier rather than re-implementing JWT parsing."""
    return TokenVerifier(settings.livekit_api_key, settings.livekit_api_secret).verify(token)


# --- Auth / existence / authorization ---


async def test_meeting_token_requires_auth(async_client):
    response = await async_client.post(f"/study-rooms/{uuid.uuid4()}/meeting/token")
    assert response.status_code == 401


async def test_meeting_token_not_found_for_missing_room(async_client, monkeypatch, as_fake_user):
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{uuid.uuid4()}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 404


async def test_meeting_token_forbidden_for_non_member(async_client, monkeypatch, as_fake_user):
    room = _make_room()
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(permissions.study_rooms_service, "get_member", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 403


async def test_meeting_token_forbidden_for_left_member(async_client, monkeypatch, as_fake_user):
    room = _make_room()
    left_member = StudyRoomMember(room_id=room.id, user_id=as_fake_user.id, left_at=datetime.now(timezone.utc))
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(permissions.study_rooms_service, "get_member", AsyncMock(return_value=left_member))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 403


async def test_meeting_token_forbidden_for_left_group_member_with_stale_active_room_membership(
    async_client, monkeypatch, as_fake_user
):
    """Python/SQL parity fix (2026-08-18): an active study_room_members row must not grant a
    meeting token once the caller has left the Group."""
    room = _make_room()
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_no_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service, "get_member", AsyncMock(return_value=_room_member(room.id, as_fake_user.id))
    )

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 403


# --- Success cases ---


async def test_meeting_token_success_for_host(async_client, monkeypatch, as_fake_user):
    """A host needs the same active study_room_members row as anyone else (2026-08-18 --
    host_id alone no longer bypasses the membership check); guaranteed in practice by
    StudyRoomsService.create()."""
    room = _make_room(host_id=as_fake_user.id)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=StudyRoomMember(room_id=room.id, user_id=as_fake_user.id)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)

    assert response.status_code == 200
    body = response.json()
    assert body["server_url"] == settings.livekit_url
    assert body["participant_token"]


async def test_meeting_token_forbidden_for_host_without_active_room_membership(
    async_client, monkeypatch, as_fake_user
):
    """2026-08-18 policy: a meeting token must never be issued solely because host_id matches
    the caller -- host_id alone (no active study_room_members row) must not bypass the normal
    participation check."""
    room = _make_room(host_id=as_fake_user.id)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(permissions.study_rooms_service, "get_member", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 403


async def test_meeting_token_success_for_active_member(async_client, monkeypatch, as_fake_user):
    room = _make_room()
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service, "get_member", AsyncMock(return_value=_room_member(room.id, as_fake_user.id))
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 200


# --- Lifecycle (room status gates meeting joins, not just membership) ---


async def test_meeting_token_waiting_room_authorized_member_allowed(async_client, monkeypatch, as_fake_user):
    """A meeting has not started yet, but an authorized member should still be able to fetch
    a token to join once it does (e.g. the host starting the call)."""
    room = _make_room(status=StudyRoomStatus.WAITING)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service, "get_member", AsyncMock(return_value=_room_member(room.id, as_fake_user.id))
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 200


async def test_meeting_token_active_room_authorized_member_allowed(async_client, monkeypatch, as_fake_user):
    room = _make_room(status=StudyRoomStatus.ACTIVE)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service, "get_member", AsyncMock(return_value=_room_member(room.id, as_fake_user.id))
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 200


async def test_meeting_token_ended_room_authorized_member_denied(async_client, monkeypatch, as_fake_user):
    """An ended room is still readable as chat history (see can_access_room), but its live
    session is over -- no new join tokens, even for a member who was active throughout."""
    room = _make_room(status=StudyRoomStatus.ENDED)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service, "get_member", AsyncMock(return_value=_room_member(room.id, as_fake_user.id))
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 403


async def test_meeting_token_ended_room_host_denied(async_client, monkeypatch, as_fake_user):
    """Even a host with a valid active membership row must be denied once the room has
    ended -- the lifecycle gate applies on top of (not instead of) the membership check."""
    room = _make_room(status=StudyRoomStatus.ENDED, host_id=as_fake_user.id)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=StudyRoomMember(room_id=room.id, user_id=as_fake_user.id)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 403


# --- Deleted room: no new LiveKit token for anyone, regardless of prior authority ---


async def test_meeting_token_deleted_room_denied_for_host(async_client, monkeypatch, as_fake_user):
    room = _make_room(host_id=as_fake_user.id)
    room.deleted_at = datetime.now(timezone.utc)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 404


async def test_meeting_token_deleted_room_denied_for_previously_active_member(async_client, monkeypatch, as_fake_user):
    room = _make_room()
    room.deleted_at = datetime.now(timezone.utc)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    get_member_mock = AsyncMock(return_value=_room_member(room.id, as_fake_user.id))
    monkeypatch.setattr(permissions.study_rooms_service, "get_member", get_member_mock)

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    assert response.status_code == 404


async def test_meeting_token_deleted_room_denied_via_can_access_room_directly(monkeypatch):
    """Defense-in-depth unit check on the permission helper itself, independent of the router's
    404 gate: can_access_room (and therefore can_join_room_meeting) must deny a deleted room
    for every caller, including the host -- the deleted_at guard is checked first,
    unconditionally, before the (now membership-only) participation check."""
    room = _make_room(host_id=uuid.uuid4())
    room.deleted_at = datetime.now(timezone.utc)

    assert not await permissions.can_join_room_meeting(session=None, room=room, user_id=room.host_id)


async def test_meeting_token_response_never_leaks_livekit_secret(async_client, monkeypatch, as_fake_user):
    room = _make_room(host_id=as_fake_user.id)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=StudyRoomMember(room_id=room.id, user_id=as_fake_user.id)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    body = response.json()

    assert settings.livekit_api_secret not in response.text
    assert settings.livekit_api_key not in response.text
    assert set(body.keys()) == {"server_url", "participant_token"}


@pytest.mark.parametrize("current_session", [False, True])
async def test_captions_require_the_current_media_session(
    async_client, monkeypatch, as_fake_user, current_session
):
    room = _make_room(host_id=as_fake_user.id)
    client_session_id = uuid.uuid4()
    monkeypatch.setattr(settings, "live_captions_enabled", True)
    monkeypatch.setattr(settings, "gemini_live_project", "example-private-project")
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    monkeypatch.setattr(study_room_router, "can_join_room_meeting", AsyncMock(return_value=True))
    monkeypatch.setattr(
        study_room_router.meeting_session_service, "is_owner", AsyncMock(return_value=current_session)
    )

    async def events(room_id, identity, participant_sid):
        assert current_session
        assert (room_id, identity, participant_sid) == (room.id, str(as_fake_user.id), "PA_voice")
        yield {"type": "caption", "text": "Giải tích"}

    monkeypatch.setattr(study_room_router.live_caption_service, "events", events)
    response = await async_client.get(
        f"/study-rooms/{room.id}/meeting/captions",
        params={"client_session_id": str(client_session_id), "participant_sid": "PA_voice"},
        headers=AUTH_HEADERS,
    )
    assert response.status_code == (200 if current_session else 409)
    if current_session:
        assert response.headers["content-type"] == "application/x-ndjson"
        assert json.loads(response.text)["text"] == "Giải tích"
        assert settings.gemini_live_project not in response.text


# --- Token claims ---


async def test_meeting_token_identity_matches_authenticated_user(async_client, monkeypatch, as_fake_user):
    room = _make_room(host_id=as_fake_user.id)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=StudyRoomMember(room_id=room.id, user_id=as_fake_user.id)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    claims = _verify(response.json()["participant_token"])

    assert claims.identity == str(as_fake_user.id)


async def test_meeting_token_room_restricted_to_study_room(async_client, monkeypatch, as_fake_user):
    room = _make_room(host_id=as_fake_user.id)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=StudyRoomMember(room_id=room.id, user_id=as_fake_user.id)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    claims = _verify(response.json()["participant_token"])

    assert claims.video.room == study_room_livekit_name(room.id)
    assert claims.video.room == f"study-room-{room.id}"


async def test_meeting_token_grants_are_minimal_for_participant(async_client, monkeypatch, as_fake_user):
    """Regular room members need data-channel access for games and shared activities.
    Room-level admin/create/list/record grants remain unavailable regardless of role."""
    room = _make_room(host_id=uuid.uuid4())
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=_room_member(room.id, as_fake_user.id, role=StudyRoomMemberRole.PARTICIPANT)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    grants = _verify(response.json()["participant_token"]).video

    assert grants.room_join is True
    assert grants.can_publish is True
    assert grants.can_subscribe is True
    assert grants.can_publish_data is True
    assert not grants.room_admin
    assert not grants.room_create
    assert not grants.room_list
    assert not grants.room_record
    assert not grants.ingress_admin
    assert not grants.recorder


@pytest.mark.parametrize("role", [StudyRoomMemberRole.HOST, StudyRoomMemberRole.EDITOR])
async def test_meeting_token_grants_publish_data_for_editors(async_client, monkeypatch, as_fake_user, role):
    """Room hosts and moderators can publish data for activities and whiteboard sync."""
    room = _make_room(host_id=uuid.uuid4())
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=_room_member(room.id, as_fake_user.id, role=role)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    grants = _verify(response.json()["participant_token"]).video

    assert grants.can_publish_data is True


@pytest.mark.parametrize("group_role", [GroupMemberRole.OWNER, GroupMemberRole.MODERATOR])
async def test_meeting_token_grants_publish_data_for_group_manager_with_default_participant_room_role(
    async_client, monkeypatch, as_fake_user, group_role
):
    """Group managers with the default participant room role can publish activity data."""
    room = _make_room(host_id=uuid.uuid4())
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    monkeypatch.setattr(
        permissions.groups_service,
        "get_member",
        AsyncMock(return_value=GroupMember(role=group_role, status=MemberStatus.ACTIVE)),
    )
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=_room_member(room.id, as_fake_user.id, role=StudyRoomMemberRole.PARTICIPANT)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    grants = _verify(response.json()["participant_token"]).video

    assert grants.can_publish_data is True


async def test_meeting_token_uses_display_name_when_available(async_client, monkeypatch, as_fake_user):
    room = _make_room(host_id=as_fake_user.id)
    profile = Profile(id=as_fake_user.id, display_name="Study Buddy", role=ProfileRole.USER)
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(
        permissions.study_rooms_service,
        "get_member",
        AsyncMock(return_value=StudyRoomMember(room_id=room.id, user_id=as_fake_user.id)),
    )
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=profile))

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/token", headers=AUTH_HEADERS)
    claims = _verify(response.json()["participant_token"])

    assert claims.name == "Study Buddy"


# --- Isolation across rooms ---


async def test_meeting_token_isolation_across_rooms(async_client, monkeypatch, as_fake_user):
    """A user authorized for room A must not obtain a token merely by swapping the room_id
    in the URL to room B, unless they are also authorized for room B."""
    room_a = _make_room(host_id=as_fake_user.id)
    room_b = _make_room()

    async def get_by_id(session, room_id):
        return room_a if room_id == room_a.id else room_b

    async def get_member(session, room_id, user_id):
        # The caller has an active membership row in room A only (their own room) -- room B
        # must fall through to the non-member denial, not any host_id-based shortcut.
        return StudyRoomMember(room_id=room_a.id, user_id=as_fake_user.id) if room_id == room_a.id else None

    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(side_effect=get_by_id))
    _mock_active_group_membership(monkeypatch)
    monkeypatch.setattr(permissions.study_rooms_service, "get_member", get_member)
    monkeypatch.setattr(study_room_router.profiles_service, "get_by_id", AsyncMock(return_value=None))

    response_a = await async_client.post(f"/study-rooms/{room_a.id}/meeting/token", headers=AUTH_HEADERS)
    assert response_a.status_code == 200
    claims_a = _verify(response_a.json()["participant_token"])
    assert claims_a.video.room == study_room_livekit_name(room_a.id)

    response_b = await async_client.post(f"/study-rooms/{room_b.id}/meeting/token", headers=AUTH_HEADERS)
    assert response_b.status_code == 403


@pytest.mark.parametrize("can_manage,session_active,participant_is_current,expected", [
    (False, True, True, 403), (True, False, True, 409), (True, True, False, 409), (True, True, True, 200),
])
async def test_recording_control_requires_manager_and_current_connected_session(
    async_client, monkeypatch, as_fake_user, can_manage, session_active, participant_is_current, expected,
):
    room = _make_room()
    capture_id = uuid.uuid4()
    client_session_id = uuid.uuid4()
    recording = {
        "id": uuid.uuid4(),
        "status": "active",
        "started_at": datetime.now(timezone.utc),
        "ended_at": None,
    }
    monkeypatch.setattr(settings, "meeting_recording_enabled", True)
    monkeypatch.setattr(settings, "meeting_recording_s3_bucket", "test-bucket")
    monkeypatch.setattr(settings, "meeting_recording_s3_access_key", "test-access")
    monkeypatch.setattr(settings, "meeting_recording_s3_secret_key", "test-secret")
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    monkeypatch.setattr(study_room_router, "can_join_room_meeting", AsyncMock(return_value=True))
    monkeypatch.setattr(study_room_router, "can_manage_room", AsyncMock(return_value=can_manage))
    monkeypatch.setattr(study_room_router.meeting_session_service, "is_owner", AsyncMock(return_value=session_active))
    monkeypatch.setattr(study_room_router.livekit_service, "meeting_presence", AsyncMock(
        return_value=("RM_current", {as_fake_user.id: "PA_current" if participant_is_current else "PA_other"}),
    ))
    monkeypatch.setattr(study_room_router.meeting_capture_store, "observe", AsyncMock(return_value=capture_id))
    monkeypatch.setattr(study_room_router.meeting_capture_store, "list_recordings", AsyncMock(return_value=[]))
    start = AsyncMock(return_value=recording)
    monkeypatch.setattr(study_room_router.meeting_recording_service, "start_recording", start)

    response = await async_client.post(f"/study-rooms/{room.id}/meeting/recordings", headers=AUTH_HEADERS, json={
        "client_session_id": str(client_session_id), "participant_sid": "PA_current",
    })
    assert response.status_code == expected, response.text
    if expected == 200:
        assert response.json()["status"] == "active"
        start.assert_awaited_once_with(room.id, capture_id, "RM_current")
    else:
        start.assert_not_awaited()


async def test_attendee_can_download_transcript_after_call_ends(
    async_client, monkeypatch, as_fake_user,
):
    room = _make_room(status=StudyRoomStatus.ENDED)
    capture_id = uuid.uuid4()
    now = datetime(2026, 12, 17, 16, 59, 54, tzinfo=timezone.utc)
    spoken = datetime(2026, 12, 17, 17, 0, 4, tzinfo=timezone.utc)
    monkeypatch.setattr(settings, "live_captions_enabled", True)
    monkeypatch.setattr(settings, "gemini_live_project", "test-project")
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    monkeypatch.setattr(study_room_router, "can_view_room", AsyncMock(return_value=True))
    transcript = AsyncMock(return_value=(
        {"started_at": now, "ended_at": spoken},
        [{"spoken_at": spoken, "speaker_name": "Hà", "text": "Không nộp trước ngày 12."}],
    ))
    monkeypatch.setattr(study_room_router.meeting_capture_store, "read_transcript", transcript)
    endpoint = f"/study-rooms/{room.id}/meeting/captures/{capture_id}/transcript"

    response = await async_client.get(endpoint, headers=AUTH_HEADERS)
    assert response.status_code == 200
    assert f"ban-chep-loi-{capture_id}.txt" in response.headers["Content-Disposition"]
    assert response.headers["Content-Type"] == "text/plain; charset=utf-8"
    assert "[00:00:10] [18/12/2026 00:00:04 (UTC+7)] Hà: Không nộp trước ngày 12." in response.text
    transcript.assert_awaited_once_with(room.id, capture_id, as_fake_user.id)
    transcript.return_value = None
    assert (await async_client.get(endpoint, headers=AUTH_HEADERS)).status_code == 404


async def test_completed_recording_returns_a_signed_mp4_download(
    async_client, monkeypatch, as_fake_user,
):
    room = _make_room()
    recording_id = uuid.uuid4()
    monkeypatch.setattr(settings, "meeting_recording_enabled", True)
    monkeypatch.setattr(settings, "meeting_recording_s3_bucket", "private-recordings")
    monkeypatch.setattr(settings, "meeting_recording_s3_access_key", "fixture-access")
    monkeypatch.setattr(settings, "meeting_recording_s3_secret_key", "fixture-secret")
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    monkeypatch.setattr(study_room_router, "can_view_room", AsyncMock(return_value=True))
    monkeypatch.setattr(meeting_recording_service, "recording_exists", lambda _: True)
    read_recording = AsyncMock(return_value={"status": "complete"})
    monkeypatch.setattr(study_room_router.meeting_capture_store, "get_recording", read_recording)
    endpoint = f"/study-rooms/{room.id}/meeting/recordings/{recording_id}/download"

    response = await async_client.get(endpoint, headers=AUTH_HEADERS)
    assert response.status_code == 200, response.text
    read_recording.assert_awaited_once_with(room.id, recording_id, as_fake_user.id)
    signed = urlsplit(response.json()["url"])
    query = parse_qs(signed.query)
    assert signed.path.endswith(f"/meeting-recordings/{recording_id}.mp4")
    assert query["X-Amz-Expires"] == ["300"]
    assert len(query["X-Amz-Signature"][0]) == 64
    assert "fixture-secret" not in response.text

    read_recording.return_value = {"status": "ending"}
    assert (await async_client.get(endpoint, headers=AUTH_HEADERS)).status_code == 409
    read_recording.return_value = None
    assert (await async_client.get(endpoint, headers=AUTH_HEADERS)).status_code == 404


@pytest.mark.parametrize(("size", "backup_used", "expected"), [
    (3542, False, "complete"),
    (0, False, "failed"),
    (3542, True, "failed"),
])
async def test_room_recording_accepts_livekits_legacy_file_result(monkeypatch, size, backup_used, expected):
    room_id = uuid.uuid4()
    recording_id = uuid.uuid4()
    egress_id = "EG_complete"
    room_sid = "RM_current"
    store = meeting_recording_service.store
    lookup = AsyncMock(return_value={"livekit_sid": room_sid})
    update = AsyncMock()
    monkeypatch.setattr(store, "recording_id_for_egress", AsyncMock(return_value=None))
    monkeypatch.setattr(store, "get_recording", lookup)
    monkeypatch.setattr(store, "update_recording", update)

    await meeting_recording_service.accept_egress_update(api.EgressInfo(
        egress_id=egress_id,
        room_id=room_sid,
        room_name=study_room_livekit_name(room_id),
        status=api.EgressStatus.EGRESS_COMPLETE,
        file=api.FileInfo(filename=meeting_recording_service.object_key(recording_id), size=size),
        backup_storage_used=backup_used,
    ))

    lookup.assert_awaited_once_with(room_id, recording_id)
    update.assert_awaited_once_with(recording_id, expected, egress_id)

@pytest.mark.parametrize("rank,expected", [(study_room_router.RoomRank.HOST,403),(study_room_router.RoomRank.OWNER,204)])
async def test_only_group_owner_can_delete_transcript(async_client, monkeypatch, as_fake_user, rank, expected):
    room = _make_room()
    capture_id = uuid.uuid4()
    monkeypatch.setattr(study_room_router.service, "get_by_id", AsyncMock(return_value=room))
    monkeypatch.setattr(study_room_router, "can_view_room", AsyncMock(return_value=True))
    monkeypatch.setattr(study_room_router, "room_rank", AsyncMock(return_value=rank))
    deletion = AsyncMock(return_value=True)
    monkeypatch.setattr(study_room_router.meeting_capture_store, "delete_transcript", deletion)
    response = await async_client.delete(f"/study-rooms/{room.id}/meeting/captures/{capture_id}/transcript", headers=AUTH_HEADERS)
    assert response.status_code == expected
    assert deletion.await_count == (1 if expected==204 else 0)


async def test_stop_starting_recording_without_provider_id(monkeypatch):
    rid, room = uuid.uuid4(), uuid.uuid4()
    request_stop = AsyncMock()
    monkeypatch.setattr(meeting_recording_service.store, "request_stop", request_stop)
    monkeypatch.setattr(meeting_recording_service.store, "get_recording", AsyncMock(return_value={"id":rid,"status":"ending"}))
    result = await meeting_recording_service.stop_recording(room, {"id":rid,"status":"starting","egress_id":None})
    request_stop.assert_awaited_once_with(rid)
    assert result["status"] == "ending"

@pytest.mark.parametrize("rank,expected", [(study_room_router.RoomRank.HOST,403),(study_room_router.RoomRank.OWNER,200)])
async def test_owner_can_stop_prior_capture_from_lobby(async_client, monkeypatch, as_fake_user, rank, expected):
    room = _make_room()
    rid = uuid.uuid4()
    recording = {"id":rid,"capture_id":uuid.uuid4(),"status":"starting","started_at":datetime.now(timezone.utc),"ended_at":None}
    monkeypatch.setattr(study_room_router.service,"get_by_id",AsyncMock(return_value=room))
    monkeypatch.setattr(study_room_router,"can_view_room",AsyncMock(return_value=True))
    monkeypatch.setattr(study_room_router,"room_rank",AsyncMock(return_value=rank))
    monkeypatch.setattr(study_room_router.meeting_capture_store,"get_recording",AsyncMock(return_value=recording))
    stop = AsyncMock(return_value={**recording,"status":"ending"})
    monkeypatch.setattr(meeting_recording_service,"stop_recording",stop)
    response = await async_client.post(f"/study-rooms/{room.id}/meeting/recordings/{rid}/stop",headers=AUTH_HEADERS)
    assert response.status_code == expected
    assert stop.await_count == (1 if expected==200 else 0)

def test_recording_uses_configured_template(monkeypatch):
    monkeypatch.setattr(settings, "meeting_recording_template_url", "https://example.test/recording.html")
    monkeypatch.setattr(settings, "meeting_recording_s3_bucket", "test")
    monkeypatch.setattr(settings, "meeting_recording_s3_access_key", "test")
    monkeypatch.setattr(settings, "meeting_recording_s3_secret_key", "test")
    req = meeting_recording_service._start_request(uuid.uuid4(), uuid.uuid4())
    assert req.custom_base_url == "https://example.test/recording.html"
    assert not req.audio_only
    assert req.layout == "speaker"
