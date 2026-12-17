import { useCallback, useEffect, useRef, useState } from 'react';
import { getInboxUnread } from '../../lib/inbox.api';
import { useLiveCollectionRefresh } from '../../hooks/useLiveCollectionRefresh';
import { USE_MOCK } from '../../mocks/config';

export function useInboxBadge(userId: string | null) {
  const [state, setState] = useState<{ id: string; count: number } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const last = useRef(0);
  const refresh = useCallback(async () => {
    if (!userId || USE_MOCK || Date.now() - last.current < 2000) return;
    last.current = Date.now();
    controller.current?.abort();
    const pending = new AbortController();
    controller.current = pending;
    try {
      const data = await getInboxUnread(pending.signal);
      if (!pending.signal.aborted) setState({ id: userId, count: data.unread_count });
    } catch { /* the inbox itself reports connection errors */ }
  }, [userId]);
  useEffect(() => {
    last.current = 0;
    void refresh();
    return () => controller.current?.abort();
  }, [refresh]);
  useLiveCollectionRefresh({
    enabled: !!userId && !USE_MOCK, table: 'conversations', watchPaths: ['/conversations/'], intervalMs: 30000, onRefresh: refresh,
  });
  return state && state.id === userId ? state.count : 0;
}
