import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Compass, Video, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getMyGroups } from '../../lib/group.api';
import { listStudyRoomsByGroup } from '../../lib/studyRoom.api';
import { groupPath, roomPath, workspaceRooms } from '../../lib/workspaceNavigation';
import type { Group } from '../../lib/group.types';
import type { StudyRoom } from '../../lib/studyRoom.types';
import { placeWorkspacePopover } from './workspacePopover';
import { StudySelect } from '../ui/StudySelect';
import './workspaceSwitcher.css';

interface Props {
  groupId: string;
  roomId?: string;
  dark?: boolean;
  disabled?: boolean;
  onNavigate?: (path: string) => void;
}

export function WorkspaceSwitcher({ groupId, roomId, dark, disabled, onNavigate }: Props) {
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [groupData, setGroupData] = useState<{ groups?: Group[]; error?: true }>({});
  const [selectedId, setSelectedId] = useState(groupId);
  const [roomData, setRoomData] = useState<{ id?: string; rooms?: StudyRoom[]; error?: true }>({});
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [placement, setPlacement] = useState<ReturnType<typeof placeWorkspacePopover> | null>(null);
  const panelId = useId();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const previousPath = useRef(pathname);

  useEffect(() => {
    if (previousPath.current !== pathname) {
      setOpen(false);
      previousPath.current = pathname;
    }
  }, [pathname]);

  useLayoutEffect(() => {
    if (!open || disabled) return;
    const viewport = window.visualViewport;
    const updatePosition = () => {
      if (!trigger.current) return;
      const anchor = trigger.current.getBoundingClientRect();
      const visibleTop = viewport?.offsetTop ?? 0;
      const visibleHeight = viewport?.height ?? (document.documentElement.clientHeight || window.innerHeight);
      if (anchor.bottom < visibleTop || anchor.top > visibleTop + visibleHeight) {
        setOpen(false);
        return;
      }
      setPlacement(placeWorkspacePopover(anchor, {
        left: viewport?.offsetLeft ?? 0,
        top: visibleTop,
        width: viewport?.width ?? (document.documentElement.clientWidth || window.innerWidth),
        height: visibleHeight,
      }));
    };
    updatePosition();
    const frame = requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
    window.addEventListener('resize', updatePosition);
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target)) return;
      updatePosition();
    };
    window.addEventListener('scroll', onScroll, true);
    viewport?.addEventListener('resize', updatePosition);
    viewport?.addEventListener('scroll', updatePosition);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onScroll, true);
      viewport?.removeEventListener('resize', updatePosition);
      viewport?.removeEventListener('scroll', updatePosition);
    };
  }, [open, disabled]);

  useEffect(() => {
    if (!open || disabled) return;
    let current = true;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || wrapper.current?.contains(target) || panel.current?.contains(target)) return;
      // The select list uses a body portal. Keep this parent open for its own
      // list, while treating every unrelated body portal as outside.
      const list = target instanceof Element ? target.closest('[role="listbox"]') : null;
      const childControls = Array.from(panel.current?.querySelectorAll('[role="combobox"][aria-expanded="true"]') ?? []);
      if (list?.id && childControls.some((control) => control.getAttribute('aria-controls') === list.id)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      if (event.key === 'Escape' && focused?.getAttribute('role') === 'combobox' && focused.getAttribute('aria-expanded') === 'true' && panel.current?.contains(focused)) return;
      if (event.key === 'Escape' && (wrapper.current?.contains(focused) || panel.current?.contains(focused))) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey, true);
    void getMyGroups().then(
      (groups) => { if (current) setGroupData({ groups }); },
      () => { if (current) setGroupData({ error: true }); },
    );
    return () => {
      current = false;
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, revision, disabled]);

  const groups = groupData.groups;
  const validGroupId = groups?.find((entry) => entry.id === selectedId)?.id ?? groups?.[0]?.id;
  useEffect(() => {
    if (!open || disabled || !validGroupId) return;
    let current = true;
    void listStudyRoomsByGroup(validGroupId).then(
      (rooms) => { if (current) setRoomData({ id: validGroupId, rooms: workspaceRooms(rooms, validGroupId) }); },
      () => { if (current) setRoomData({ id: validGroupId, error: true }); },
    );
    return () => { current = false; };
  }, [open, validGroupId, revision, disabled]);

  const closeAndFocus = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const select = (path: string) => {
    if (disabled) return;
    closeAndFocus();
    if (pathname === path) return;
    if (onNavigate) onNavigate(path);
    else navigate(path);
  };
  const reset = () => {
    setGroupData({});
    setRoomData({});
  };
  const retry = () => { reset(); setRevision((value) => value + 1); };
  const handleToggle = () => {
    if (!open) { reset(); setSelectedId(groupId); }
    setOpen(!open);
  };
  const roomsLoading = roomData.id !== validGroupId;
  const selectedGroupPath = validGroupId ? groupPath(validGroupId) : null;
  const isCurrentGroupWorkspace = selectedGroupPath === pathname.replace(/\/+$/, '');
  const row = 'workspace-switcher__row';
  const visible = open && !disabled;
  return (
    <div ref={wrapper} className="workspace-switcher">
      <button type="button" ref={trigger} aria-expanded={visible} aria-controls={visible ? panelId : undefined}
        aria-label="Chuyển nhóm hoặc phòng học" disabled={disabled} onClick={handleToggle}
        className={'workspace-switcher__trigger' + (dark ? ' workspace-switcher__trigger--dark' : '')}>
        <span>Chuyển<span className="workspace-switcher__long"> nhóm/phòng</span></span>
        <ChevronDown aria-hidden="true" size={16} />
      </button>
      {visible && createPortal(
        <nav id={panelId} ref={panel} tabIndex={-1} aria-label="Không gian học của tôi"
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next instanceof Node && !panel.current?.contains(next) && !wrapper.current?.contains(next)) setOpen(false);
          }}
          style={placement ?? { visibility: 'hidden' }}
          className={'ui-popover workspace-switcher__panel' + (dark ? ' workspace-switcher__panel--dark' : '')}>
          <div className="workspace-switcher__head">
            <p className="workspace-switcher__title">Không gian học của tôi</p>
            <button type="button" aria-label="Đóng bộ chuyển" className="workspace-switcher__close" onClick={closeAndFocus}>
              <X aria-hidden="true" size={17} />
            </button>
          </div>
          {!groups && !groupData.error && <p role="status" className="workspace-switcher__status">Đang tải nhóm…</p>}
          {groupData.error && <p role="alert" className="workspace-switcher__status">Không tải được nhóm. <button type="button" className="workspace-switcher__retry" onClick={retry}>Thử lại</button></p>}
          {groups?.length === 0 && <p className="workspace-switcher__status">Bạn chưa tham gia nhóm nào.</p>}
          {groups && groups.length > 0 && validGroupId && (
            <>
              <div className="workspace-switcher__choice">
                <span>Nhóm học</span>
                <StudySelect label="Nhóm học" value={validGroupId}
                  options={groups.map((group) => ({ value: group.id, label: group.name }))}
                  onChange={(id) => { setRoomData({}); setSelectedId(id); }} />
              </div>
              {isCurrentGroupWorkspace ? (
                <p aria-current="page" className="workspace-switcher__current">Đang ở nhóm này</p>
              ) : (
                <button type="button" className={row} onClick={() => select(groupPath(validGroupId))}>
                  {roomId && validGroupId === groupId ? 'Về không gian nhóm' : 'Mở không gian nhóm'}
                </button>
              )}
              <div className="workspace-switcher__rooms">
                <p className="workspace-switcher__label">Phòng đang mở</p>
                {roomsLoading && <p role="status" className="workspace-switcher__status">Đang tải phòng…</p>}
                {!roomsLoading && roomData.error && <p role="alert" className="workspace-switcher__status">Không tải được phòng. <button type="button" className="workspace-switcher__retry" onClick={retry}>Thử lại</button></p>}
                {!roomsLoading && roomData.rooms?.length === 0 && <p className="workspace-switcher__status">Nhóm chưa có phòng khả dụng.</p>}
                {!roomsLoading && roomData.rooms?.map((room) => (
                  <button key={room.id} type="button" className={row} disabled={room.id === roomId}
                    aria-current={room.id === roomId ? 'location' : undefined} onClick={() => select(roomPath(room.id))}>
                    <Video aria-hidden="true" size={16} className="shrink-0 workspace-switcher__tag" />
                    <span className="workspace-switcher__row-text">{room.name}</span>
                    {room.id === roomId ? <span className="workspace-switcher__tag">Phòng này</span> :
                      (room.active_member_count ?? 0) > 0 ? <span className="workspace-switcher__tag workspace-switcher__tag--live">{room.active_member_count} đang học</span> : null}
                  </button>
                ))}
              </div>
            </>
          )}
          {onNavigate ? (
            <button type="button" className={row + ' workspace-switcher__explore'} onClick={() => select('/groups')}>
              <Compass aria-hidden="true" size={16} /> Khám phá nhóm
            </button>
          ) : (
            <Link className={row + ' workspace-switcher__explore'} to="/groups" onClick={() => setOpen(false)}>
              <Compass aria-hidden="true" size={16} /> Khám phá nhóm
            </Link>
          )}
        </nav>, document.body,
      )}
    </div>
  );
}
