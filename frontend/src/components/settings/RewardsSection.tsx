import { useEffect, useState } from 'react';
import { Award, Check, Lock, Volume2 } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useAuthContext } from '../../contexts/auth-context';
import { CHEERS, DEFAULT_CHEER, FRAMES, getMyRewards, progressText, rewardLabel, unlockText, updateMyRewards } from '../../lib/rewards';
import type { MyRewards } from '../../lib/rewards';
import { playCheer } from '../../utils/cheerSounds';
import { FramedAvatar } from '../ui/FramedAvatar';
import { SettingsSection } from './SettingsSection';

const GROUP_LABEL = 'm-0 mb-2.5 text-[13px] font-semibold uppercase tracking-wide text-[var(--ui-muted)]';

/** Frame tile: dark "stage" on top (most frames are designed to glow), name + unlock rule under it. */
function tileClasses(selected: boolean, locked: boolean) {
  return [
    'relative flex flex-col overflow-hidden rounded-xl border-[1.5px] p-0 text-left transition',
    selected ? 'border-[var(--ui-accent)] bg-[var(--ui-accent-soft)]' : 'border-[var(--ui-border)] bg-[var(--ui-surface)]',
    locked ? 'cursor-not-allowed text-[var(--ui-muted)]' : 'cursor-pointer text-[var(--ui-text)] hover:border-[var(--ui-focus)]',
  ].join(' ');
}

const CORNER_BADGE = 'absolute right-2 top-2 grid h-5.5 w-5.5 place-items-center rounded-md';

export function RewardsSection() {
  const { currentUser } = useAuth();
  const { setAvatarFrame } = useAuthContext();
  const [mine, setMine] = useState<MyRewards | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getMyRewards()
      .then(setMine)
      .catch(() => setError('Không tải được phần thưởng của bạn.'));
  }, []);

  const owned = new Set(mine?.owned ?? []);

  const save = async (data: { avatar_frame?: string | null; cheer_style?: string }) => {
    if (!mine || saving) return;
    const previous = mine;
    setMine({ ...mine, ...('avatar_frame' in data ? { avatar_frame: data.avatar_frame ?? null } : {}), ...(data.cheer_style ? { cheer_style: data.cheer_style } : {}) });
    setSaving(true);
    setError(null);
    try {
      const next = await updateMyRewards(data);
      setAvatarFrame(currentUser.id, next.avatar_frame);
      setMine({ ...previous, ...next, progress: previous.progress, just_unlocked: [] });
    } catch {
      setMine(previous);
      setError('Không lưu được lựa chọn. Thử lại nhé.');
    } finally {
      setSaving(false);
    }
  };

  const avatar = { initials: currentUser.initials, color: currentUser.color, avatarUrl: currentUser.avatarUrl };

  return (
    <SettingsSection
      id="rewards"
      icon={Award}
      title="Phần thưởng"
      description="Khung viền mở bằng thành tựu của bạn và chuỗi tuần của nhóm. Kiểu cổ vũ mở theo chuỗi nhóm."
      className="rewards-section"
    >
      {error && <p role="alert" className="m-0 mb-4 rounded-lg bg-[var(--ui-danger-soft)] px-3 py-2.5 text-sm text-[var(--ui-danger)]">{error}</p>}
      {mine && mine.just_unlocked.length > 0 && (
        <p role="status" className="m-0 mb-4 rounded-lg bg-[var(--ui-success-soft)] px-3 py-2.5 text-sm text-[var(--ui-success)]">
          Bạn vừa mở khóa: <b>{mine.just_unlocked.map(rewardLabel).join(', ')}</b>.
        </p>
      )}

      <h3 id="avatar-frames" tabIndex={-1} className={GROUP_LABEL + " scroll-mt-20 sm:scroll-mt-24"}>Khung viền avatar</h3>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4">
        <button type="button" onClick={() => void save({ avatar_frame: null })} disabled={!mine || saving} aria-label="Không viền" aria-pressed={!!mine && !mine.avatar_frame} className={tileClasses(!mine?.avatar_frame, false)}>
          <span className="relative grid h-22 w-full place-items-center bg-slate-900 sm:h-24">
            <FramedAvatar size={52} {...avatar} frame={null} />
            {mine && !mine.avatar_frame && <span className={`${CORNER_BADGE} bg-[var(--ui-accent)] text-[var(--ui-accent-text)]`}><Check size={13} /></span>}
          </span>
          <span className="flex flex-col gap-0.5 px-2.5 py-2">
            <span className="text-[13px] font-semibold">Không viền</span>
            <span className="text-xs text-[var(--ui-muted)]">Mặc định</span>
          </span>
        </button>
        {FRAMES.map((frame) => {
          const locked = !owned.has(frame.id);
          const selected = mine?.avatar_frame === frame.id;
          const progress = locked ? progressText(frame.unlock, mine?.progress) : null;
          return (
            <button
              key={frame.id}
              type="button"
              onClick={() => !locked && void save({ avatar_frame: frame.id })}
              aria-pressed={selected}
              aria-disabled={locked || saving}
              aria-label={`${frame.label}${locked ? ', chưa mở khóa' : ''}: ${unlockText(frame.unlock)}`}
              title={frame.hint}
              className={tileClasses(selected, locked)}
            >
              <span className={`relative grid h-22 w-full place-items-center sm:h-24 ${locked ? 'bg-slate-800' : 'bg-slate-900'}`}>
                <FramedAvatar size={52} {...avatar} frame={frame.id} />
                {locked && <span className={`${CORNER_BADGE} bg-slate-900 text-white`}><Lock size={12} /></span>}
                {selected && <span className={`${CORNER_BADGE} bg-[var(--ui-accent)] text-[var(--ui-accent-text)]`}><Check size={13} /></span>}
              </span>
              <span className="flex flex-col gap-0.5 px-2.5 py-2">
                <span className="text-[13px] font-semibold text-[var(--ui-text)]">{frame.label}</span>
                <span className={`text-xs leading-4 ${locked ? 'text-[var(--ui-muted)]' : 'text-[var(--ui-muted)]'}`}>
                  {unlockText(frame.unlock)}
                  {progress && <span className="tabular-nums"> · {progress}</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <p className={`${GROUP_LABEL} mt-6`}>Kiểu cổ vũ</p>
      <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-2">
        {CHEERS.map((cheer) => {
          const locked = cheer.id !== DEFAULT_CHEER && !owned.has(cheer.id);
          const selected = (mine?.cheer_style ?? DEFAULT_CHEER) === cheer.id;
          const Icon = cheer.icon;
          return (
            <li
              key={cheer.id}
              className={`flex items-center gap-2.5 rounded-xl border-[1.5px] px-2.5 py-2 ${selected ? 'border-[var(--ui-accent)] bg-[var(--ui-accent-soft)]' : 'border-[var(--ui-border)] bg-[var(--ui-surface)]'} ${locked ? 'text-[var(--ui-muted)]' : 'text-[var(--ui-text)]'}`}
            >
              <button
                type="button"
                onClick={() => !locked && void save({ cheer_style: cheer.id })}
                aria-pressed={selected}
                aria-disabled={locked || saving}
                className={`flex min-w-0 flex-1 items-center gap-2.5 border-none bg-transparent p-0 text-left text-sm text-inherit ${locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${selected ? 'bg-[var(--ui-accent)] text-[var(--ui-accent-text)]' : 'bg-[var(--ui-raised)]'}`}>
                  <Icon size={16} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-semibold">{cheer.label}</span>
                  <span className={`truncate text-xs ${locked ? 'text-[var(--ui-muted)]' : 'text-[var(--ui-muted)]'}`}>{locked ? unlockText(cheer.unlock) : cheer.hint}</span>
                </span>
              </button>
              {locked && <Lock size={14} aria-hidden className="shrink-0" />}
              <button
                type="button"
                onClick={() => playCheer(cheer.id)}
                aria-label={`Nghe thử ${cheer.label}`}
                title="Nghe thử"
                className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] text-[var(--ui-accent-ink)] hover:bg-[var(--ui-hover)]"
              >
                <Volume2 size={15} />
              </button>
            </li>
          );
        })}
      </ul>
    </SettingsSection>
  );
}
