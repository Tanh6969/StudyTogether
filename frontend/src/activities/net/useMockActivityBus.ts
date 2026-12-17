import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActivityBus, ActivityPacket, ActivityPacketKind, SendOptions } from './useActivityBus';

type Handler = (packet: ActivityPacket) => void;
type Frame =
  | { source: string; userId: string; type: 'hello' | 'pulse' | 'bye' }
  | { source: string; userId: string; type: 'data'; packet: ActivityPacket; to?: string[] };

/** Same-origin-only demo transport. Never used in a real room or for real data. */
export function useMockActivityBus(roomId: string | null, userId: string | null): ActivityBus {
  const channelRef = useRef<{ channel: BroadcastChannel; source: string } | null>(null);
  const subscribers = useRef(new Map<ActivityPacketKind, Set<Handler>>());
  const hear = useRef(new Map<string, number>());
  const seq = useRef(0);
  const empty = useMemo(() => new Set<string>(), []);
  const [presence, setPresence] = useState<{ roomId: string; userId: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!roomId || !userId || typeof BroadcastChannel === 'undefined') return;
    const source = crypto.randomUUID();
    const channel = new BroadcastChannel('studytogether-demo-activity:' + roomId);
    const heard = hear.current;
    const peers = new Map<string, { id: string; seen: number }>();
    channelRef.current = { channel, source };
    const publishPresence = () => {
      const now = Date.now();
      for (const [key, peer] of peers) if (now - peer.seen > 12_000) peers.delete(key);
      const ids = new Set([userId, ...Array.from(peers.values(), (peer) => peer.id)]);
      setPresence(old => old?.roomId === roomId && old.userId === userId &&
        old.ids.size === ids.size && Array.from(ids).every(id => old.ids.has(id))
        ? old : { roomId, userId, ids });
    };
    const sendPresence = (type: 'hello' | 'pulse' | 'bye') => channel.postMessage({ source, userId, type });
    const receive = ({ data }: MessageEvent<Frame>) => {
      if (!data || data.source === source || typeof data.userId !== 'string') return;
      if (data.type === 'bye') peers.delete(data.source);
      else {
        peers.set(data.source, { id: data.userId, seen: Date.now() });
        heard.set(data.userId, Date.now());
      }
      publishPresence();
      if (data.type === 'hello') sendPresence('pulse');
      if (data.type !== 'data' || data.userId === userId || (data.to && !data.to.includes(userId))) return;
      const packet = { ...data.packet, from: data.userId };
      subscribers.current.get(packet.kind)?.forEach(handler => handler(packet));
    };
    channel.addEventListener('message', receive);
    publishPresence();
    sendPresence('hello');
    const timer = window.setInterval(() => { sendPresence('pulse'); publishPresence(); }, 2000);
    return () => {
      window.clearInterval(timer);
      sendPresence('bye');
      channel.close();
      channelRef.current = null;
      heard.clear();
      setPresence(null);
    };
  }, [roomId, userId]);
  const send = useCallback(<T,>(kind: ActivityPacketKind, type: string, payload: T, options?: SendOptions) => {
    const active = channelRef.current;
    if (!active || !userId) return;
    const packet: ActivityPacket<T> = { v: 1, kind, type, from: userId, seq: ++seq.current, ts: Date.now(), payload };
    active.channel.postMessage({ source: active.source, userId, type: 'data', packet, to: options?.to });
  }, [userId]);
  const subscribe = useCallback((kind: ActivityPacketKind, handler: Handler) => {
    const handlers = subscribers.current.get(kind) ?? new Set<Handler>();
    subscribers.current.set(kind, handlers);
    handlers.add(handler);
    return () => { handlers.delete(handler); };
  }, []);
  const lastHeardFrom = useCallback((id: string) => hear.current.get(id) ?? null, []);
  const ready = presence !== null && presence.roomId === roomId && presence.userId === userId;
  return useMemo(() => ({
    selfId: ready ? userId : null, connected: ready, send, subscribe, lastHeardFrom,
    connectedIds: ready ? presence.ids : empty,
    clockOffset: () => 0, toLocalTime: (_id: string, timestamp: number) => timestamp,
  }), [ready, userId, send, subscribe, lastHeardFrom, presence, empty]);
}
