import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { listMeetingCaptures, readMeetingTranscript, startMeetingRecording, stopMeetingRecording } from '../../../lib/meeting.api';
import { MeetingArchiveButton } from './MeetingArchive';
import { PreJoinLobby } from './PreJoinLobby';

vi.mock('../../../lib/meeting.api', () => ({
  listMeetingCaptures: vi.fn(),
  readMeetingTranscript: vi.fn(),
  startMeetingRecording: vi.fn(),
  stopMeetingRecording: vi.fn(),
  deleteMeetingRecording: vi.fn(),
  deleteMeetingTranscript: vi.fn(),
}));

const startedAt = '2026-11-28T03:00:00Z';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('downloads the saved Vietnamese transcript after leaving the call', async () => {
  vi.mocked(listMeetingCaptures).mockResolvedValue([{
    id: 'capture', livekit_sid: 'RM_call', started_at: startedAt, ended_at: startedAt,
    has_transcript: true, recordings: [],
  }]);
  vi.mocked(readMeetingTranscript).mockResolvedValue('Hà: Không nộp thứ Ba.');
  const objectUrl = vi.fn(() => 'blob:transcript');
  const revokeObjectUrl = vi.fn();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = objectUrl;
    static revokeObjectURL = revokeObjectUrl;
  });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('ban-chep-loi-capture.txt');
    expect(this.href).toBe('blob:transcript');
  });

  render(<PreJoinLobby
    roomId="room"
    roomName="Phòng thử"
    userName="Hà"
    userInitial="H"
    userColor="#2563EB"
    onJoin={vi.fn()}
    onBack={vi.fn()}
  />);
  await userEvent.click(screen.getByRole('button', { name: 'Bản ghi cuộc họp' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Tải bản chép lời (.txt)' }));

  expect(readMeetingTranscript).toHaveBeenCalledWith('room', 'capture');
  expect(objectUrl).toHaveBeenCalledWith(expect.any(Blob));
  expect(click).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: 'Bắt đầu ghi hình' })).not.toBeInTheDocument();
});

it('binds the recording control to the connected participant and media session', async () => {
  vi.mocked(listMeetingCaptures).mockResolvedValue([]);
  vi.mocked(startMeetingRecording).mockResolvedValue({
    id: 'recording', status: 'starting', started_at: startedAt, ended_at: null,
  });
  const control = { client_session_id: 'current-tab', participant_sid: 'PA_current' };

  render(<MeetingArchiveButton roomId="room" inCall={{ livekitSid: 'RM_call', isRecording: false, control }} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ghi hình cuộc họp' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Bắt đầu ghi hình' }));

  expect(startMeetingRecording).toHaveBeenCalledWith('room', control);
});

it('exposes recording state on the toolbar and keeps recording actions permission-gated', async () => {
  vi.mocked(listMeetingCaptures).mockResolvedValue([]);
  const { rerender } = render(<MeetingArchiveButton roomId="room" inCall={{ livekitSid: 'RM_call', isRecording: true }} />);
  const button = screen.getByRole('button', { name: /Đang ghi hình/ });
  expect(button).toHaveAttribute('data-tone', 'recording');
  expect(button).toHaveTextContent('Đang ghi');
  await userEvent.click(button);
  expect(screen.queryByRole('button', { name: 'Bắt đầu ghi hình' })).not.toBeInTheDocument();
  rerender(<MeetingArchiveButton roomId="room" inCall={{ livekitSid: 'RM_call', isRecording: false }} />);
  expect(screen.getByRole('button', { name: 'Bản ghi cuộc họp' })).toHaveTextContent('Bản ghi');
});

it('stops the active recording through the labelled record control', async () => {
  vi.mocked(listMeetingCaptures).mockResolvedValue([{
    id: 'capture', livekit_sid: 'RM_call', started_at: startedAt, ended_at: null,
    has_transcript: false, recordings: [{ id: 'recording', status: 'active', started_at: startedAt, ended_at: null }],
  }]);
  const control = { client_session_id: 'current-tab', participant_sid: 'PA_current' };
  render(<MeetingArchiveButton roomId="room" inCall={{ livekitSid: 'RM_call', isRecording: true, control }} />);
  await userEvent.click(screen.getByRole('button', { name: /Đang ghi hình/ }));
  const stop = await screen.findByRole('button', { name: 'Dừng ghi hình' });
  await userEvent.click(stop);
  expect(stopMeetingRecording).toHaveBeenCalledWith('room', 'recording', control);
});

it('can request stop while recording is starting', async () => {
  vi.mocked(listMeetingCaptures).mockResolvedValue([{
    id: 'capture', livekit_sid: 'RM_call', started_at: startedAt, ended_at: null, has_transcript: false,
    recordings: [{ id: 'recording', status: 'starting', started_at: startedAt, ended_at: null }],
  }]);
  vi.mocked(stopMeetingRecording).mockResolvedValue({id:'recording',status:'ending',started_at:startedAt,ended_at:null});
  const control = { client_session_id: 'current-tab', participant_sid: 'PA_current' };
  render(<MeetingArchiveButton roomId="room" inCall={{ livekitSid: 'RM_call', isRecording: false, control }} />);
  await userEvent.click(screen.getByRole('button', { name: 'Ghi hình cuộc họp' }));
  const stop = await screen.findByRole('button', { name: 'Dừng ghi hình' });
  expect(stop).toBeEnabled();
  await userEvent.click(stop);
  expect(stopMeetingRecording).toHaveBeenCalledWith('room', 'recording', control);
});
