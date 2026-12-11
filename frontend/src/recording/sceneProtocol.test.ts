import { describe, expect, it } from 'vitest';
import { elected, encodeFrame, SceneReceiver, MAX_FRAME_CHARS } from './sceneProtocol';

describe('recorded shared surfaces',()=>{
  it('elects only one publisher, preferring the actual game drawer',()=>{
    expect(elected([{id:'b',priority:2},{id:'a',priority:2},{id:'z',priority:3}])).toBe('z');
    expect(elected([{id:'b',priority:2},{id:'a',priority:2}])).toBe('a');
  });
  it('reassembles a bounded frame in any order and rejects stale frames',()=>{
    const receiver=new SceneReceiver();
    const src='data:image/jpeg;base64,/9j/'+'A'.repeat(24000);
    const packets=encodeFrame('whiteboard',1,src);
    expect(packets).toHaveLength(3);
    expect(packets.every(p=>p.byteLength<12000)).toBe(true);
    expect(receiver.accept('user',packets[2])).toBeUndefined();
    expect(receiver.accept('user',packets[0])).toBeUndefined();
    expect(receiver.accept('user',packets[1])).toEqual({mode:'whiteboard',src});
    expect(receiver.accept('user',packets[1])).toBeUndefined();
  });
  it('keeps simultaneous game and slide frames independent and rejects overlarge inputs',()=>{
    const receiver=new SceneReceiver();
    const src='data:image/jpeg;base64,/9j/AAAA';
    expect(receiver.accept('a',encodeFrame('game',1,src)[0])?.mode).toBe('game');
    expect(receiver.accept('a',encodeFrame('presentation',1,src)[0])?.mode).toBe('presentation');
    expect(encodeFrame('game',2,'data:image/jpeg;base64,'+'A'.repeat(MAX_FRAME_CHARS+1))).toHaveLength(0);
    expect(receiver.accept('a',new TextEncoder().encode('{"mode":"game","seq":2,"part":0,"total":999999999,"data":"AAAA"}'))).toBeUndefined();
  });
});
