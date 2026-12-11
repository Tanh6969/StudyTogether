import { useEffect, useRef } from 'react';
import { useMaybeRoomContext } from '@livekit/components-react';
import { RoomEvent, type RemoteParticipant } from 'livekit-client';
import { isHuman } from './layout';
import { elected, encodeFrame, isMode, MAX_FRAME_CHARS, SCENE_FRAME, SCENE_LABEL, SCENE_PRESENCE, SCENE_TTL, type SceneMode } from './sceneProtocol';

type Game = {
  phase:string; round:number; rounds:number; drawer:string; mask:string; answer:string|null;
  players:{name:string;score:number}[]; feed:{name:string;text:string}[];
};
interface Props { mode:SceneMode|'video'; game:Game|null; gameDrawer:boolean; gameHost:boolean }
type Offer = Partial<Record<SceneMode,number>>;
type Seen = {offer:Offer; at:number};

function visibleSurface(mode:SceneMode) {
  const node=document.querySelector<HTMLElement>('[data-recording-surface="'+mode+'"]');
  const rect=node?.getBoundingClientRect();
  return rect && rect.width>1 && rect.height>1 ? node : null;
}
function fit(ctx:CanvasRenderingContext2D, mode:SceneMode, node:HTMLElement, x:number,y:number,w:number,h:number) {
  const region=(mode==='game'||mode==='presentation') ? node.querySelector<HTMLCanvasElement>('canvas') ?? node : node;
  const rect=region.getBoundingClientRect();
  if(!rect.width || !rect.height) return;
  const scale=Math.min(w/rect.width,h/rect.height);
  const ox=x+(w-rect.width*scale)/2, oy=y+(h-rect.height*scale)/2;
  ctx.save();
  ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
  ctx.fillStyle=mode==='game'?'#1f3b2d':'#ffffff';ctx.fillRect(ox,oy,rect.width*scale,rect.height*scale);
  const layers=region instanceof HTMLCanvasElement ? [region] : [...region.querySelectorAll('canvas')];
  for(const layer of layers) {
    const b=layer.getBoundingClientRect(), style=getComputedStyle(layer);
    if(!layer.width || !layer.height || !b.width || !b.height || style.visibility==='hidden' || style.display==='none') continue;
    ctx.globalAlpha=style.opacity ? Number(style.opacity) : 1;
    try{ctx.drawImage(layer,ox+(b.left-rect.left)*scale,oy+(b.top-rect.top)*scale,b.width*scale,b.height*scale);}catch{ /* stale canvas */ }
  }
  ctx.restore();
}
function renderFrame(canvas:HTMLCanvasElement, mode:SceneMode, game:Game|null):string|null {
  const surface=visibleSurface(mode);
  if (!surface && !(mode==='game' && game)) return null;
  // Reinitialize the origin-clean flag if an earlier shared canvas was tainted.
  canvas.width=960; canvas.height=540;
  const ctx=canvas.getContext('2d');
  if(!ctx)return null;
  ctx.fillStyle='#111827';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#f8fafc';ctx.font='bold 21px system-ui';ctx.fillText(SCENE_LABEL[mode],12,29);
  if(mode==='game' && game) {
    const phase:Record<string,string>={lobby:'Sảnh chờ',choosing:'Đang chọn từ',drawing:'Đang vẽ',turn_end:'Kết quả lượt',ended:'Kết thúc'};
    ctx.font='17px system-ui';
    ctx.fillText((phase[game.phase]||game.phase)+' | '+game.round+'/'+game.rounds,12,53,920);
    ctx.fillText((game.drawer?game.drawer+' | ':'')+(game.answer||game.mask||''),12,77,920);
    if(surface && surface.querySelector('canvas'))fit(ctx,mode,surface,12,88,654,438);
    else {ctx.fillStyle='#1f3b2d';ctx.fillRect(12,88,654,438);ctx.fillStyle='#f8fafc';ctx.fillText(phase[game.phase]||game.phase,32,130);}
    ctx.fillStyle='#f8fafc';ctx.font='bold 17px system-ui';ctx.fillText('Bảng điểm',680,110);
    ctx.font='15px system-ui';
    game.players.slice(0,10).forEach((p,i)=>ctx.fillText(p.name.slice(0,24)+'  '+p.score,680,135+i*23,265));
    ctx.font='bold 16px system-ui';ctx.fillText('Đoán',680,390);
    ctx.font='14px system-ui';game.feed.slice(-5).forEach((f,i)=>ctx.fillText((f.name?f.name+': ':'')+f.text,680,412+i*21,265));
  } else if(surface) {
    fit(ctx,mode,surface,12,40,canvas.width-24,canvas.height-52);
  }
  // Keep every packet below LiveKit's reliable payload cap and the total frame bounded.
  for(const quality of [.78,.58,.38,.22]) {
    try { const image=canvas.toDataURL('image/jpeg',quality);
      if(image.length <= MAX_FRAME_CHARS+23) return image;
    } catch { return null; }
  }
  // For complex boards, resize once rather than silently dropping every frame.
  const small=document.createElement('canvas');small.width=640;small.height=360;
  try {
    small.getContext('2d')?.drawImage(canvas,0,0,small.width,small.height);
    const image=small.toDataURL('image/jpeg',.45);
    return image.length<=MAX_FRAME_CHARS+23?image:null;
  } catch { return null; }
}

/** A recording-only publisher of allowlisted shared canvases, never a desktop/DOM screenshot.
 * One elected sender per visible surface; ordinary calls have no frame capture or upload. */
export function RecordingScenePublisher(props:Props) {
  const room=useMaybeRoomContext();
  const current=useRef(props);current.current=props;
  useEffect(()=>{
    if(!room)return;
    let timer:ReturnType<typeof setInterval>|undefined;
    let busy=false,disposed=false,seq=Date.now()*1000,lastPresence=0;
    const seen=new Map<string,Seen>();
    const last=new Map<SceneMode,{image:string;at:number}>();
    const canvas=document.createElement('canvas');canvas.width=960;canvas.height=540;
    const onData=(data:Uint8Array,p?:RemoteParticipant,_kind?:unknown,topic?:string)=>{
      if(topic!==SCENE_PRESENCE||!p||!isHuman(p.identity)||data.byteLength>512)return;
      try{
        const raw=JSON.parse(new TextDecoder().decode(data));
        const offer:Offer={};
        for(const [k,v] of Object.entries(raw))if(isMode(k)&&typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=3)offer[k]=v;
        seen.set(p.identity,{offer,at:Date.now()});
      }catch{/* ignore */}
    };
    const publish=async()=>{
      if(disposed||busy||!room.isRecording||room.state!=='connected')return;
      busy=true;
      try {
        const now=Date.now(), self=room.localParticipant.identity, p=current.current;
        const offer:Offer={};
        if(isMode(p.mode)&&visibleSurface(p.mode))offer[p.mode]=p.mode==='game'?(p.gameDrawer?3:2):2;
        // If everyone switches away, the game host still records public phase/scores.
        if(p.gameHost&&p.game&&offer.game===undefined)offer.game=1;
        const own=JSON.stringify(offer);
        if(now-lastPresence>=1000||JSON.stringify(seen.get(self)?.offer)!==own) {
          await room.localParticipant.publishData(new TextEncoder().encode(own),{topic:SCENE_PRESENCE,reliable:true});
          lastPresence=now;
        }
        seen.set(self,{offer,at:now});
        for(const [id,item] of seen)if(now-item.at>SCENE_TTL|| (id!==self&&!room.remoteParticipants.has(id)))seen.delete(id);
        for(const mode of Object.keys(offer).filter(isMode)) {
          const candidates=[...seen].filter(([,item])=>item.offer[mode]!==undefined).map(([id,item])=>({id,priority:item.offer[mode]!}));
          if(elected(candidates)!==self)continue;
          const image=renderFrame(canvas,mode,p.game);
          if(!image)continue;
          const prior=last.get(mode);
          if(prior?.image===image&&now-prior.at<2000)continue;
          const packets=encodeFrame(mode,++seq,image);
          for(const packet of packets) {
            if(disposed||!room.isRecording)break;
            await room.localParticipant.publishData(packet,{topic:SCENE_FRAME,reliable:true});
          }
          if(packets.length)last.set(mode,{image,at:now});
        }
      } catch { /* reconnect or overloaded data channel: next frame heals */ }
      finally {busy=false;}
    };
    const update=()=>{
      if(room.isRecording) {
        if(timer===undefined){lastPresence=0;void publish();timer=setInterval(()=>void publish(),500);}
      }else{
        if(timer!==undefined)clearInterval(timer);timer=undefined;seen.clear();last.clear();
      }
    };
    room.on(RoomEvent.DataReceived,onData);room.on(RoomEvent.RecordingStatusChanged,update);
    room.on(RoomEvent.Reconnected,update);update();
    return()=>{disposed=true;if(timer!==undefined)clearInterval(timer);
      room.off(RoomEvent.DataReceived,onData);room.off(RoomEvent.RecordingStatusChanged,update);room.off(RoomEvent.Reconnected,update);};
  },[room]);
  return null;
}
