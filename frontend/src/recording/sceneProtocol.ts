export const SCENE_PRESENCE = 'studytogether-recording-presence-v1';
export const SCENE_FRAME = 'studytogether-recording-frame-v1';
export const MODES = ['whiteboard','presentation','game'] as const;
export type SceneMode = typeof MODES[number];
export const SCENE_LABEL: Record<SceneMode,string> = {
  whiteboard:'Bảng trắng', presentation:'Slide bài giảng', game:'Giải lao - Phấn Trắng'
};
export const MAX_FRAME_CHARS = 48000;
const CHUNK = 10000;
export const SCENE_TTL = 4500;

export function isMode(x: unknown): x is SceneMode {
  return typeof x === 'string' && (MODES as readonly string[]).includes(x);
}
export interface Candidate { id: string; priority: number }
export function elected(candidates: Candidate[]): string | undefined {
  return [...candidates].sort((a,b) => b.priority-a.priority || a.id.localeCompare(b.id))[0]?.id;
}
export function encodeFrame(mode: SceneMode, seq: number, image: string): Uint8Array<ArrayBuffer>[] {
  if (!image.startsWith('data:image/jpeg;base64,')) return [];
  const data=image.slice('data:image/jpeg;base64,'.length);
  if (!data.length || data.length > MAX_FRAME_CHARS) return [];
  const total=Math.ceil(data.length/CHUNK);
  return Array.from({length:total},(_,part)=>new TextEncoder().encode(JSON.stringify({
    mode,seq,part,total,data:data.slice(part*CHUNK,(part+1)*CHUNK)
  })));
}
interface PartialFrame { seq:number; parts: Array<string | undefined>; at:number }
export class SceneReceiver {
  private partial = new Map<string,PartialFrame>();
  private latest = new Map<string,number>();
  accept(sender:string, raw:Uint8Array, now=Date.now()): {mode:SceneMode; src:string} | undefined {
    if (raw.byteLength > 12000) return;
    try {
      const p=JSON.parse(new TextDecoder().decode(raw));
      if (!isMode(p.mode) || !Number.isSafeInteger(p.seq) || p.seq<0 ||
          !Number.isInteger(p.total) || p.total<1 || p.total>Math.ceil(MAX_FRAME_CHARS/CHUNK) ||
          !Number.isInteger(p.part) || p.part<0 || p.part>=p.total ||
          typeof p.data!=='string' || p.data.length>CHUNK || !/^[A-Za-z0-9+/=]+$/.test(p.data)) return;
      const key=sender+':'+p.mode;
      if (p.seq <= (this.latest.get(key) ?? -1)) return;
      let frame=this.partial.get(key);
      if (frame && (p.seq<frame.seq || (p.seq===frame.seq && frame.parts.length!==p.total))) return;
      if (!frame || frame.seq!==p.seq) {
        frame={seq:p.seq,parts:Array(p.total).fill(undefined),at:now};
        this.partial.set(key,frame);
      }
      frame.parts[p.part]=p.data;
      if (frame.parts.some(x=>x===undefined)) return;
      const joined=frame.parts.join('');
      this.partial.delete(key);
      if (joined.length>MAX_FRAME_CHARS || !joined.startsWith('/9j/')) return;
      this.latest.set(key,p.seq);
      return {mode:p.mode,src:'data:image/jpeg;base64,'+joined};
    } catch { return; }
  }
  prune(now=Date.now()) {
    for (const [key,frame] of this.partial) if(now-frame.at>SCENE_TTL) this.partial.delete(key);
  }
  forget(sender:string) {
    for(const key of this.partial.keys()) if(key.startsWith(sender+':')) this.partial.delete(key);
    for(const key of this.latest.keys()) if(key.startsWith(sender+':')) this.latest.delete(key);
  }
}
