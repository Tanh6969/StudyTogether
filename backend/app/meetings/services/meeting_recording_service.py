"""Room-wide LiveKit Egress recording to private S3-compatible storage."""

import asyncio
import logging
import uuid
from contextlib import closing
from datetime import datetime, timedelta, timezone

import boto3
from aiohttp import ClientError
from botocore.config import Config
from botocore.exceptions import ClientError as S3Error
from livekit import api

from app.core.config import settings
from app.meetings.services import meeting_capture_store as store
from app.meetings.services.livekit_service import LiveKitService, parse_study_room_livekit_name, study_room_livekit_name

logger = logging.getLogger(__name__)
_START_GRACE = timedelta(minutes=2)
_EMPTY_GRACE = timedelta(seconds=20)
_empty_since: dict[tuple[uuid.UUID, str], datetime] = {}
_refresh_lock = asyncio.Lock()
_STATES = {
    api.EgressStatus.EGRESS_STARTING: "starting",
    api.EgressStatus.EGRESS_ACTIVE: "active",
    api.EgressStatus.EGRESS_ENDING: "ending",
    api.EgressStatus.EGRESS_COMPLETE: "complete",
    api.EgressStatus.EGRESS_FAILED: "failed",
    api.EgressStatus.EGRESS_ABORTED: "failed",
    api.EgressStatus.EGRESS_LIMIT_REACHED: "failed",
}


class RecordingConflict(Exception):
    pass


def _livekit_api() -> api.LiveKitAPI:
    return api.LiveKitAPI(settings.livekit_url, settings.livekit_api_key, settings.livekit_api_secret)


def object_key(recording_id: uuid.UUID) -> str:
    return f"meeting-recordings/{recording_id}.mp4"


def _start_request(room_id: uuid.UUID, recording_id: uuid.UUID) -> api.RoomCompositeEgressRequest:
    return api.RoomCompositeEgressRequest(
        room_name=study_room_livekit_name(room_id),
        layout="speaker",
        custom_base_url=settings.meeting_recording_template_url or "",
        preset=api.EncodingOptionsPreset.H264_720P_30,
        file_outputs=[api.EncodedFileOutput(
            file_type=api.EncodedFileType.MP4,
            filepath=object_key(recording_id),
            disable_manifest=True,
            s3=api.S3Upload(
                bucket=settings.meeting_recording_s3_bucket,
                region=settings.meeting_recording_s3_region,
                endpoint=settings.meeting_recording_s3_endpoint or "",
                access_key=settings.meeting_recording_s3_access_key,
                secret=settings.meeting_recording_s3_secret_key,
                session_token=settings.meeting_recording_s3_session_token or "",
                force_path_style=bool(settings.meeting_recording_s3_endpoint) and settings.meeting_recording_s3_url_style == "path",
                content_disposition=f'attachment; filename="cuoc-hop-{recording_id}.mp4"',
            ),
        )],
    )


def _reported_files(info: api.EgressInfo) -> tuple[api.FileInfo, ...]:
    if info.file_results:
        return tuple(info.file_results)
    if info.HasField("file"):
        return (info.file,)
    return ()


def _request_key(info: api.EgressInfo) -> str:
    if info.room_composite.file_outputs:
        return info.room_composite.file_outputs[0].filepath
    files = _reported_files(info)
    return files[0].filename if files else ""


async def accept_egress_update(info: api.EgressInfo, recording_id: uuid.UUID | None = None) -> None:
    room_id = parse_study_room_livekit_name(info.room_name)
    if room_id is None:
        return
    if recording_id is None and info.egress_id:
        recording_id = await store.recording_id_for_egress(room_id, info.egress_id)
    if recording_id is None:
        key = _request_key(info)
        try:
            recording_id = uuid.UUID(key.rsplit("/", 1)[-1].removesuffix(".mp4"))
        except ValueError:
            return
        if key != object_key(recording_id):
            return

    recording = await store.get_recording(room_id, recording_id)
    if recording is None or (info.room_id and info.room_id != recording["livekit_sid"]):
        return
    new_state = _STATES.get(info.status)
    if new_state == "complete" and (
        info.backup_storage_used or not any(file.size > 0 for file in _reported_files(info))
    ):
        new_state = "failed"
    if new_state is not None:
        await store.update_recording(recording_id, new_state, info.egress_id or None)
        if new_state == "failed":
            logger.warning("Recording %s failed: provider status=%s, backup=%s, files=%s",
                           recording_id, info.status, info.backup_storage_used, len(_reported_files(info)))


async def _send_stop(client, egress_id: str):
    try:
        return await asyncio.wait_for(client.egress.stop_egress(api.StopEgressRequest(egress_id=egress_id)), timeout=8)
    except (api.ServerError, ClientError, OSError, TimeoutError):
        # STARTING may reject stop; the durable stop request is retried after ACTIVE.
        return None


async def refresh_recordings(room_id: uuid.UUID, recordings) -> None:
    pending = [row for row in recordings if row["status"] in store.ACTIVE_RECORDING_STATES]
    if not pending:
        return
    async with _refresh_lock:
        try:
            async with _livekit_api() as client:
                async with asyncio.timeout(20):
                    listing = await client.egress.list_egress(api.ListEgressRequest(room_name=study_room_livekit_name(room_id)))
                    by_id = {info.egress_id: info for info in listing.items}
                    by_path = {_request_key(info): info for info in listing.items}
                    for old in pending:
                        row = await store.get_recording(room_id, old["id"])
                        if row is None or row["status"] not in store.ACTIVE_RECORDING_STATES:
                            continue
                        info = by_id.get(row["egress_id"]) or by_path.get(object_key(row["id"]))
                        if row.get("capture_ended_at") and not row.get("stop_requested_at"):
                            await store.request_stop(row["id"])
                            row = await store.get_recording(room_id, row["id"])
                        if info is None and row["egress_id"]:
                            specific = await client.egress.list_egress(api.ListEgressRequest(egress_id=row["egress_id"]))
                            info = next((item for item in specific.items if item.egress_id == row["egress_id"]), None)
                        if info is not None:
                            await accept_egress_update(info, row["id"])
                            if info.status == api.EgressStatus.EGRESS_STARTING and datetime.now(timezone.utc) - row["started_at"] > _START_GRACE:
                                await store.request_stop(row["id"])
                                row = await store.get_recording(room_id, row["id"])
                            if row.get("stop_requested_at") and info.status in (
                                api.EgressStatus.EGRESS_STARTING, api.EgressStatus.EGRESS_ACTIVE
                            ):
                                stopped = await _send_stop(client, info.egress_id)
                                if stopped is not None:
                                    await accept_egress_update(stopped, row["id"])
                        else:
                            # ListEgress may omit terminal jobs. Recover an uploaded object only
                            # after the old call ended (or stop was requested) and a grace period.
                            anchor = row.get("stop_requested_at") or row.get("capture_ended_at") or row["started_at"]
                            if datetime.now(timezone.utc) - anchor > _START_GRACE:
                                if row.get("stop_requested_at") or row.get("capture_ended_at"):
                                    exists = await asyncio.to_thread(recording_exists, row["id"])
                                    if exists:
                                        await store.update_recording(row["id"], "complete")
                                    else:
                                        await store.update_recording(row["id"], "failed", failure_reason="no_output")
                                elif not row.get("egress_id"):
                                    await store.update_recording(row["id"], "failed", failure_reason="start_timeout")
        except (api.ServerError, ClientError, S3Error, OSError, TimeoutError) as error:
            logger.warning("Could not check meeting recording status (%s)", type(error).__name__)


async def reconcile_pending_recordings() -> None:
    # Only pending jobs cause network requests. No new infrastructure or per-user worker.
    rows = await store.pending_recordings()
    by_room = {}
    for row in rows:
        by_room.setdefault(row["room_id"], []).append(row)
    now = datetime.now(timezone.utc)
    keys = {(row["room_id"], row["livekit_sid"]) for row in rows}
    for key in list(_empty_since):
        if key not in keys:
            _empty_since.pop(key, None)
    for room_id, pending in by_room.items():
        try:
            sid, participants = await LiveKitService().meeting_presence(room_id)
            for row in pending:
                key = (room_id, row["livekit_sid"])
                if row.get("capture_ended_at") or (sid is not None and sid != row["livekit_sid"]):
                    await store.finish(room_id, row["livekit_sid"], row["capture_id"])
                    await store.request_capture_stop(room_id, row["livekit_sid"])
                elif not participants:
                    since = _empty_since.setdefault(key, now)
                    if now - since >= _EMPTY_GRACE:
                        await store.finish(room_id, row["livekit_sid"], row["capture_id"])
                        await store.request_capture_stop(room_id, row["livekit_sid"])
                else:
                    _empty_since.pop(key, None)
        except Exception as error:
            logger.warning("Recording presence unknown (%s); not treating as empty", type(error).__name__)
        await refresh_recordings(room_id, pending)


async def reconciliation_loop() -> None:
    while True:
        try:
            await reconcile_pending_recordings()
        except Exception:
            logger.exception("Recording reconciliation failed")
        await asyncio.sleep(10)


async def start_recording(room_id: uuid.UUID, capture_id: uuid.UUID, livekit_sid: str):
    recording_id = uuid.uuid4()
    if not await store.reserve_recording(capture_id, recording_id):
        raise RecordingConflict("Phòng đang có bản ghi được xử lý.")
    try:
        async with _livekit_api() as client:
            # A timed-out start may have succeeded remotely. The reservation is
            # reconciled by the signed webhook or the next list request.
            info = await asyncio.wait_for(
                client.egress.start_room_composite_egress(_start_request(room_id, recording_id)), timeout=30,
            )
            if info.room_id and info.room_id != livekit_sid:
                await client.egress.stop_egress(api.StopEgressRequest(egress_id=info.egress_id))
                await store.update_recording(recording_id, "failed")
                raise RecordingConflict("Cuộc gọi đã đổi. Hãy mở lại mục bản ghi.")
    except api.ServerError as error:
        if error.status < 500:
            await store.update_recording(recording_id, "failed")
        raise
    await accept_egress_update(info, recording_id)
    return await store.get_recording(room_id, recording_id)


async def stop_recording(room_id: uuid.UUID, recording):
    if recording["status"] in ("complete", "failed"):
        return recording
    await store.request_stop(recording["id"])
    # Persist the user's intent before talking to LiveKit, even before an egress ID exists.
    if recording["egress_id"]:
        try:
            async with _livekit_api() as client:
                info = await _send_stop(client, recording["egress_id"])
                if info is not None:
                    await accept_egress_update(info, recording["id"])
        except (api.ServerError, ClientError, OSError, TimeoutError):
            pass
    return await store.get_recording(room_id, recording["id"])


def _storage_client():
    return boto3.client(
        "s3",
        region_name=settings.meeting_recording_s3_region,
        endpoint_url=settings.meeting_recording_s3_endpoint,
        aws_access_key_id=settings.meeting_recording_s3_access_key,
        aws_secret_access_key=settings.meeting_recording_s3_secret_key,
        aws_session_token=settings.meeting_recording_s3_session_token,
        config=Config(signature_version="s3v4", connect_timeout=3, read_timeout=5,
                      retries={"max_attempts": 1},
                      s3={"addressing_style": settings.meeting_recording_s3_url_style if settings.meeting_recording_s3_endpoint else "auto"}),
    )


def recording_exists(recording_id: uuid.UUID) -> bool:
    with closing(_storage_client()) as client:
        try:
            head = client.head_object(Bucket=settings.meeting_recording_s3_bucket, Key=object_key(recording_id))
            return head.get("ContentLength", 0) > 0
        except S3Error as error:
            if error.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return False
            raise


def delete_recording_object(recording_id: uuid.UUID) -> None:
    with closing(_storage_client()) as client:
        client.delete_object(Bucket=settings.meeting_recording_s3_bucket, Key=object_key(recording_id))


def recording_download_url(recording_id: uuid.UUID) -> str:
    client = _storage_client()
    with closing(client):
        return client.generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.meeting_recording_s3_bucket, "Key": object_key(recording_id)},
            ExpiresIn=300,
        )
