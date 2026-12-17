import { confirmAction } from '../../../components/ui/appDialog';
import { useEffect, useState } from 'react';
import { Archive, Circle, Download, Square, Trash2 } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import {
  getMeetingRecordingDownload,
  deleteMeetingRecording,
  deleteMeetingTranscript,
  listMeetingCaptures,
  readMeetingTranscript,
  startMeetingRecording,
  stopMeetingRecording,
} from '../../../lib/meeting.api';
import type { MeetingCapture, MeetingRecordingControl, MeetingRecordingStatus } from '../../../lib/meeting.types';

const buttonClass = 'inline-flex items-center gap-2 rounded-lg border border-[var(--ui-border-strong)] px-3 py-2 text-sm font-medium disabled:opacity-50';
const statusLabel: Record<MeetingRecordingStatus, string> = {
  starting: 'Đang chuẩn bị ghi hình',
  active: 'Đang ghi hình',
  ending: 'Đang xử lý video',
  complete: 'Video sẵn sàng',
  failed: 'Ghi hình gặp lỗi',
};

const timeFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

interface ArchiveButtonProps {
  roomId: string;
  inCall?: {
    livekitSid: string;
    isRecording: boolean;
    control?: MeetingRecordingControl;
  };
}

function download(href: string, name?: string) {
  const link = document.createElement('a');
  link.href = href;
  link.rel = 'noreferrer';
  if (name) link.download = name;
  else link.target = '_blank';
  document.body.append(link);
  link.click();
  link.remove();
}

export function MeetingArchiveButton({ roomId, inCall }: ArchiveButtonProps) {
  const [open, setOpen] = useState(false);
  const [captures, setCaptures] = useState<MeetingCapture[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [working, setWorking] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const next = await listMeetingCaptures(roomId, controller.signal);
        if (controller.signal.aborted) return;
        setCaptures(next);
        setLoadError(false);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(load, 4000);
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [open, refresh, roomId]);

  const current = captures?.find((capture) => capture.livekit_sid === inCall?.livekitSid && !capture.ended_at);
  const running = current?.recordings.find(({ status }) =>
    status === 'starting' || status === 'active' || status === 'ending'
  );
  const hasRunningRecording = !!running || !!inCall?.isRecording;
  const recordingVisible = !!inCall?.isRecording;
  const canRecord = !!inCall?.control;
  const recordLabel = recordingVisible ? 'Đang ghi' : canRecord ? 'Ghi hình' : 'Bản ghi';
  const recordTitle = recordingVisible ? 'Đang ghi hình — mở điều khiển và bản ghi' : canRecord ? 'Ghi hình cuộc họp' : 'Bản ghi cuộc họp';
  const stopReady = running?.status === 'active' || running?.status === 'starting';

  async function act(action: () => Promise<void>) {
    setWorking(true);
    setActionError('');
    try {
      await action();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Không thể thực hiện thao tác.');
    } finally {
      setWorking(false);
    }
  }

  function toggleRecording() {
    const control = inCall?.control;
    if (!control) return;
    void act(async () => {
      try {
        const video = running ? await stopMeetingRecording(roomId, running.id, control) : await startMeetingRecording(roomId, control);
        if (video) setCaptures(previous => {
          const existing = previous?.find(capture => capture.livekit_sid === inCall?.livekitSid && !capture.ended_at);
          if (!existing) return previous;
          return previous!.map(capture => capture.id === existing.id
            ? { ...capture, recordings: [video, ...capture.recordings.filter(item => item.id !== video.id)] }
            : capture);
        });
      } finally {
        setRefresh((attempt) => attempt + 1);
      }
    });
  }

  async function removeArchive(kind: 'video' | 'transcript', id: string) {
    if (!(await confirmAction(kind === 'video' ? 'Xóa vĩnh viễn video cuộc họp này?' : 'Xóa vĩnh viễn bản chép lời này?'))) return;
    void act(async () => {
      if (kind === 'video') await deleteMeetingRecording(roomId, id);
      else await deleteMeetingTranscript(roomId, id);
      setCaptures(previous => previous?.map(capture => kind === 'video'
        ? { ...capture, recordings: capture.recordings.filter(video => video.id !== id) }
        : capture.id === id ? { ...capture, has_transcript: false } : capture) ?? null);
      setRefresh(value => value + 1);
    });
  }

  async function downloadTranscript(captureId: string) {
    const transcript = await readMeetingTranscript(roomId, captureId);
    const file = new Blob([transcript], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(file);
    download(url, `ban-chep-loi-${captureId}.txt`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const actualCaptures = captures?.filter((capture) =>
    capture.has_transcript || capture.recordings.length > 0 || capture.livekit_sid === inCall?.livekitSid
  );
  return (
    <>
      <button
        type="button"
        aria-label={inCall ? recordTitle : 'Bản ghi cuộc họp'}
        title={inCall ? recordTitle : 'Bản ghi cuộc họp'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        data-tone={inCall && (canRecord || recordingVisible) ? (recordingVisible ? 'recording' : 'record') : undefined}
        className={inCall
          ? 'meeting-tool meeting-tool-record'
          : `${buttonClass} justify-center bg-[var(--ui-surface)] text-[var(--ui-text)] hover:bg-[var(--ui-hover)]`}
      >
        {inCall && (canRecord || recordingVisible)
          ? <Circle size={21} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
          : <Archive size={inCall ? 21 : 16} aria-hidden="true" />}
        {inCall ? <span>{recordLabel}</span> : 'Bản ghi cuộc họp'}
      </button>
      <Modal isOpen={open} onClose={() => setOpen(false)} title={canRecord ? "Ghi hình và bản ghi cuộc họp" : "Bản ghi cuộc họp"}>
        {inCall?.control && (
          <div className="space-y-2">
            <button
              type="button"
              className={`${buttonClass} bg-rose-700 text-white`}
              disabled={working || !captures || loadError || (hasRunningRecording && !stopReady)}
              onClick={toggleRecording}
            >
              {hasRunningRecording ? <Square size={15} fill="currentColor" aria-hidden="true" /> : <Circle size={15} fill="currentColor" aria-hidden="true" />}
              {hasRunningRecording ? (stopReady ? 'Dừng ghi hình' : statusLabel[running?.status ?? 'starting']) : 'Bắt đầu ghi hình'}
            </button>
            <p className="m-0 text-sm text-[var(--ui-muted)]">Ghi âm thanh, camera, màn hình chia sẻ, bảng trắng, slide và hoạt động game chung. Video tự kết thúc khi người cuối rời phòng.</p>
            {running?.status === 'starting' && <p role="status" className="m-0 text-sm text-[var(--ui-muted)]">Đang khởi tạo. Bạn có thể yêu cầu dừng ngay.</p>}
            {running?.status === 'ending' && <p role="status" className="m-0 text-sm text-[var(--ui-muted)]">Đã yêu cầu dừng. Hệ thống đang hoàn tất video; không cần ở lại phòng.</p>}
          </div>
        )}
        {actionError && <p role="alert" className="m-0 text-sm text-[var(--ui-danger)]">{actionError}</p>}
        {loadError && <p role="alert" className="m-0 text-sm text-[var(--ui-danger)]">Không tải được danh sách bản ghi.</p>}
        {!captures && !loadError && <p role="status" className="m-0 text-sm text-[var(--ui-muted)]">Đang tải bản ghi…</p>}
        {actualCaptures?.length === 0 && <p className="m-0 text-sm text-[var(--ui-muted)]">Chưa có bản ghi từ các cuộc gọi bạn đã tham gia.</p>}
        {actualCaptures?.map((capture) => (
          <section key={capture.id} className="space-y-2 rounded-lg border border-[var(--ui-border)] bg-[var(--ui-raised)] p-3 text-[var(--ui-text)]">
            <h4 className="m-0 text-sm font-semibold">{timeFormat.format(new Date(capture.started_at))}</h4>
            {capture.has_transcript ? (
              <div className="flex flex-wrap gap-2">
              {capture.can_download !== false && <button type="button" disabled={working} className={buttonClass} onClick={() => void act(() => downloadTranscript(capture.id))}>
                <Download size={15} aria-hidden="true" /> Tải bản chép lời (.txt)
              </button>}
              {capture.can_delete && capture.ended_at && <button type="button" disabled={working} className={buttonClass} onClick={() => removeArchive('transcript', capture.id)}><Trash2 size={15} /> Xóa bản chép lời</button>}
              </div>
            ) : capture.livekit_sid === inCall?.livekitSid && (
              <p className="m-0 text-sm text-[var(--ui-muted)]">Chưa có lời thoại đã chốt.</p>
            )}
            {capture.recordings.map((video) => (
              <div key={video.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{statusLabel[video.status]} · {timeFormat.format(new Date(video.started_at))}</span>
                {video.status === 'complete' && capture.can_download !== false && (
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={working}
                    onClick={() => void act(async () => {
                      const { url } = await getMeetingRecordingDownload(roomId, video.id);
                      download(url);
                    })}
                  >
                    <Download size={15} aria-hidden="true" /> Tải video (.mp4)
                  </button>
                )}
                {video.status === 'failed' && <span className="text-xs text-[var(--ui-danger)]">{video.failure_reason === 'start_timeout' ? 'Không xác nhận được việc bắt đầu ghi.' : video.failure_reason === 'no_output' ? 'Không tìm thấy video đầu ra.' : 'Không có video hoàn chỉnh để tải.'}</span>}
                {capture.can_delete && (video.status === 'starting' || video.status === 'active') && video.id !== running?.id && <button type="button" disabled={working} className={buttonClass} onClick={() => void act(async () => {
                  await stopMeetingRecording(roomId, video.id);
                  setRefresh(value => value + 1);
                })}><Square size={15} /> Dừng ghi hình</button>}
                {capture.can_delete && (video.status === 'complete' || video.status === 'failed') && <button type="button" disabled={working} className={buttonClass} onClick={() => removeArchive('video', video.id)}><Trash2 size={15} /> Xóa video</button>}
              </div>
            ))}
          </section>
        ))}
      </Modal>
    </>
  );
}
