import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/** Shared look for every card on the Account Settings page (AccountSettingsPage.tsx):
 *  icon + title + one-line description, then the body under a thin divider.
 *  Phones get tighter padding (16px) and slightly smaller titles; from 640px 24px padding.
 *  `scroll-mt-*` keeps the title clear of the sticky header / section tabs when the page
 *  scrolls to a section from the settings navigation. */
export function SettingsSection({ id, icon: Icon, title, description, action, children, className = '' }: {
  id: string;
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  /** Optional control shown at the right of the header (e.g. "Đổi mật khẩu" toggle). */
  action?: ReactNode;
  /** Body. Omit for a header-only card. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`min-w-0 scroll-mt-20 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:scroll-mt-24 sm:p-6 ${className}`}
    >
      <header className="flex min-w-0 flex-wrap items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--ui-accent-soft)] text-[var(--ui-accent-ink)]">
          <Icon size={18} aria-hidden />
        </span>
        <div className="min-w-0 flex-[1_1_10rem]">
          <h2 id={`${id}-title`} className="m-0 text-base font-semibold leading-6 text-[var(--ui-text)] sm:text-lg">
            {title}
          </h2>
          {description && <p className="m-0 mt-0.5 text-[13px] leading-5 text-[var(--ui-muted)] sm:text-sm">{description}</p>}
        </div>
        {action && <div className="min-w-0 max-w-full self-center">{action}</div>}
      </header>
      {children && <div className="mt-4 border-t border-[var(--ui-border)] pt-4 sm:mt-5 sm:pt-5">{children}</div>}
    </section>
  );
}

/** Text inputs on this page. 16px text on phones stops iOS Safari from zooming in on focus. */
export const SETTINGS_INPUT =
  'h-11 w-full min-w-0 rounded-lg border border-[var(--ui-border-strong)] bg-[var(--ui-surface)] px-3 text-base text-[var(--ui-text)] outline-none transition placeholder:text-[var(--ui-muted)] focus:border-[var(--ui-focus)] focus:ring-4 focus:ring-[var(--ui-accent-soft)] sm:h-10 sm:text-sm';

export const SETTINGS_LABEL = 'flex min-w-0 flex-col gap-1.5 text-[13px] font-semibold text-[var(--ui-text)]';

export const SETTINGS_BTN_PRIMARY =
  'inline-flex h-11 items-center justify-center gap-2 rounded-lg border-none bg-[var(--ui-accent)] px-5 text-sm font-semibold text-[var(--ui-accent-text)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:bg-[var(--ui-accent)] disabled:opacity-60 sm:h-10';

export const SETTINGS_BTN_SECONDARY =
  'inline-flex h-11 items-center justify-center rounded-lg border border-[var(--ui-border)] bg-[var(--ui-surface)] px-5 text-sm font-semibold text-[var(--ui-text)] transition hover:bg-[var(--ui-hover)] disabled:cursor-not-allowed disabled:opacity-50 sm:h-10';
