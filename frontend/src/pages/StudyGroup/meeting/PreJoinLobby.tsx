import { ThemeToggle } from '../../../components/ui/ThemeToggle';
import { StudySelect } from '../../../components/ui/StudySelect';
import { FramedAvatar } from '../../../components/ui/FramedAvatar';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Mic, MicOff, Video as VideoIcon, VideoOff, Loader2, ArrowLeft, ArrowRight, BookOpen, Info, SlidersHorizontal } from 'lucide-react';
import { RestrictionBanner } from '../../../components/ui/RestrictionBanner';
import type { BanResponse } from '../../../lib/moderation.types';
import { MeetingArchiveButton } from './MeetingArchive';
import { usePreviewDevice } from './usePreviewDevice';
import './PreJoinLobby.css';

function PreviewAudioMeter({ stream }: { stream: MediaStream | null }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    setLevel(0);
    if (!stream?.getAudioTracks().length || typeof AudioContext === 'undefined') return;
    let context: AudioContext | undefined;
    let frame: number | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(samples);
        setLevel(Math.min(1, samples.reduce((sum, value) => sum + value, 0) / samples.length / 100));
        frame = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // An unavailable meter does not mean the microphone failed.
    }
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (context) void context.close().catch(() => {});
    };
  }, [stream]);
  return (
    <label className="prejoin-lobby__meter" data-active={!!stream}>
      Âm lượng micro
      <progress value={stream ? level : 0} max={1} aria-label="Mức âm lượng micro" />
    </label>
  );
}

export interface MediaJoinChoice {
  audioEnabled: boolean;
  videoEnabled: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
}

interface PreJoinLobbyProps {
  roomId: string;
  roomName: string;
  roomSubtitle?: string;
  workspaceSwitcher?: ReactNode;
  userId?: string;
  userName: string;
  userInitial: string;
  userColor: string;
  userAvatarUrl?: string;
  isJoining?: boolean;
  joinError?: string;
  /** Caller's own active 'join_room' restriction, if any -- shown up front and disables the
   * join button instead of only surfacing a 403 after they click it. */
  restrictionBan?: BanResponse;
  onJoin: (choice: MediaJoinChoice) => void;
  onBack: () => void;
}

/**
 * Pre-join lobby shown after the user has room membership but before they enter the live
 * LiveKit call -- lets them preview and toggle camera/mic (and pick a device) first, similar to
 * Zoom/Teams/Meet. Acquires its own local `getUserMedia` preview stream, entirely separate from
 * the stream LiveKit itself will acquire once `onJoin` mounts the real call.
 */
export function PreJoinLobby({
  roomId,
  roomName,
  roomSubtitle,
  workspaceSwitcher,
  userName,
  userInitial,
  userColor,
  userId,
  userAvatarUrl,
  isJoining = false,
  joinError,
  restrictionBan,
  onJoin,
  onBack,
}: PreJoinLobbyProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Landing directly here must not open the mic/camera or prompt for permission.
  const [camEnabled, setCamEnabled] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [microphones, setMicrophones] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [selectedMicId, setSelectedMicId] = useState('');
  const updateDevices = useCallback((devices: MediaDeviceInfo[]) => {
    setCameras(devices.filter((device) => device.kind === 'videoinput'));
    setMicrophones(devices.filter((device) => device.kind === 'audioinput'));
  }, []);
  // Each capture owns only its own device. Changing microphone settings must never
  // replace or detach the video stream (and vice versa).
  const camera = usePreviewDevice('video', camEnabled, selectedCameraId, updateDevices);
  const microphone = usePreviewDevice('audio', micEnabled, selectedMicId, updateDevices);
  const cameraStream = camera.stream;
  useEffect(() => {
    const preview = videoRef.current;
    if (preview) preview.srcObject = cameraStream;
    return () => {
      if (preview) preview.srcObject = null;
    };
  }, [cameraStream]);

  const handleJoin = () => {
    if (restrictionBan) return;
    onJoin({
      audioEnabled: micEnabled,
      videoEnabled: camEnabled,
      audioDeviceId: selectedMicId || undefined,
      videoDeviceId: selectedCameraId || undefined,
    });
  };

  const micStatus = !micEnabled ? 'Đang tắt' : microphone.failed ? 'Chưa truy cập được' : microphone.pending ? 'Đang kết nối' : 'Đang bật';
  const camStatus = !camEnabled ? 'Đang tắt' : camera.failed ? 'Chưa truy cập được' : camera.pending ? 'Đang kết nối' : 'Đang bật';
  return (
    <div className="prejoin-lobby">
      <header className="prejoin-lobby__bar">
        <div className="prejoin-lobby__bar-inner">
          <button type="button" className="prejoin-lobby__back" onClick={onBack} disabled={isJoining} aria-label="Quay lại không gian nhóm">
            <ArrowLeft aria-hidden="true" size={18} />
            <span>Về nhóm</span>
          </button>
          <div className="prejoin-lobby__bar-title">
            <span className="prejoin-lobby__brand-icon"><BookOpen aria-hidden="true" size={18} /></span>
            <div className="prejoin-lobby__bar-copy">
              <span>Không gian học</span>
              <strong>{roomName}</strong>
            </div>
          </div>
          <div className="prejoin-lobby__bar-action">{workspaceSwitcher}<ThemeToggle /></div>
        </div>
      </header>

      <main className="prejoin-lobby__main">
        <div className="prejoin-lobby__heading">
          <p className="prejoin-lobby__eyebrow">Sảnh phòng học</p>
          <h1>{roomName}</h1>
          {roomSubtitle && <p className="prejoin-lobby__description">{roomSubtitle}</p>}
        </div>

        <div className="prejoin-lobby__workspace">
          <section className="prejoin-lobby__preview" aria-label="Xem trước thiết bị">
            <div className="prejoin-lobby__picture" data-camera-active={!!cameraStream}>
              <div className="prejoin-lobby__picture-top">
                <span className="prejoin-lobby__picture-chip"><span aria-hidden="true" /> Xem trước</span>
                {camera.pending && <span className="prejoin-lobby__picture-chip" role="status"><Loader2 aria-hidden="true" size={15} className="prejoin-lobby__spin" /> Đang kết nối thiết bị</span>}
              </div>
              <video ref={videoRef} autoPlay muted playsInline aria-label="Xem trước camera"
                className="prejoin-lobby__video" hidden={!cameraStream} />
              {!cameraStream && (
                <div className="prejoin-lobby__identity">
                  <div className="prejoin-lobby__avatar">
                    <FramedAvatar userId={userId} size={68} initials={userInitial} color={userColor} avatarUrl={userAvatarUrl}
                      style={{ width: '100%', height: '100%' }} />
                  </div>
                  <strong>{userName}</strong>
                  <span>{camEnabled ? 'Camera chưa sẵn sàng' : 'Camera đang tắt'}</span>
                </div>
              )}
              <div className="prejoin-lobby__picture-bottom"><span>{userName}</span><span>{micEnabled ? <Mic aria-hidden="true" size={15} /> : <MicOff aria-hidden="true" size={15} />} {micStatus}</span></div>
            </div>

            <div className="prejoin-lobby__preview-tools">
              <div className="prejoin-lobby__toggles" aria-label="Bật hoặc tắt thiết bị">
                <button type="button" className="prejoin-lobby__toggle" aria-label="Micro" aria-pressed={micEnabled}
                  onClick={() => setMicEnabled((v) => !v)} disabled={isJoining}>
                  {micEnabled ? <Mic aria-hidden="true" size={18} /> : <MicOff aria-hidden="true" size={18} />}
                  <span>Micro</span>
                </button>
                <button type="button" className="prejoin-lobby__toggle" aria-label="Camera" aria-pressed={camEnabled}
                  onClick={() => setCamEnabled((v) => !v)} disabled={isJoining}>
                  {camEnabled ? <VideoIcon aria-hidden="true" size={18} /> : <VideoOff aria-hidden="true" size={18} />}
                  <span>Camera</span>
                </button>
              </div>
              <PreviewAudioMeter stream={microphone.stream} />
            </div>
          </section>

          <section className="prejoin-lobby__setup" aria-labelledby="prejoin-device-title">
            <div className="prejoin-lobby__setup-head">
              <span className="prejoin-lobby__setup-icon"><SlidersHorizontal aria-hidden="true" size={20} /></span>
              <div>
                <h2 id="prejoin-device-title">Thiết lập trước khi vào</h2>
                <p>Bạn có thể tham gia mà không bật camera hay micro.</p>
              </div>
            </div>

            {restrictionBan && <RestrictionBanner ban={restrictionBan} actionLabel="tham gia phòng học" />}
            {microphone.failed && <p className="prejoin-lobby__alert" role="alert">Không thể truy cập micro. Vui lòng kiểm tra quyền truy cập thiết bị của trình duyệt.</p>}
            {camera.failed && <p className="prejoin-lobby__alert" role="alert">Không thể truy cập camera. Vui lòng kiểm tra quyền truy cập thiết bị của trình duyệt.</p>}
            {joinError && <p className="prejoin-lobby__alert" role="alert">{joinError}</p>}

            <div className="prejoin-lobby__devices">
              <div className="prejoin-lobby__device">
                <span><Mic aria-hidden="true" size={16} /> Micro <small>{micStatus}</small></span>
                <StudySelect label="Chọn micro" value={selectedMicId} onChange={setSelectedMicId}
                  disabled={isJoining || microphones.length === 0}
                  options={[{ value: '', label: 'Mặc định hệ thống' }, ...microphones.map((d) => ({ value: d.deviceId, label: d.label || ('Micro ' + d.deviceId.slice(0, 6)) }))]} />
              </div>
              <div className="prejoin-lobby__device">
                <span><VideoIcon aria-hidden="true" size={16} /> Camera <small>{camStatus}</small></span>
                <StudySelect label="Chọn camera" value={selectedCameraId} onChange={setSelectedCameraId}
                  disabled={isJoining || cameras.length === 0}
                  options={[{ value: '', label: 'Mặc định hệ thống' }, ...cameras.map((d) => ({ value: d.deviceId, label: d.label || ('Camera ' + d.deviceId.slice(0, 6)) }))]} />
              </div>
            </div>

            <div className="prejoin-lobby__actions">
              <button type="button" className="prejoin-lobby__join" onClick={handleJoin}
                disabled={isJoining || !!restrictionBan}>
                {isJoining ? <Loader2 aria-hidden="true" size={18} className="prejoin-lobby__spin" /> : <ArrowRight aria-hidden="true" size={18} />}
                {isJoining ? 'Đang tham gia…' : 'Tham gia phòng học'}
              </button>
              <MeetingArchiveButton roomId={roomId} />
            </div>
            <p className="prejoin-lobby__notice"><Info aria-hidden="true" size={16} /><span>Nếu phòng bật chép lời, lời thoại qua micro được lưu khi bạn vào cuộc gọi. Ứng dụng sẽ báo khi cuộc gọi đang ghi hình.</span></p>
          </section>
        </div>
      </main>
    </div>
  );
}
