import { useState } from 'react';
import { useLocalParticipant } from '@livekit/components-react';
import { Mic, MicOff, ScreenShare, ScreenShareOff, Video as VideoIcon, VideoOff } from 'lucide-react';
import { useMeetingContext } from './MeetingContext';

interface MeetingControlsProps {
  /** e.g. the room has ended -- keeps the buttons visually consistent with other footer controls. */
  disabled: boolean;
}

/**
 * Mic/camera toggle buttons. Renders disabled placeholders until the LiveKit room connection is
 * actually established (`useMeetingContext().connected`) since `useLocalParticipant` requires a
 * live room context; once connected it reflects and drives the real LiveKit track state.
 */
export function MeetingControls({ disabled }: MeetingControlsProps) {
  const { connected } = useMeetingContext();

  if (!connected) {
    return (
      <>
        {[
          { label: 'Micro', Icon: Mic },
          { label: 'Camera', Icon: VideoIcon },
          { label: 'Chia sẻ', Icon: ScreenShare },
        ].map(({ label, Icon }) => (
          <button key={label} type="button" disabled className="meeting-tool" title="Đang kết nối cuộc gọi..." aria-label={label}>
            <Icon size={21} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </>
    );
  }

  return <ConnectedControls disabled={disabled} />;
}

function ConnectedControls({ disabled }: MeetingControlsProps) {
  const { isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled, localParticipant } = useLocalParticipant();
  // Guards against a second click firing while `setScreenShareEnabled` (which awaits the
  // browser's native picker) is still in flight -- `isScreenShareEnabled` only flips once the
  // track publish/unpublish actually resolves, so without this a fast double-click could
  // trigger two concurrent picker prompts.
  const [isScreenSharePending, setIsScreenSharePending] = useState(false);
  // Surfaces a denied permission / unavailable device for mic or camera -- LiveKit's own
  // `setMicrophoneEnabled`/`setCameraEnabled` reject in that case (see livekit-client's
  // `setTrackEnabled`, which already serializes concurrent calls to the same source
  // internally, so this only needs to catch the rejection, not guard against races). Without
  // this the rejection was unhandled and the user got no feedback at all -- the button itself
  // never gets stuck since it reflects the real (unchanged) LiveKit track state either way.
  const [mediaError, setMediaError] = useState<string | null>(null);

  const handleToggleMicrophone = async () => {
    setMediaError(null);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch {
      setMediaError('Không thể truy cập micro. Vui lòng kiểm tra quyền truy cập thiết bị.');
    }
  };

  const handleToggleCamera = async () => {
    setMediaError(null);
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch {
      setMediaError('Không thể truy cập camera. Vui lòng kiểm tra quyền truy cập thiết bị.');
    }
  };

  const handleToggleScreenShare = async () => {
    if (isScreenSharePending) return;
    setIsScreenSharePending(true);
    try {
      await localParticipant.setScreenShareEnabled(!isScreenShareEnabled, { audio: true });
    } catch {
      // Expected for a cancelled/denied browser picker or a failed publish -- LiveKit already
      // leaves `isScreenShareEnabled` false in that case, so there's nothing else to reset here.
      // Surfacing this as a blocking error would be misleading since cancelling the picker is a
      // normal, non-exceptional user action.
    } finally {
      setIsScreenSharePending(false);
    }
  };

  return (
    <>
      {mediaError && (
        <div
          onClick={() => setMediaError(null)}
          title="Bấm để ẩn thông báo"
          style={{
            position: 'fixed',
            bottom: 88,
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#450A0A',
            border: '1px solid #7F1D1D',
            color: '#FCA5A5',
            padding: '8px 16px',
            borderRadius: 8,
            fontSize: 12.5,
            cursor: 'pointer',
            zIndex: 50,
            whiteSpace: 'nowrap',
          }}
        >
          {mediaError}
        </div>
      )}

      <button
        type="button"
        onClick={handleToggleMicrophone}
        disabled={disabled}
        className="meeting-tool"
        data-tone={!isMicrophoneEnabled ? 'off' : undefined}
        aria-label={isMicrophoneEnabled ? 'Tắt micro' : 'Bật micro'}
        aria-pressed={isMicrophoneEnabled}
        title={isMicrophoneEnabled ? 'Tắt micro' : 'Bật micro'}
      >
        {isMicrophoneEnabled ? <Mic size={21} aria-hidden="true" /> : <MicOff size={21} aria-hidden="true" />}
        <span>Micro</span>
      </button>

      <button
        type="button"
        onClick={handleToggleCamera}
        disabled={disabled}
        className="meeting-tool"
        data-tone={!isCameraEnabled ? 'off' : undefined}
        aria-label={isCameraEnabled ? 'Tắt camera' : 'Bật camera'}
        aria-pressed={isCameraEnabled}
        title={isCameraEnabled ? 'Tắt camera' : 'Bật camera'}
      >
        {isCameraEnabled ? <VideoIcon size={21} aria-hidden="true" /> : <VideoOff size={21} aria-hidden="true" />}
        <span>Camera</span>
      </button>

      <button
        type="button"
        onClick={handleToggleScreenShare}
        disabled={disabled || isScreenSharePending}
        className="meeting-tool"
        data-tone={isScreenShareEnabled ? 'selected' : undefined}
        aria-label={isScreenShareEnabled ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
        aria-pressed={isScreenShareEnabled}
        title={isScreenShareEnabled ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
      >
        {isScreenShareEnabled ? <ScreenShareOff size={21} aria-hidden="true" /> : <ScreenShare size={21} aria-hidden="true" />}
        <span>Chia sẻ</span>
      </button>
    </>
  );
}
