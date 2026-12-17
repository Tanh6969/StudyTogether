import { ConversationTimestamp } from '../../../components/chat/ConversationTimestamp';
import { FramedAvatar } from '../../../components/ui/FramedAvatar';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useConnectionState, useLocalParticipant } from '@livekit/components-react';
import { ConnectionState } from 'livekit-client';
import { Captions } from 'lucide-react';
import { streamMeetingCaptions } from '../../../lib/meeting.api';
import { ApiError } from '../../../lib/apiClient';
import type { StudyRoomMember } from '../../../lib/studyRoom.types';
import type { MeetingCaption } from '../../../lib/meeting.types';
import { getAvatarColor, getAvatarInitials } from '../../../utils/avatarUtils';
import { useMeetingContext } from './MeetingContext';

interface MeetingCaptionsProps {
  roomId: string;
  clientSessionId: string;
  members?: StudyRoomMember[];
}

type StreamState = 'opening' | 'listening' | 'reconnecting' | 'unavailable';
const STATUS_TEXT: Record<StreamState, string> = {
  opening: 'Đang mở phụ đề…',
  listening: 'Đang tự động lưu lời thoại',
  reconnecting: 'Đang kết nối lại phụ đề…',
  unavailable: 'Tạm gián đoạn chép lời.',
};
const HISTORY_SIZE = 120;

export function MeetingCaptions(props: MeetingCaptionsProps) {
  const { captionsAvailable, connected } = useMeetingContext();
  if (!captionsAvailable || !connected) return null;
  return <ConnectedCaptions key={props.clientSessionId} {...props} />;
}

function ConnectedCaptions({ roomId, clientSessionId, members }: MeetingCaptionsProps) {
  const { localParticipant } = useLocalParticipant();
  const connectionState = useConnectionState();
  const participantSid = localParticipant.sid;
  const [enabled, setEnabled] = useState(false);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<StreamState>('opening');
  const [captions, setCaptions] = useState<MeetingCaption[]>([]);
  const scrollArea = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const activeCapture = useRef<string | undefined>(undefined);
  const retries = useRef(0);

  useEffect(() => {
    if (connectionState !== ConnectionState.Connected || !participantSid) {
      setCaptions((lines) => lines.filter((line) => line.final));
      setState('reconnecting');
      return;
    }
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let blocked = false;
    setState('opening');

    void streamMeetingCaptions(roomId, clientSessionId, participantSid, (event) => {
      switch (event.type) {
        case 'ready':
          if (event.capture_id && event.capture_id !== activeCapture.current) {
            if (activeCapture.current) setCaptions([]);
            activeCapture.current = event.capture_id;
          }
          setState('listening');
          break;
        case 'reconnecting':
          setState('reconnecting');
          setCaptions((lines) => lines.filter((line) =>
            line.final || (event.speaker_id && line.speaker_id !== event.speaker_id)
          ));
          break;
        case 'caption':
          if (event.final && event.text) retries.current = 0;
          setState('listening');
          setCaptions((lines) => {
            const previous = lines.find((line) => line.id === event.id);
            if (previous?.final) return lines;
            if (!event.text) return lines.filter((line) => line.id !== event.id);
            if (previous) return lines.map((line) => line.id === event.id ? { ...event, spoken_at: event.spoken_at || previous.spoken_at } : line);
            return [...lines, event].slice(-HISTORY_SIZE);
          });
          break;
      }
    }, controller.signal).catch((error: unknown) => {
      blocked = error instanceof ApiError && [401, 403, 404, 409].includes(error.status);
    }).finally(() => {
      if (controller.signal.aborted) return;
      setCaptions((lines) => lines.filter((line) => line.final));
      setState('unavailable');
      if (!blocked) {
        const delay = Math.min(1500 * 2 ** retries.current, 20_000);
        retries.current += 1;
        retryTimer = setTimeout(() => setRetry((attempt) => attempt + 1), delay);
      }
    });

    return () => {
      controller.abort();
      clearTimeout(retryTimer);
    };
  }, [clientSessionId, connectionState, participantSid, retry, roomId]);

  useLayoutEffect(() => {
    const list = scrollArea.current;
    if (followLatest.current && list) list.scrollTop = list.scrollHeight;
  }, [captions, enabled]);

  function toggleCaptions() {
    if (!enabled) followLatest.current = true;
    setEnabled(!enabled);
  }

  return (
    <>
      {!enabled && <span role="status" className="sr-only">{STATUS_TEXT[state]}</span>}
      <button
        type="button"
        className="meeting-tool meeting-tool--captions"
        data-tone={enabled ? 'selected' : undefined}
        onClick={toggleCaptions}
        aria-label="Phụ đề tiếng Việt"
        aria-pressed={enabled}
        title={enabled ? 'Tắt phụ đề tiếng Việt' : `Bật phụ đề tiếng Việt · ${STATUS_TEXT[state]}`}
      >
        <Captions size={21} aria-hidden="true" />
        <span>Phụ đề</span>
        <i aria-hidden="true" className="meeting-caption-status" data-status={state} />
      </button>
      {enabled && (
        <aside
          aria-label="Lời thoại trong cuộc gọi"
          className="absolute bottom-[calc(100%+10px)] left-1/2 z-10 w-[min(36rem,calc(100vw-1rem))] -translate-x-1/2 overflow-hidden rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-text)] shadow-xl"
        >
          <div
            ref={scrollArea}
            tabIndex={0}
            className="max-h-[min(13rem,30dvh)] min-h-12 space-y-2 overflow-y-auto px-3 py-3 sm:px-4"
            onScroll={(event) => {
              const list = event.currentTarget;
              followLatest.current = list.scrollHeight - list.clientHeight - list.scrollTop < 24;
            }}
          >
            {captions.map((line) => (
              <div key={line.id} className="flex items-start gap-2.5">
                <FramedAvatar size={28} userId={line.speaker_id} initials={getAvatarInitials(line.speaker_name)}
                  color={getAvatarColor(line.speaker_name)}
                  frame={members?.find((member) => member.user_id === line.speaker_id)?.user.avatar_frame} />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="break-all text-xs font-semibold">{line.speaker_name}</span>
                    <ConversationTimestamp value={line.spoken_at} />
                  </div>
                  <div className={`break-words text-sm leading-snug sm:text-base ${line.final ? '' : 'text-[var(--ui-muted)]'}`}>
                    {line.text}
                  </div>
                </div>
              </div>
            ))}
            {(!captions.length || state !== 'listening') && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--ui-muted)]">
                <p role="status" className="m-0">{STATUS_TEXT[state]}</p>
                {state === 'unavailable' && (
                  <button
                    type="button"
                    onClick={() => setRetry((attempt) => attempt + 1)}
                    className="cursor-pointer rounded-md bg-[var(--ui-raised)] px-2.5 py-1 font-medium text-[var(--ui-text)] hover:bg-[var(--ui-hover)]"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
