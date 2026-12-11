import { Room, RoomEvent, Track, type RemoteTrack, type RemoteParticipant } from 'livekit-client';
import { isHuman, initials, columns } from './layout';
import { SceneReceiver, SCENE_FRAME, SCENE_LABEL, SCENE_TTL, type SceneMode } from './sceneProtocol';
import './recording.css';

const root = document.getElementById('recording-root')!;
const header = document.createElement('header');
header.textContent = 'StudyTogether | Meeting recording';
const stage = document.createElement('main');
const shares = document.createElement('section');
shares.className = 'shares';
const people = document.createElement('section');
people.className = 'people';
const audio = document.createElement('div');
audio.hidden = true;
const empty = document.createElement('div');
empty.className = 'empty';
empty.textContent = 'StudyTogether';
stage.append(shares, people, empty);
root.append(header, stage, audio);

const room = new Room({ adaptiveStream: false, dynacast: false });
type Tile = { element: HTMLElement; avatar: HTMLElement; label: HTMLElement; media: HTMLVideoElement; track?: RemoteTrack };
const tiles = new Map<string, Tile>();
const scenes = new Map<SceneMode,{element:HTMLElement;image:HTMLImageElement;at:number;sender:string}>();
const receiver = new SceneReceiver();
const audioTracks = new Map<string, { track: RemoteTrack; element: HTMLMediaElement }>();

function tile(key: string, parent: HTMLElement, name: string, kind: 'camera' | 'share', track?: RemoteTrack, speaking = false) {
  let current = tiles.get(key);
  if (!current) {
    const element = document.createElement('article');
    element.className = 'tile ' + kind;
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    const label = document.createElement('span');
    label.className = 'name';
    const media = document.createElement('video');
    media.autoplay = true; media.playsInline = true; media.muted = true;
    element.append(avatar, media, label);
    current = { element, avatar, label, media };
    tiles.set(key, current);
  }
  if (current.element.parentElement !== parent) parent.append(current.element);
  current.avatar.textContent = initials(name);
  current.label.textContent = kind === 'share' ? name + ' | Screen share' : name;
  current.element.classList.toggle('speaking', speaking);
  if (current.track !== track) {
    current.track?.detach(current.media);
    current.track = track;
    if (track) track.attach(current.media);
  }
  current.media.hidden = !track;
  current.avatar.hidden = !!track;
}

function sync() {
  const participants = [...room.remoteParticipants.values()].filter(p => isHuman(p.identity));
  const visible = new Set<string>();
  const audible = new Set<string>();
  let shareCount = 0;
  function updateParticipant(p: RemoteParticipant) {
    const name = p.name || 'Participant';
    const camera = p.getTrackPublication(Track.Source.Camera);
    const cameraTrack = camera && !camera.isMuted ? camera.track : undefined;
    const cameraKey = p.identity + ':camera';
    visible.add(cameraKey);
    tile(cameraKey, people, name, 'camera', cameraTrack, p.isSpeaking);
    for (const pub of p.videoTrackPublications.values()) {
      if (pub.source !== Track.Source.ScreenShare || !pub.track || pub.isMuted) continue;
      const key = p.identity + ':' + pub.trackSid;
      visible.add(key); shareCount++;
      tile(key, shares, name, 'share', pub.track);
    }
    for (const pub of p.audioTrackPublications.values()) {
      if (!pub.track || pub.isMuted) continue;
      const key = pub.trackSid;
      audible.add(key);
      const previous = audioTracks.get(key);
      if (previous?.track === pub.track) continue;
      if (previous) { previous.track.detach(previous.element); previous.element.remove(); }
      const element = pub.track.attach();
      element.autoplay = true;
      audio.append(element);
      audioTracks.set(key, { track: pub.track, element });
    }
  }
  participants.forEach(updateParticipant);
  for (const [key, value] of tiles) if (!visible.has(key)) {
    value.track?.detach(value.media); value.element.remove(); tiles.delete(key);
  }
  for (const [key, value] of audioTracks) if (!audible.has(key)) {
    value.track.detach(value.element); value.element.remove(); audioTracks.delete(key);
  }
  for(const [mode,scene] of scenes) {
    if(Date.now()-scene.at>SCENE_TTL || !room.remoteParticipants.has(scene.sender)) {
      scene.element.remove();scenes.delete(mode);
    }
  }
  shareCount+=scenes.size;
  stage.classList.toggle('sharing', shareCount > 0);
  shares.hidden = !shareCount;
  people.hidden = !participants.length;
  empty.hidden = !!participants.length;
  shares.style.setProperty('--cols', String(shareCount > 1 ? Math.ceil(Math.sqrt(shareCount)) : 1));
  people.style.setProperty('--cols', String(shareCount ? Math.min(10, Math.max(1, participants.length)) : Math.min(participants.length || 1, columns(participants.length))));
}

async function start() {
  const params = new URLSearchParams(location.search);
  const url = params.get('url');
  const token = params.get('token');
  // Recorder token is scoped to this room. Never forward it to analytics or other resources.
  history.replaceState(null, '', location.pathname);
  const localTest = import.meta.env.DEV && (location.hostname === '127.0.0.1' || location.hostname === 'localhost') && url?.startsWith('ws://127.0.0.1:');
  if (!url || !token || (!url.startsWith('wss://') && !localTest)) return;
  for (const event of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
    RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackSubscribed,
    RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted,
    RoomEvent.ActiveSpeakersChanged, RoomEvent.ParticipantNameChanged, RoomEvent.Reconnected]) {
    room.on(event, sync);
  }
  room.on(RoomEvent.ParticipantDisconnected,participant=>{receiver.forget(participant.identity);sync();});
  room.on(RoomEvent.DataReceived,(raw,participant,_kind,topic)=>{
    if(topic!==SCENE_FRAME||!participant||!isHuman(participant.identity))return;
    const frame=receiver.accept(participant.identity,raw);
    if(!frame)return;
    let scene=scenes.get(frame.mode);
    if(!scene){
      const element=document.createElement('article');element.className='tile shared-scene';
      const image=document.createElement('img');image.alt=SCENE_LABEL[frame.mode];element.append(image);
      shares.append(element);scene={element,image,at:Date.now(),sender:participant.identity};scenes.set(frame.mode,scene);
    }
    scene.image.src=frame.src;scene.at=Date.now();scene.sender=participant.identity;sync();
  });
  const sceneTimer=setInterval(()=>{receiver.prune();sync();},1000);
  let recording = false;
  room.on(RoomEvent.Disconnected, () => { clearInterval(sceneTimer); if (recording) console.log('END_RECORDING'); });
  try { await room.connect(url, token, { autoSubscribe: true }); }
  catch (error) { clearInterval(sceneTimer); throw error; }
  sync();
  await room.startAudio().catch(() => {});
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  recording = true;
  console.log('START_RECORDING');
}
void start().catch(() => { header.textContent = 'StudyTogether | Recorder connection failed'; });
