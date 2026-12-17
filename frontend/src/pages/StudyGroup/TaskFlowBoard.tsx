import { StudyDate } from '../../components/ui/StudyDate';
import { promptAction } from '../../components/ui/appDialog';
import './TaskFlowBoard.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveCollectionRefresh } from '../../hooks/useLiveCollectionRefresh';
import type { ReactNode } from 'react';
import { CalendarDays, Check, ListChecks, LoaderCircle, Maximize2, Minus, Plus, RotateCcw, Sparkles, StickyNote, X } from 'lucide-react';
import { WorkspaceTabs } from '../../components/groups/WorkspaceTabs';
import { Modal } from '../../components/ui/Modal';
import { ApiError } from '../../lib/apiClient';
import {
  AI_MAX_HORIZON_DAYS,
  applyGroupTaskTree,
  createGroupTask,
  deleteGroupTask,
  generateGroupTaskTree,
  getGroupTaskAiQuota,
  listGroupTasks,
  updateGroupTask,
  type AIQuota,
  type GroupTask,
  type GroupTaskUpdate,
  type AIGroupTaskNode,
  type AIGroupTaskSuggestion,
} from '../../lib/groupTask.api';
import { arrangeTasks, CARD_WIDTH, connectorPath, laneKey, type NodePosition } from './taskFlowLayout';

/** YYYY-MM-DD in the browser's local time, `days` from today. */
function localIsoDate(days = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const CONNECTOR_COLOR = 'light-dark(#94A3B8, var(--ui-subtle))';

function taskStatus(task: GroupTask) {
  const overdue = !task.done && !!task.due_date && task.due_date < localIsoDate();
  if (task.done) return { label: 'Hoàn thành', background: 'light-dark(#DCFCE7, var(--ui-success-soft))', color: 'light-dark(#15803D, var(--ui-success))', overdue };
  if (overdue) return { label: 'Quá hạn', background: 'light-dark(#FEE2E2, var(--ui-danger-soft))', color: 'light-dark(#B91C1C, var(--ui-danger))', overdue };
  if (task.due_date) return { label: 'Có hạn', background: 'light-dark(#FEF3C7, var(--ui-warning-soft))', color: 'light-dark(#B45309, var(--ui-warning))', overdue };
  return { label: 'Chưa hoàn thành', background: 'light-dark(#DBEAFE, var(--ui-accent-soft))', color: 'light-dark(#1D4ED8, var(--ui-accent-ink))', overdue };
}

/** Small text+icon button in a card's footer; inline-flex + nowrap so icon and label never split lines. */
const cardAction: React.CSSProperties = {
  minHeight: 26, maxWidth: '100%', padding: '0 6px', display: 'inline-flex', flexShrink: 0, alignItems: 'center', gap: 4, whiteSpace: 'nowrap',
  border: 0, borderRadius: 6, background: 'transparent', fontSize: 11, fontWeight: 600, cursor: 'pointer',
};

/** One-line input + submit inside a card. Enter saves, Esc cancels. */
function InlineDraft({ value, onChange, onSubmit, onCancel, placeholder, submitLabel }: {
  value: string; onChange: (value: string) => void; onSubmit: () => void; onCancel: () => void; placeholder: string; submitLabel: string;
}) {
  const empty = !value.trim();
  return <form onSubmit={event => { event.preventDefault(); if (!empty) onSubmit(); }} style={{ display: 'flex', flexWrap: 'wrap', minWidth: 0, gap: 4 }}>
    <input autoFocus value={value} onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') onCancel(); }} placeholder={placeholder} maxLength={submitLabel === 'Thêm' ? 200 : 500}
      style={{ flex: 1, minWidth: 0, height: 28, padding: '0 8px', border: '1px solid var(--ui-border-strong)', borderRadius: 6, background: 'var(--ui-surface)', fontSize: 11, boxSizing: 'border-box' }} />
    <button type="submit" disabled={empty} style={{ height: 28, padding: '0 10px', flexShrink: 0, whiteSpace: 'nowrap', border: 0, borderRadius: 6, background: empty ? 'light-dark(#94A3B8, var(--ui-subtle))' : '#2563EB', color: 'white', fontSize: 11, fontWeight: 600, cursor: empty ? 'default' : 'pointer' }}>{submitLabel}</button>
    <button type="button" aria-label="Hủy" title="Hủy (Esc)" onClick={onCancel} style={{ width: 24, height: 28, padding: 0, flexShrink: 0, display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: 'light-dark(#94A3B8, var(--ui-subtle))', cursor: 'pointer' }}><X size={13} /></button>
  </form>;
}

/** Ids of `rootId` and every task below it -- the server deletes the same subtree (ON DELETE CASCADE). */
function subtreeIds(tasks: GroupTask[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const task of tasks) {
      if (task.parent_id && ids.has(task.parent_id) && !ids.has(task.id)) { ids.add(task.id); grew = true; }
    }
  }
  return ids;
}

function AiNodePreview({ nodes, depth = 0 }: { nodes: AIGroupTaskNode[]; depth?: number }) {
  return <div style={{ display: 'grid', gap: 6, paddingLeft: depth ? 18 : 0, borderLeft: depth ? '1px solid light-dark(#E2E8F0, var(--ui-border))' : undefined }}>
    {nodes.map((node, index) => (
      <div key={`${depth}-${index}`} style={{ display: 'grid', gap: 3 }}>
        <div style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 13, fontWeight: depth === 0 ? 700 : 600 }}>
          {node.title}
          {node.due_date && <span style={{ marginLeft: 8, color: 'light-dark(#B45309, var(--ui-warning))', fontSize: 11, fontWeight: 500 }}>{node.due_date}</span>}
        </div>
        {node.notes.length > 0 && <div style={{ color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 11 }}>{node.notes.join(' · ')}</div>}
        {node.children.length > 0 && <AiNodePreview nodes={node.children} depth={depth + 1} />}
      </div>
    ))}
  </div>;
}

export function TaskFlowBoard({ groupId, notesHeader }: { groupId: string; notesHeader?: ReactNode }) {
  const [tasks, setTasks] = useState<GroupTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiGoal, setAiGoal] = useState('');
  const [aiDueDate, setAiDueDate] = useState('');
  const [aiHours, setAiHours] = useState('');
  const [aiLevel, setAiLevel] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiApplying, setAiApplying] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<AIGroupTaskSuggestion | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [aiBackgroundDone, setAiBackgroundDone] = useState(false);
  const [aiQuota, setAiQuota] = useState<AIQuota | null>(null);
  const aiMinDate = localIsoDate(1);
  const aiMaxDate = localIsoDate(AI_MAX_HORIZON_DAYS);
  const aiQuotaSpent = aiQuota?.remaining === 0;
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 30, y: 28 });
  const [pan, setPan] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [deadlineEdit, setDeadlineEdit] = useState<{ id: string; title: string; value: string } | null>(null);
  const [deadlineSaving, setDeadlineSaving] = useState(false);
  const [deadlineError, setDeadlineError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [childDraftId, setChildDraftId] = useState<string>();
  const [childTitle, setChildTitle] = useState('');
  const [noteDraftId, setNoteDraftId] = useState<string>();
  const [noteDraft, setNoteDraft] = useState('');
  const canvasRef = useRef<HTMLDivElement>(null);
  const viewAdjusted = useRef(false);
  const [cardHeights, setCardHeights] = useState<Record<string, number>>({});
  const sizeObserver = useRef<ResizeObserver | null>(null);
  // While a card is dragged, lay it out at the drag point so its subtree and links follow live.
  const layoutTasks = useMemo(
    () => drag ? tasks.map(task => task.id === drag.id ? { ...task, position: { x: drag.x, y: drag.y } } : task) : tasks,
    [tasks, drag],
  );
  const positions = useMemo(() => arrangeTasks(layoutTasks, cardHeights), [layoutTasks, cardHeights]);
  const links = useMemo(() => {
    const byId = new Map(positions.map(position => [position.task.id, position]));
    const result: { key: string; from: NodePosition; to: NodePosition }[] = [];
    // Phase -> next phase, only within the same roadmap lane.
    const lastRootInLane = new Map<string, NodePosition>();
    for (const position of positions) {
      if (position.parentId) continue;
      const previous = lastRootInLane.get(laneKey(position.task));
      if (previous) result.push({ key: `phase-${position.task.id}`, from: previous, to: position });
      lastRootInLane.set(laneKey(position.task), position);
    }
    for (const position of positions) {
      const parent = position.parentId ? byId.get(position.parentId) : undefined;
      if (parent) result.push({ key: position.task.id, from: parent, to: position });
    }
    return result;
  }, [positions]);

  /** Cards grow with their notes; feed real heights back into the layout so stacked cards never overlap.
   *  offsetHeight ignores the canvas zoom transform, so these are layout-space pixels. */
  const measureCard = useCallback((element: HTMLElement | null) => {
    if (!element || typeof ResizeObserver === 'undefined') return;
    sizeObserver.current ??= new ResizeObserver(entries => setCardHeights(current => {
      let next = current;
      for (const entry of entries) {
        const card = entry.target as HTMLElement;
        const id = card.dataset.taskId;
        if (!id || current[id] === card.offsetHeight) continue;
        if (next === current) next = { ...current };
        next[id] = card.offsetHeight;
      }
      return next;
    }));
    const observer = sizeObserver.current;
    observer.observe(element);
    return () => observer.unobserve(element);
  }, []);
  useEffect(() => () => sizeObserver.current?.disconnect(), []);
  const completed = tasks.filter(task => task.done);
  const button: React.CSSProperties = { height: 30, minWidth: 30, display: 'grid', placeItems: 'center', border: '1px solid var(--ui-border-strong)', borderRadius: 7, background: 'var(--ui-surface)', color: 'light-dark(#334155, var(--ui-muted))', cursor: 'pointer' };

  const pendingPatches = useRef(new Map<string, Promise<boolean>>());
  const listSequence = useRef(0);
  const reload = useCallback(async () => {
    if (!groupId) return;
    const sequence = ++listSequence.current;
    try {
      const data = await listGroupTasks(groupId);
      if (sequence !== listSequence.current || pendingPatches.current.size > 0) return;
      setTasks(data);
      setError(null);
    } catch (err) {
      if (sequence !== listSequence.current) return;
      console.error('Failed to load group tasks', err);
      setError('Không tải được bảng nhiệm vụ nhóm.');
    } finally {
      if (sequence === listSequence.current) setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    setLoading(true);
    setTasks([]);
    void reload();
    return () => { listSequence.current += 1; };
  }, [reload]);
  useLiveCollectionRefresh({
    enabled: !!groupId,
    table: 'group_tasks',
    filter: groupId ? 'group_id=eq.' + groupId : undefined,
    watchPaths: ['/groups/', '/group-tasks/'],
    onRefresh: reload,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || loading || positions.length === 0) return;
    const minX = Math.min(...positions.map(position => position.x));
    const minY = Math.min(...positions.map(position => position.y));
    const maxX = Math.max(...positions.map(position => position.x + CARD_WIDTH));
    const maxY = Math.max(...positions.map(position => position.y + position.height));
    const fit = () => {
      if (viewAdjusted.current) return;
      const scale = Math.min(1, (canvas.clientWidth - 56) / (maxX - minX), (canvas.clientHeight - 56) / (maxY - minY));
      const nextZoom = Math.max(.2, scale);
      setZoom(nextZoom);
      setOffset({ x: (canvas.clientWidth - (maxX - minX) * nextZoom) / 2 - minX * nextZoom, y: (canvas.clientHeight - (maxY - minY) * nextZoom) / 2 - minY * nextZoom });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [loading, positions]);

  // Serialize writes to each node; a late response must never overwrite a newer local edit.
  const patchTask = (taskId: string, changes: GroupTaskUpdate): Promise<boolean> => {
    ++listSequence.current;
    setTasks(current => current.map(task => task.id === taskId ? { ...task, ...changes } : task));
    const previous = pendingPatches.current.get(taskId) ?? Promise.resolve(true);
    const request = previous.then(async () => {
      try {
        const saved = await updateGroupTask(groupId, taskId, changes);
        ++listSequence.current;
        // Keep newer optimistic values intact until their own server response arrives.
        if (pendingPatches.current.get(taskId) === request) {
          setTasks(current => current.map(task => task.id === saved.id ? saved : task));
        }
        return true;
      } catch (err) {
        console.error('Failed to update group task', err);
        setError('Không lưu được thay đổi.');
        return false;
      }
    }).finally(() => {
      if (pendingPatches.current.get(taskId) === request) {
        pendingPatches.current.delete(taskId);
        // Reconcile both successes and failures with authoritative server state.
        void reload();
      }
    });
    pendingPatches.current.set(taskId, request);
    return request;
  };

  const saveDeadline = async (value: string) => {
    if (!deadlineEdit || deadlineSaving) return;
    setDeadlineSaving(true);
    setDeadlineError(null);
    const ok = await patchTask(deadlineEdit.id, { due_date: value || null });
    setDeadlineSaving(false);
    if (ok) setDeadlineEdit(null);
    else setDeadlineError('Không lưu được hạn hoàn thành. Vui lòng thử lại.');
  };

  const addChildTask = async (parentTaskId: string) => {
    const trimmed = childTitle.trim();
    if (!trimmed) return;
    setChildTitle(''); setChildDraftId(undefined);
    try {
      const created = await createGroupTask(groupId, { title: trimmed, parent_id: parentTaskId });
      ++listSequence.current;
      setTasks(current => current.some(t => t.id === created.id) ? current : [...current, created]);
      setError(null);
    } catch (err) {
      console.error('Failed to create child task', err);
      setError('Không thêm được nhiệm vụ con.');
      setChildTitle(trimmed); setChildDraftId(parentTaskId);
    }
  };

  const addTask = async () => {
    const trimmed = title.trim();
    if (!trimmed || creating) return;
    const draft = { title: trimmed, due_date: dueDate || null, parent_id: null };
    setCreating(true);
    try {
      const created = await createGroupTask(groupId, draft);
      ++listSequence.current;
      setTasks(current => current.some(t => t.id === created.id) ? current : [...current, created]);
      setTitle(''); setDueDate(''); setError(null);
    } catch (err) {
      console.error('Failed to create group task', err);
      setError('Không thêm được nhiệm vụ.');
    } finally { setCreating(false); }
  };
  const toggleDone = (taskId: string, done: boolean) => patchTask(taskId, { done });
  const renameTask = (taskId: string, nextTitle: string) => patchTask(taskId, { title: nextTitle });
  const moveTask = (taskId: string, position: { x: number; y: number }) => patchTask(taskId, { position });
  const removeTask = (taskId: string) => {
    const removed = subtreeIds(tasks, taskId);
    ++listSequence.current;
    setTasks(current => current.filter(task => !removed.has(task.id)));
    Promise.all([...removed].map(id => pendingPatches.current.get(id))).then(() => deleteGroupTask(groupId, taskId)).then(() => { void reload(); }).catch(err => {
      console.error('Failed to delete group task', err);
      setError('Không xóa được nhiệm vụ, đã tải lại bảng.');
      void reload();
    });
  };
  const addNote = (taskId: string) => {
    const note = noteDraft.trim();
    if (!note) return;
    const task = tasks.find(item => item.id === taskId);
    if (task) patchTask(taskId, { notes: [...task.notes, note] });
    setNoteDraft(''); setNoteDraftId(undefined);
  };
  const removeNote = (taskId: string, index: number) => {
    const task = tasks.find(item => item.id === taskId);
    if (task) patchTask(taskId, { notes: task.notes.filter((_, noteIndex) => noteIndex !== index) });
  };

  const generateAiTree = async () => {
    const goal = aiGoal.trim();
    const level = aiLevel.trim();
    const hours = Number(aiHours);
    if (goal.length < 10 || level.length < 5 || !Number.isInteger(hours) || hours < 1 || hours > 168) {
      setAiError('Hãy mô tả rõ mục tiêu, trình độ hiện tại và số giờ học hợp lệ.');
      return;
    }
    if (aiDueDate && (aiDueDate < aiMinDate || aiDueDate > aiMaxDate)) {
      setAiError(`Hạn mục tiêu phải sau hôm nay và không quá ${AI_MAX_HORIZON_DAYS / 365} năm.`);
      return;
    }
    setAiGenerating(true);
    setAiBackgroundDone(false);
    setAiError(null);
    setAiSuggestion(null);
    try {
      const suggestion = await generateGroupTaskTree(groupId, {
        goal,
        due_date: aiDueDate || null,
        hours_per_week: hours,
        current_level: level,
      });
      setAiSuggestion(suggestion);
      setAiQuota(current => ({ limit: current?.limit ?? 5, remaining: suggestion.remaining_today }));
      setAiBackgroundDone(true);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) setAiQuota(current => ({ limit: current?.limit ?? 5, remaining: 0 }));
      if (cause instanceof ApiError) setAiError(cause.message);
      else setAiError('Không thể tạo lộ trình bằng AI. Vui lòng thử lại.');
    } finally {
      setAiGenerating(false);
    }
  };

  const applyAiTree = async () => {
    if (!aiSuggestion?.nodes.length) return;
    setAiApplying(true);
    setAiError(null);
    try {
      await applyGroupTaskTree(groupId, { nodes: aiSuggestion.nodes, replace_existing: replaceExisting });
      setAiOpen(false);
      setAiSuggestion(null);
      await reload();
    } catch (cause) {
      if (cause instanceof ApiError) setAiError(cause.message);
      else setAiError('Không thể thêm lộ trình vào bảng nhiệm vụ.');
    } finally {
      setAiApplying(false);
    }
  };

  return <main className="task-flow" style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'light-dark(#F8FAFC, var(--ui-canvas))', position: 'relative', overflow: 'hidden' }}>
    <WorkspaceTabs
      title={notesHeader ?? <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 15, fontWeight: 700 }}><ListChecks size={18} color="light-dark(#64748B, var(--ui-subtle))" />Bảng nhiệm vụ</span>}
      tabs={[]}
      activeId={null}
      onSelect={() => {}}
      ariaLabel="Ghi chú bảng nhiệm vụ"
      actions={<span style={{ paddingRight: 8, color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 13 }}>{completed.length} / {tasks.length} hoàn thành</span>}
    />
    {error && <div role="alert" style={{ padding: '8px 24px', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', borderBottom: '1px solid light-dark(#FECACA, var(--ui-border))', color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 12 }}>{error}</div>}
    <div style={{ padding: '12px 20px', background: 'var(--ui-surface)', borderBottom: '1px solid light-dark(#E2E8F0, var(--ui-border))', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <form className="task-flow__create" onSubmit={event => { event.preventDefault(); void addTask(); }} style={{ display: 'flex', flexWrap: 'wrap', minWidth: 0, gap: 7, flex: '1 1 420px' }}>
        <input aria-label="Tên nhiệm vụ" disabled={creating} maxLength={200} value={title} onChange={event => setTitle(event.target.value)} placeholder="Thêm giai đoạn / nhiệm vụ gốc..." style={{ height: 36, flex: 1, minWidth: 120, padding: '0 10px', border: '1px solid var(--ui-border-strong)', borderRadius: 7, fontSize: 13, boxSizing: 'border-box' }} />
        <StudyDate label="Hạn hoàn thành" value={dueDate} disabled={creating} onChange={setDueDate} />
        <button aria-label="Thêm nhiệm vụ" type="submit" disabled={creating || !title.trim()} style={{ ...button, height: 36, background: title.trim() ? '#2563EB' : 'light-dark(#94A3B8, var(--ui-subtle))', borderColor: '#2563EB', color: 'white' }}><Plus size={16} /></button>
      </form>
      <div className="task-flow__tools" style={{ marginLeft: 'auto', display: 'flex', gap: 5, alignItems: 'center' }}>
        <button aria-label="Tạo lộ trình bằng AI" title="Tạo lộ trình bằng AI" onClick={() => {
          setAiOpen(true);
          setAiError(null);
          getGroupTaskAiQuota(groupId).then(setAiQuota).catch(err => console.error('Failed to load AI quota', err));
        }} style={{ ...button, width: 36, height: 36, padding: 0, background: '#7C3AED', borderColor: '#7C3AED', color: 'white' }}>
          <Sparkles size={18}/>
        </button>
        <button aria-label="Thu nhỏ" onClick={() => setZoom(value => Math.max(.35, Number((value - .1).toFixed(2))))} style={button}><Minus size={14}/></button><span style={{ minWidth: 42, textAlign: 'center', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12 }}>{Math.round(zoom * 100)}%</span><button aria-label="Phóng to" onClick={() => setZoom(value => Math.min(2, Number((value + .1).toFixed(2))))} style={button}><Plus size={14}/></button><button aria-label="Trở về zoom mặc định" title="Trở về zoom mặc định" onClick={() => { setZoom(1); setOffset({ x: 30, y: 28 }); }} style={{ ...button, width: 'auto', padding: '0 8px', display: 'flex', gap: 5 }}><Maximize2 size={14}/><span style={{fontSize:11}}>Mặc định</span></button>      </div>
    </div>
    <div className="task-flow__canvas" ref={canvasRef} onWheel={event => { if (getComputedStyle(event.currentTarget).touchAction !== 'none') return; event.preventDefault(); viewAdjusted.current = true; setZoom(value => Math.max(.2, Math.min(2, value + (event.deltaY < 0 ? .08 : -.08)))); }} onPointerDown={event => { if (event.target === event.currentTarget && getComputedStyle(event.currentTarget).touchAction === 'none') { viewAdjusted.current = true; event.currentTarget.setPointerCapture(event.pointerId); setPan({ x: event.clientX - offset.x, y: event.clientY - offset.y }); } }} onPointerMove={event => { if (pan) setOffset({ x: event.clientX - pan.x, y: event.clientY - pan.y }); }} onPointerUp={() => setPan(null)} style={{ flex: 1, minHeight: 0, marginRight: 0, overflow: 'hidden', position: 'relative', backgroundColor: 'light-dark(#F8FAFC, var(--ui-raised))', backgroundImage: 'radial-gradient(light-dark(#CBD5E1, var(--ui-border-strong)) 1px, transparent 1px)', backgroundSize: `${24 * zoom}px ${24 * zoom}px`, cursor: pan ? 'grabbing' : 'grab', touchAction: 'none' }}>
      {!loading && tasks.length === 0 && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'light-dark(#64748B, var(--ui-subtle))' }}>Thêm nhiệm vụ đầu tiên để bắt đầu sơ đồ nhóm.</div>}
      {loading && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'light-dark(#64748B, var(--ui-subtle))' }}>Đang tải bảng nhiệm vụ...</div>}
      <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}><defs>
        {/* userSpaceOnUse: the arrowhead keeps one size regardless of stroke width. */}
        <marker id="task-flow-arrow" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill={CONNECTOR_COLOR} /></marker>
      </defs><g transform={`translate(${offset.x} ${offset.y}) scale(${zoom})`}>
        {links.map(({ key, from, to }) => <path key={key} d={connectorPath(from, to)} fill="none" stroke={CONNECTOR_COLOR} strokeWidth="1.6" markerEnd="url(#task-flow-arrow)" />)}
      </g></svg>
      <div className="task-flow__cards" style={{ position: 'absolute', left: offset.x, top: offset.y, transform: `scale(${zoom})`, transformOrigin: 'top left' }}>
        {positions.map(({ task, x, y, parentId: nodeParentId }) => <article className="task-flow__card" key={task.id} ref={measureCard} data-task-id={task.id} onPointerDown={event => { if (getComputedStyle(event.currentTarget).touchAction !== 'none' || (event.target as HTMLElement).closest('button,input,form')) return; event.stopPropagation(); viewAdjusted.current = true; event.currentTarget.setPointerCapture(event.pointerId); setDrag({id:task.id,x,y,startX:event.clientX,startY:event.clientY,originX:x,originY:y}); }} onPointerMove={event => { if(drag?.id===task.id) setDrag({...drag,x:drag.originX+(event.clientX-drag.startX)/zoom,y:drag.originY+(event.clientY-drag.startY)/zoom}); }} onPointerUp={() => { if(drag?.id===task.id){ if(drag.x!==drag.originX||drag.y!==drag.originY) moveTask(task.id,{x:drag.x,y:drag.y}); setDrag(null);} }} style={{ position: 'absolute', left: x, top: y, width: CARD_WIDTH, boxSizing: 'border-box', background: task.done ? 'light-dark(#F0FDF4, var(--ui-success-soft))' : 'var(--ui-surface)', border: task.done ? '1px solid light-dark(#86EFAC, var(--ui-border-strong))' : '1px solid light-dark(#93C5FD, var(--ui-border-strong))', borderTop: nodeParentId ? undefined : `3px solid ${task.done ? 'var(--ui-success)' : 'var(--ui-violet)'}`, boxShadow: 'var(--ui-shadow)', cursor: drag?.id===task.id?'grabbing':'grab', touchAction:'none' }}>
          <header onDoubleClick={async () => { const edited = (await promptAction('Chỉnh sửa nhiệm vụ', task.title))?.trim(); if (edited && edited !== task.title) renameTask(task.id, edited); }} style={{ height: 36, padding: '0 10px', borderBottom: '1px solid light-dark(#64748B, var(--ui-subtle))', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 13, fontWeight: 700, color: 'var(--ui-text)', cursor: 'grab' }}><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task.title}</span><button type="button" className="task-flow__rename" onClick={async () => { const edited = (await promptAction('Chỉnh sửa nhiệm vụ', task.title))?.trim(); if (edited && edited !== task.title) renameTask(task.id, edited); }}>Đổi tên</button><button aria-label="Xóa nhiệm vụ" onClick={() => removeTask(task.id)} style={{ flexShrink: 0, display: 'grid', placeItems: 'center', padding: 2, border: 0, background: 'transparent', color: 'light-dark(#94A3B8, var(--ui-subtle))', cursor: 'pointer' }}><X size={14}/></button></header>
          <div style={{ padding: '10px 12px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0, gap: 8, color: 'light-dark(#334155, var(--ui-muted))', fontSize: 12 }}>
            {(() => {
              const status = taskStatus(task);
              return <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>
                <span style={{ padding: '2px 8px', borderRadius: 999, background: status.background, color: status.color, fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap' }}>{status.label}</span>
                <button type="button" aria-label={`Chỉnh sửa hạn hoàn thành: ${task.title}`} title="Thêm, sửa hoặc bỏ hạn hoàn thành"
                  onClick={() => { setDeadlineEdit({ id: task.id, title: task.title, value: task.due_date ?? '' }); setDeadlineError(null); }}
                  style={{ ...cardAction, color: status.overdue ? 'light-dark(#B91C1C, var(--ui-danger))' : 'light-dark(#1D4ED8, var(--ui-accent-ink))', minWidth: 0 }}>
                  <CalendarDays size={12} />{task.due_date ? new Date(`${task.due_date}T00:00:00`).toLocaleDateString('vi-VN') : 'Đặt hạn'}
                </button>
              </div>;
            })()}
            {task.notes.length > 0 && <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 4 }}>
              {task.notes.map((note, index) => <li key={`${task.id}-${index}`} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, padding: '4px 6px', borderRadius: 6, background: task.done ? 'light-dark(#DCFCE7, var(--ui-success-soft))' : 'light-dark(#F1F5F9, var(--ui-raised))', color: 'light-dark(#475569, var(--ui-muted))', fontSize: 11, lineHeight: 1.4 }}>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{note}</span>
                <button aria-label="Xóa ghi chú" title="Xóa ghi chú" onClick={() => removeNote(task.id, index)} style={{ flexShrink: 0, width: 16, height: 16, padding: 0, display: 'grid', placeItems: 'center', border: 0, background: 'transparent', color: 'light-dark(#94A3B8, var(--ui-subtle))', cursor: 'pointer' }}><X size={12} /></button>
              </li>)}
            </ul>}
            {noteDraftId === task.id && <InlineDraft value={noteDraft} onChange={setNoteDraft} onSubmit={() => addNote(task.id)} onCancel={() => { setNoteDraftId(undefined); setNoteDraft(''); }} placeholder="Ghi chú, tài liệu, link..." submitLabel="Lưu" />}
            {childDraftId === task.id && <InlineDraft value={childTitle} onChange={setChildTitle} onSubmit={() => void addChildTask(task.id)} onCancel={() => { setChildDraftId(undefined); setChildTitle(''); }} placeholder="Tên nhiệm vụ con" submitLabel="Thêm" />}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, paddingTop: 8, borderTop: `1px solid ${task.done ? 'light-dark(#BBF7D0, var(--ui-border))' : 'light-dark(#E2E8F0, var(--ui-border))'}` }}>
              <button onClick={() => toggleDone(task.id, !task.done)} style={{ ...cardAction, color: task.done ? 'light-dark(#475569, var(--ui-muted))' : 'light-dark(#15803D, var(--ui-success))' }}>
                {task.done ? <RotateCcw size={13} /> : <Check size={13} />}{task.done ? 'Khôi phục' : 'Hoàn thành'}
              </button>
              <button title="Thêm ghi chú" onClick={() => { setNoteDraftId(task.id); setNoteDraft(''); }} style={{ ...cardAction, color: 'light-dark(#2563EB, var(--ui-accent-ink))' }}>
                <StickyNote size={13} />Ghi chú
              </button>
              <button aria-label={`Thêm nhiệm vụ con cho ${task.title}`} title="Thêm nhiệm vụ con" onClick={() => { setChildDraftId(task.id); setChildTitle(''); }} style={{ width: 26, height: 26, padding: 0, flexShrink: 0, display: 'grid', placeItems: 'center', borderRadius: '50%', border: '1px solid light-dark(#93C5FD, var(--ui-border-strong))', background: 'light-dark(#EFF6FF, var(--ui-accent-soft))', color: 'light-dark(#1D4ED8, var(--ui-accent-ink))', cursor: 'pointer' }}>
                <Plus size={14} />
              </button>
            </div>
          </div>
        </article>)}
      </div>
    </div>
    {aiGenerating && !aiOpen && (
      <div role="status" className="ui-toast" style={{ position: 'fixed', right: 'clamp(.75rem, 3vw, 1.25rem)', top: 20, zIndex: 1200, maxWidth: 'min(22.5rem, calc(100vw - 2.5rem))', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--ui-surface)', border: '1px solid var(--ui-border)', borderRadius: 12, boxShadow: '0 12px 30px rgba(15,23,42,.18)', padding: '12px 14px', color: 'var(--ui-text)', fontSize: 13 }}>
        <LoaderCircle size={18} color="var(--ui-violet)" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
        <div><strong style={{ color: 'light-dark(#0F172A, var(--ui-text))' }}>Đang tạo lộ trình...</strong><br/><span style={{ color: 'light-dark(#64748B, var(--ui-subtle))' }}>Bạn có thể tiếp tục làm việc ở bảng này.</span></div>
      </div>
    )}
    {aiBackgroundDone && !aiOpen && aiSuggestion && (
      <button onClick={() => { setAiBackgroundDone(false); setAiOpen(true); }} style={{ position: 'fixed', right: 'clamp(.75rem, 3vw, 1.25rem)', top: 20, zIndex: 1200, maxWidth: 'min(22.5rem, calc(100vw - 2.5rem))', border: '1px solid light-dark(#A7F3D0, var(--ui-border))', borderRadius: 12, background: 'var(--ui-success-soft)', color: 'var(--ui-success)', boxShadow: '0 12px 30px rgba(15,23,42,.18)', padding: '12px 14px', cursor: 'pointer', fontWeight: 700, textAlign: 'left' }}>
        Lộ trình đã sẵn sàng - bấm để xem và áp dụng
      </button>
    )}
    <Modal isOpen={deadlineEdit !== null} onClose={() => { if (!deadlineSaving) setDeadlineEdit(null); }} title="Chỉnh sửa hạn hoàn thành">
      {deadlineEdit && <form onSubmit={event => { event.preventDefault(); void saveDeadline(deadlineEdit.value); }} style={{ display: 'grid', gap: 12 }}>
        <strong>{deadlineEdit.title}</strong>
        <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          Hạn mục tiêu
          <StudyDate label="Hạn mục tiêu" value={deadlineEdit.value} disabled={deadlineSaving}
            onChange={(value) => setDeadlineEdit(current => current ? { ...current, value } : current)} />
        </div>
        {deadlineError && <p role="alert" style={{ color: 'light-dark(#B91C1C, var(--ui-danger))' }}>{deadlineError}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" disabled={deadlineSaving} onClick={() => void saveDeadline('')} style={{ ...button, padding: '0 10px' }}>Bỏ hạn</button>
          <button type="button" disabled={deadlineSaving} onClick={() => setDeadlineEdit(null)} style={{ ...button, padding: '0 10px' }}>Hủy</button>
          <button type="submit" disabled={deadlineSaving} style={{ ...button, padding: '0 10px', background: '#2563EB', color: 'white' }}>{deadlineSaving ? 'Đang lưu...' : 'Lưu hạn'}</button>
        </div>
      </form>}
    </Modal>
    <Modal isOpen={aiOpen} onClose={() => !aiApplying && setAiOpen(false)} title="Tạo lộ trình nhiệm vụ">
      {!aiSuggestion ? (
        aiGenerating ? (
          <div style={{ minHeight: 220, display: 'grid', placeItems: 'center', textAlign: 'center', color: 'light-dark(#334155, var(--ui-muted))' }}>
            <div style={{ display: 'grid', justifyItems: 'center', gap: 14 }}>
              <LoaderCircle size={42} color="var(--ui-violet)" style={{ animation: 'spin 1s linear infinite' }} />
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'light-dark(#0F172A, var(--ui-text))' }}>Đang xây dựng lộ trình</div>
                <div style={{ marginTop: 6, color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 13 }}>Bạn có thể đóng cửa sổ và tiếp tục làm việc.</div>
              </div>
            </div>
          </div>
        ) : (
        <form onSubmit={event => { event.preventDefault(); void generateAiTree(); }} style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, color: 'light-dark(#334155, var(--ui-muted))', fontSize: 13, fontWeight: 600 }}>
            Mục tiêu
            <textarea value={aiGoal} onChange={event => setAiGoal(event.target.value)} maxLength={500} placeholder="VD: Tôi muốn đỗ JLPT N2 vào cuối năm nay" style={{ minHeight: 82, resize: 'vertical', border: '1px solid var(--ui-border-strong)', borderRadius: 8, padding: 10, fontSize: 13, boxSizing: 'border-box' }} />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 10rem), 1fr))', gap: 10 }}>
            <div style={{ display: 'grid', gap: 6, color: 'light-dark(#334155, var(--ui-muted))', fontSize: 13, fontWeight: 600 }}>
              Hạn mục tiêu
              <StudyDate label="Hạn mục tiêu" min={aiMinDate} max={aiMaxDate} value={aiDueDate} onChange={setAiDueDate} />
            </div>
            <label style={{ display: 'grid', gap: 6, color: 'light-dark(#334155, var(--ui-muted))', fontSize: 13, fontWeight: 600 }}>
              Giờ học / tuần
              <input type="number" min={1} max={168} value={aiHours} onChange={event => setAiHours(event.target.value)} placeholder="VD: 10" style={{ height: 38, border: '1px solid var(--ui-border-strong)', borderRadius: 8, padding: '0 10px' }} />
            </label>
          </div>
          <label style={{ display: 'grid', gap: 6, color: 'light-dark(#334155, var(--ui-muted))', fontSize: 13, fontWeight: 600 }}>
            Trình độ hiện tại
            <textarea value={aiLevel} onChange={event => setAiLevel(event.target.value)} maxLength={500} placeholder="VD: Đang ở N4, đã học khoảng 500 chữ Hán và biết các cấu trúc cơ bản. Có thể nghe hiểu chậm các hội thoại đời thường, nhưng vẫn yếu khi đọc dài." style={{ minHeight: 112, resize: 'vertical', border: '1px solid var(--ui-border-strong)', borderRadius: 8, padding: 10, fontSize: 13, lineHeight: '1.5', boxSizing: 'border-box' }} />
          </label>
          {aiError && <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', color: 'light-dark(#B91C1C, var(--ui-danger))', borderRadius: 8, padding: 10, fontSize: 12 }}>{aiError}</div>}
          {aiQuota && (
            <div style={{ color: aiQuotaSpent ? 'light-dark(#B91C1C, var(--ui-danger))' : 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12 }}>
              {aiQuotaSpent
                ? `Bạn đã dùng hết ${aiQuota.limit} lượt tạo lộ trình hôm nay. Hãy thử lại vào ngày mai.`
                : `Còn ${aiQuota.remaining}/${aiQuota.limit} lượt tạo lộ trình hôm nay.`}
            </div>
          )}
          {(() => {
            const blocked = aiGenerating || aiQuotaSpent || aiGoal.trim().length < 10 || aiLevel.trim().length < 5 || aiHours.trim() === '';
            return <button type="submit" disabled={blocked} style={{ height: 42, border: 0, borderRadius: 8, background: blocked ? 'light-dark(#94A3B8, var(--ui-subtle))' : '#7C3AED', color: 'white', fontWeight: 700, cursor: blocked ? 'default' : 'pointer' }}>
              {aiGenerating ? 'Đang tạo lộ trình...' : 'Tạo lộ trình'}
            </button>;
          })()}
        </form>
        )
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'light-dark(#0F172A, var(--ui-text))' }}>{aiSuggestion.title}</div>
            <div style={{ marginTop: 4, color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12 }}>Xem lại các nhánh trước khi áp dụng.</div>
          </div>
          <div style={{ maxHeight: '42vh', overflowY: 'auto', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 10, padding: 12, background: 'light-dark(#F8FAFC, var(--ui-canvas))' }}>
            <AiNodePreview nodes={aiSuggestion.nodes}/>
          </div>
          {aiError && <div role="alert" style={{ background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', color: 'light-dark(#B91C1C, var(--ui-danger))', borderRadius: 8, padding: 10, fontSize: 12 }}>{aiError}</div>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'light-dark(#334155, var(--ui-muted))', fontSize: 13 }}>
            <input type="checkbox" checked={replaceExisting} onChange={event => setReplaceExisting(event.target.checked)} />
            Thay thế toàn bộ nhiệm vụ hiện tại
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={() => { setAiSuggestion(null); setAiError(null); }} disabled={aiApplying} style={{ height: 38, border: '1px solid var(--ui-border-strong)', borderRadius: 8, background: 'var(--ui-surface)', color: 'light-dark(#334155, var(--ui-muted))', padding: '0 12px', cursor: 'pointer' }}>Chỉnh yêu cầu</button>
            <button onClick={() => void applyAiTree()} disabled={aiApplying} style={{ height: 38, border: 0, borderRadius: 8, background: aiApplying ? 'light-dark(#94A3B8, var(--ui-subtle))' : '#2563EB', color: 'white', padding: '0 14px', fontWeight: 700, cursor: aiApplying ? 'default' : 'pointer' }}>{aiApplying ? 'Đang áp dụng...' : 'Áp dụng lộ trình'}</button>
          </div>
        </div>
      )}
    </Modal>
    <div className="task-flow__hint" style={{ height: 30, flexShrink: 0, padding: '0 14px', display: 'flex', alignItems: 'center', fontSize: 11, color: 'light-dark(#64748B, var(--ui-subtle))' }}>Kéo nền để di chuyển · Kéo thẻ để tự sắp xếp · Cuộn chuột để zoom · Bấm + trên thẻ để thêm node con</div>
  </main>;
}
