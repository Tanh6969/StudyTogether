import { render, act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecordingScenePublisher } from './RecordingScenePublisher';
import { SCENE_FRAME, SCENE_PRESENCE, SceneReceiver } from './sceneProtocol';
const fake=vi.hoisted(()=>{
  const callbacks=new Map<string, (...args: unknown[])=>void>();
  const room={isRecording:false,state:'connected',remoteParticipants:new Map(),
    localParticipant:{identity:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',publishData:vi.fn(async (_data:Uint8Array,_opts:unknown)=>{})},
    on:vi.fn((event:string,fn:(...args:unknown[])=>void)=>callbacks.set(event,fn)),
    off:vi.fn((event:string)=>callbacks.delete(event))};
  return {room,callbacks};
});
vi.mock('@livekit/components-react',()=>({useMaybeRoomContext:()=>fake.room}));
vi.mock('livekit-client',()=>({RoomEvent:{DataReceived:'data',RecordingStatusChanged:'recording',Reconnected:'reconnected'}}));
const rect={width:800,height:450,x:0,y:0,top:0,left:0,right:800,bottom:450,toJSON:()=>({})};
const drawImage=vi.fn();
beforeEach(()=>{
  vi.useFakeTimers();
  fake.room.isRecording=false;fake.room.localParticipant.publishData.mockClear();
  fake.callbacks.clear();drawImage.mockClear();
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue(rect);
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({fillRect:vi.fn(),fillText:vi.fn(),save:vi.fn(),restore:vi.fn(),beginPath:vi.fn(),rect:vi.fn(),clip:vi.fn(),drawImage} as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/AAAA');
});
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
it('only sends allowlisted shared canvases while recording, and stops after recording ends',async()=>{
  const {rerender}=render(<><RecordingScenePublisher mode="whiteboard" game={null} gameDrawer={false} gameHost={false}/><div data-recording-surface="whiteboard"><canvas id="shared" width={800} height={450}/></div><canvas id="private" width={800} height={450}/></>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1500);});
  expect(fake.room.localParticipant.publishData).not.toHaveBeenCalled();
  fake.room.isRecording=true;
  await act(async()=>{fake.callbacks.get('recording')?.();await vi.advanceTimersByTimeAsync(600);});
  const sent=fake.room.localParticipant.publishData.mock.calls;
  expect(sent.some(([,opts])=>(opts as {topic:string}).topic===SCENE_PRESENCE)).toBe(true);
  const frames=sent.filter(([,opts])=>(opts as {topic:string}).topic===SCENE_FRAME);
  expect(frames.length).toBeGreaterThan(0);
  expect(new SceneReceiver().accept(fake.room.localParticipant.identity,frames[0][0])?.mode).toBe('whiteboard');
  expect(drawImage.mock.calls.some(([node])=>node.id==='shared')).toBe(true);
  expect(drawImage.mock.calls.some(([node])=>node.id==='private')).toBe(false);
  rerender(<RecordingScenePublisher mode="video" game={null} gameDrawer={false} gameHost={false}/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
  fake.room.isRecording=false;
  await act(async()=>{fake.callbacks.get('recording')?.();await vi.advanceTimersByTimeAsync(1000);});
  const n=fake.room.localParticipant.publishData.mock.calls.length;
  await act(async()=>{await vi.advanceTimersByTimeAsync(2000);});
  expect(fake.room.localParticipant.publishData.mock.calls.length).toBe(n);
});
