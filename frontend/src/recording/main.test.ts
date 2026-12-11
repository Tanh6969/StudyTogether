import { beforeEach, expect, it, vi } from 'vitest';
import { encodeFrame, SCENE_FRAME } from './sceneProtocol';
const fake = vi.hoisted(() => {
  const callbacks = new Map<string, (...args: any[]) => void>();
  const room = { remoteParticipants: new Map<string, unknown>(), on: vi.fn((event: string, cb: (...args: any[]) => void) => callbacks.set(event, cb)), connect: vi.fn(async () => {}), startAudio: vi.fn(async () => {}) };
  return { room, callbacks };
});
vi.mock('livekit-client', () => ({
  Room: class { constructor() { return fake.room; } },
  RoomEvent: Object.fromEntries(['ParticipantConnected','ParticipantDisconnected','TrackPublished','TrackUnpublished','TrackSubscribed','TrackUnsubscribed','TrackMuted','TrackUnmuted','ActiveSpeakersChanged','ParticipantNameChanged','Reconnected','Disconnected','DataReceived'].map(x => [x,x])),
  Track: { Source: {Camera:'camera',ScreenShare:'share'} },
}));
beforeEach(() => {
  vi.resetModules(); fake.room.remoteParticipants.clear(); fake.callbacks.clear();
  document.body.innerHTML = '<div id="recording-root"></div>';
  history.replaceState(null, '', '/recording.html?url=wss%3A%2F%2Ftest.invalid&token=test');
});
it('renders camera-off users, switches to shared screen and keeps audio separate', async () => {
  const attach = vi.fn((element?: HTMLMediaElement) => element ?? document.createElement('audio'));
  const track = { attach, detach: vi.fn() };
  const p = { identity:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', name:'Test One', isSpeaking:true,
    getTrackPublication: vi.fn(() => ({isMuted:true,track})),
    videoTrackPublications: new Map(), audioTrackPublications: new Map([['a',{trackSid:'a',track,isMuted:false}]]) };
  fake.room.remoteParticipants.set(p.identity,p);
  fake.room.remoteParticipants.set('captions-agent',{identity:'captions-agent'});
  await import('./main');
  await vi.waitFor(() => expect(document.querySelector('.avatar')?.textContent).toBe('TO'));
  expect(document.querySelectorAll('.tile')).toHaveLength(1);
  expect((document.querySelector('video') as HTMLVideoElement).hidden).toBe(true);
  expect(document.querySelector('audio')).not.toBeNull();
  p.videoTrackPublications.set('share',{source:'share',trackSid:'share',track,isMuted:false});
  fake.callbacks.get('TrackSubscribed')?.();
  expect(document.querySelector('main')?.classList.contains('sharing')).toBe(true);
  expect(document.querySelectorAll('.tile')).toHaveLength(2);
  expect((document.querySelector('.share video') as HTMLVideoElement).hidden).toBe(false);
  p.videoTrackPublications.clear(); fake.callbacks.get('TrackUnpublished')?.();
  expect(document.querySelector('main')?.classList.contains('sharing')).toBe(false);
  expect(document.querySelectorAll('.tile')).toHaveLength(1);
  fake.callbacks.get('Disconnected')?.();
});

it('composites whiteboard, slide and game into a single recorder view', async () => {
  const p={identity:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',name:'Test',isSpeaking:false,
    getTrackPublication:()=>undefined,videoTrackPublications:new Map(),audioTrackPublications:new Map()};
  fake.room.remoteParticipants.set(p.identity,p);
  await import('./main');
  await vi.waitFor(()=>expect(fake.callbacks.has('DataReceived')).toBe(true));
  const receive=fake.callbacks.get('DataReceived')!;
  for(const mode of ['whiteboard','presentation','game'] as const) {
    const packets=encodeFrame(mode,1,'data:image/jpeg;base64,/9j/AAAA');
    for(const packet of packets)receive(packet,p,undefined,SCENE_FRAME);
  }
  expect(document.querySelectorAll('.shared-scene')).toHaveLength(3);
  expect(document.querySelectorAll('.people .tile')).toHaveLength(1);
  expect(document.querySelector('main')?.classList.contains('sharing')).toBe(true);
  fake.callbacks.get('Disconnected')?.();
});
