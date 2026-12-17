import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Flame } from 'lucide-react';
import { ApiError } from '../../lib/apiClient';
import { getGroupStreak, recordGroupMilestone, rewardLabel } from '../../lib/rewards';
import type { GroupStreak } from '../../lib/rewards';

import './groupStreak.css';

interface GroupStreakStripProps {
  groupId: string;
  isManager: boolean;
}

/** One line of group momentum above the room card: the streak, this week's state, and (for
 * a manager) the one action that extends it. Rewards unlocked by a record are named inline
 * with a link to where they are chosen. */
export function GroupStreakStrip({ groupId, isManager }: GroupStreakStripProps) {
  const [streak, setStreak] = useState<GroupStreak | null>(null);
  const [unlocked, setUnlocked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStreak(null);
    setUnlocked(null);
    getGroupStreak(groupId).then(setStreak).catch(() => setStreak(null));
  }, [groupId]);

  const record = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await recordGroupMilestone(groupId);
      setUnlocked(result.unlocked);
      setStreak(await getGroupStreak(groupId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không ghi nhận được. Thử lại nhé.');
    } finally {
      setBusy(false);
    }
  };

  if (!streak) return null;

  const weeks = streak.streak;
  const nextIn = streak.next_tier !== null ? streak.next_tier - weeks : null;

  return (
    <section aria-label="Chuỗi nhóm" className="group-streak">
      <div className="group-streak__row">
        <span className="group-streak__title">
          <Flame size={18} aria-hidden="true" className={weeks > 0 ? 'group-streak__flame' : undefined} />
          {weeks > 0 ? `Chuỗi nhóm: ${weeks} tuần` : 'Chưa có chuỗi'}
        </span>
        <span className={streak.current_week_recorded ? 'group-streak__success' : undefined}>
          {streak.current_week_recorded ? <><Check size={14} aria-hidden="true" /> Tuần này đã ghi nhận</> : 'Tuần này chưa ghi nhận'}
        </span>
        <div className="group-streak__actions">
          <Link to="/settings">Phần thưởng</Link>
          {isManager && !streak.current_week_recorded && (
            <button type="button" onClick={() => void record()} disabled={busy}>
              {busy ? 'Đang ghi…' : 'Ghi nhận mốc tuần này'}
            </button>
          )}
        </div>
      </div>
      {unlocked && unlocked.length > 0 ? (
        <p className="group-streak__unlocked">
          Cả nhóm vừa mở khóa: <b>{unlocked.map(rewardLabel).join(', ')}</b>. <Link to="/settings">Chọn trong Cài đặt</Link>.
        </p>
      ) : nextIn !== null && streak.next_tier_items.length > 0 ? (
        <p>Còn {nextIn} tuần nữa mở khóa {streak.next_tier_items.map(rewardLabel).join(' và ')}.</p>
      ) : null}
      {error && <p className="group-streak__error" role="alert">{error}</p>}
    </section>
  );
}
