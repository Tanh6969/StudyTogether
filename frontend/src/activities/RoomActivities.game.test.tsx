import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { GameModeTab, GameStage, RoomActivitiesProvider } from './RoomActivities';
const mock=vi.hoisted(()=>({
  start:vi.fn(async()=>({id:'game'})),
  bus:{connected:true},
  game:{state:null,isHost:false},
  liveGame:null as {id:string;participants:string[]} | null,
  music:{attachContainer:()=>{},current:null},
  queue:{},
}));
vi.mock('./net/useActivityBus',()=>({useActivityBus:()=>mock.bus}));
vi.mock('./useRoomActivities',()=>({useRoomActivities:()=>({game:mock.liveGame,music:null,isLoading:false,error:null,start:mock.start})}));
vi.mock('../music/useMusicSync',()=>({useMusicQueue:()=>mock.queue,useMusicSync:()=>mock.music}));
vi.mock('../music/PlayerDock',()=>({PlayerDock:()=>null}));
vi.mock('../games/chalk/ChalkGame',()=>({ChalkGame:()=>null}));
vi.mock('../games/chalk/useChalkGame',()=>({useChalkGame:()=>mock.game}));
vi.mock('../recording/RecordingScenePublisher',()=>({RecordingScenePublisher:()=>null}));
it('keeps the game tab and start action available before an activity exists',async()=>{
  const show=vi.fn();
  const exit=vi.fn();
  render(<RoomActivitiesProvider roomId="room" currentUserId="user" enabled isManager={false} people={[]} onShowGame={show} onShowMusic={vi.fn()}>
    <GameModeTab active onClick={show} style={()=>({})}/><GameStage onExit={exit}/>
  </RoomActivitiesProvider>);
  await userEvent.click(screen.getByRole('button',{name:'Giải lao'}));
  expect(show).toHaveBeenCalledOnce();
  expect(exit).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button',{name:'Bắt đầu Phấn Trắng'}));
  expect(mock.start).toHaveBeenCalledWith({kind:'game',game:'chalk'});
});

it('returns to video when the previously opened room game closes',()=>{
  const exit=vi.fn();
  const view=()=> <RoomActivitiesProvider roomId="room" currentUserId="user" enabled isManager={false} people={[]} onShowGame={vi.fn()} onShowMusic={vi.fn()}>
    <GameStage onExit={exit}/>
  </RoomActivitiesProvider>;
  mock.liveGame={id:'game',participants:['user']};
  const {rerender}=render(view());
  expect(exit).not.toHaveBeenCalled();
  mock.liveGame=null;
  rerender(view());
  expect(exit).toHaveBeenCalledOnce();
});
