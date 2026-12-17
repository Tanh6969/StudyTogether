import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PreJoinLobby } from './PreJoinLobby';

vi.mock('./MeetingArchive', () => ({ MeetingArchiveButton: () => <button>Lịch sử phòng</button> }));
afterEach(cleanup);
function setup(isJoining = false) {
  const onJoin = vi.fn();
  const onBack = vi.fn();
  render(<PreJoinLobby roomId="room-1" roomName="Toán ứng dụng" roomSubtitle="Phòng luyện tập"
    workspaceSwitcher={<button>Chuyển nhóm hoặc phòng học</button>} userName="Mạnh" userInitial="M"
    userColor="#204274" isJoining={isJoining} onJoin={onJoin} onBack={onBack} />);
  return { onJoin, onBack };
}
describe('pre-join workspace layout', () => {
  it('has the room navigation in the header and accessible preview controls, with camera and mic off by default', () => {
    const { onJoin, onBack } = setup();
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('button', { name: 'Chuyển nhóm hoặc phòng học' })).toBeInTheDocument();
    const back = within(header).getByRole('button', { name: 'Quay lại không gian nhóm' });
    expect(screen.getByRole('heading', { name: 'Toán ứng dụng', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Micro' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Camera' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('combobox', { name: 'Chọn micro' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Lịch sử phòng' })).toBeInTheDocument();
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Tham gia phòng học' }));
    expect(onJoin).toHaveBeenCalledExactlyOnceWith({
      audioEnabled: false, videoEnabled: false, audioDeviceId: undefined, videoDeviceId: undefined,
    });
  });
  it('prevents competing control changes while joining', () => {
    setup(true);
    expect(screen.getByRole('button', { name: 'Đang tham gia…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Quay lại không gian nhóm' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Micro' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Camera' })).toBeDisabled();
  });
});

describe('independent preview devices', () => {
  const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  afterEach(() => {
    if (original) Object.defineProperty(navigator, 'mediaDevices', original);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
  });

  function mockDevices() {
    const camera = { stop: vi.fn() };
    const microphone = { stop: vi.fn() };
    const video = { getTracks: () => [camera], getAudioTracks: () => [] };
    const audio = { getTracks: () => [microphone], getAudioTracks: () => [] };
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => constraints.video ? video : audio);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true, value: {
        getUserMedia,
        enumerateDevices: async () => [
          { kind: 'audioinput', deviceId: 'mic-b', label: 'Micro B' },
          { kind: 'videoinput', deviceId: 'cam-b', label: 'Camera B' },
        ],
      },
    });
    return { getUserMedia, video, camera, microphone };
  }

  it('keeps the same meter beside the controls while the microphone is toggled', async () => {
    const { getUserMedia } = mockDevices();
    setup();
    const mic = screen.getByRole('button', { name: 'Micro' });
    const meter = screen.getByRole('progressbar', { name: 'Mức âm lượng micro' });
    expect(meter).toHaveValue(0);
    fireEvent.click(mic);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false }));
    await waitFor(() => expect(meter.closest('label')).toHaveAttribute('data-active', 'true'));
    expect(screen.getByRole('progressbar', { name: 'Mức âm lượng micro' })).toBe(meter);
    fireEvent.click(mic);
    expect(meter.closest('label')).toHaveAttribute('data-active', 'false');
    expect(screen.getByRole('progressbar', { name: 'Mức âm lượng micro' })).toBe(meter);
    expect(meter).toHaveValue(0);
  });

  it('keeps the same visible camera stream while enabling, switching and disabling the microphone', async () => {
    const { getUserMedia, video, camera } = mockDevices();
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    const preview = screen.getByLabelText('Xem trước camera') as HTMLVideoElement;
    await waitFor(() => expect(preview).toBeVisible());
    expect(preview.srcObject).toBe(video);
    const microphone = screen.getByRole('button', { name: 'Micro' });
    fireEvent.click(microphone);
    expect(preview).toBeVisible();
    expect(preview.srcObject).toBe(video);
    await waitFor(() => expect(getUserMedia).toHaveBeenLastCalledWith({ audio: true, video: false }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Chọn micro' }));
    fireEvent.click(screen.getByRole('option', { name: 'Micro B' }));
    await waitFor(() => expect(getUserMedia).toHaveBeenLastCalledWith({ audio: { deviceId: { exact: 'mic-b' } }, video: false }));
    fireEvent.click(microphone);
    expect(preview).toBeVisible();
    expect(preview.srcObject).toBe(video);
    expect(camera.stop).not.toHaveBeenCalled();
    expect(getUserMedia.mock.calls.filter(([constraints]) => constraints.video)).toHaveLength(1);
  });

  it('does not tear down the microphone when toggling or changing camera', async () => {
    const { getUserMedia, microphone } = mockDevices();
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Micro' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Chọn camera' })).toBeEnabled());
    const camera = screen.getByRole('button', { name: 'Camera' });
    fireEvent.click(camera);
    await waitFor(() => expect(screen.getByLabelText('Xem trước camera')).toBeVisible());
    fireEvent.click(screen.getByRole('combobox', { name: 'Chọn camera' }));
    fireEvent.click(screen.getByRole('option', { name: 'Camera B' }));
    await waitFor(() => expect(getUserMedia).toHaveBeenLastCalledWith({ video: { deviceId: { exact: 'cam-b' } }, audio: false }));
    fireEvent.click(camera);
    expect(microphone.stop).not.toHaveBeenCalled();
    expect(getUserMedia.mock.calls.filter(([constraints]) => constraints.audio)).toHaveLength(1);
  });

  it('keeps showing the camera if microphone permission is denied', async () => {
    const { getUserMedia, video, camera } = mockDevices();
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    const preview = screen.getByLabelText('Xem trước camera') as HTMLVideoElement;
    await waitFor(() => expect(preview).toBeVisible());
    getUserMedia.mockRejectedValueOnce(new DOMException('not allowed', 'NotAllowedError'));
    fireEvent.click(screen.getByRole('button', { name: 'Micro' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể truy cập micro');
    expect(preview).toBeVisible();
    expect(preview.srcObject).toBe(video);
    expect(camera.stop).not.toHaveBeenCalled();
  });

  it('releases active and late-resolving streams when leaving the lobby', async () => {
    const { getUserMedia, camera, microphone } = mockDevices();
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Camera' }));
    await waitFor(() => expect(screen.getByLabelText('Xem trước camera')).toBeVisible());
    let resolveMicrophone!: (stream: { getTracks: () => typeof microphone[]; getAudioTracks: () => never[] }) => void;
    getUserMedia.mockReturnValueOnce(new Promise((resolve) => { resolveMicrophone = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Micro' }));
    cleanup();
    expect(camera.stop).toHaveBeenCalledOnce();
    resolveMicrophone({ getTracks: () => [microphone], getAudioTracks: () => [] });
    await waitFor(() => expect(microphone.stop).toHaveBeenCalledOnce());
  });
});
