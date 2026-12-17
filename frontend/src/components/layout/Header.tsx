import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BookOpen, Compass, LayoutGrid, ScanFace, MessageCircle, LogIn, LogOut, Search, UserPlus, X } from 'lucide-react';
import { NavLink, Link, useMatch, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useAuthContext } from '../../contexts/auth-context';
import { supabase } from '../../lib/supabase';
import { FramedAvatar } from '../ui/FramedAvatar';
import { NotificationBell } from '../notifications/NotificationBell';
import { USE_MOCK } from '../../mocks/config';
import { useIsMobile } from '../../hooks/useIsMobile';
import { WorkspaceSwitcher } from '../groups/WorkspaceSwitcher';
import { ThemeToggle } from '../ui/ThemeToggle';
import { useInboxBadge } from './useInboxBadge';
import './Header.css';

/** Phones: below Tailwind's `sm` breakpoint. Layout.tsx pads the page by the same rule. */
export const PHONE_MEDIA_QUERY = '(max-width: 639.98px)';

/** One evenly sized slot of the phone bottom bar: icon on top, short label under it. */
const TAB_CLASSES =
  'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border-none bg-transparent py-1.5 text-[10px] font-semibold no-underline transition-colors';
const TAB_IDLE = 'study-header-tab-idle';
const TAB_ACTIVE = 'study-header-tab-active';

function BottomTab({ icon, label, className = '' }: { icon: ReactNode; label: string; className?: string }) {
  return (
    <>
      {icon}
      <span aria-hidden="true" className={`max-w-full truncate ${className}`}>{label}</span>
    </>
  );
}

/**
 * Phone search: a panel that slides down from the TOP of the screen over a dimmed page.
 * It opens at the top (not in the bottom bar) so the on-screen keyboard can never cover
 * the field. Escape, "Hủy" or tapping outside closes it; focus returns to the 🔍 tab.
 */
function MobileSearchPanel({ value, onChange, onSubmit, onClose }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (query: string) => void;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled), a[href]') ?? []);
      const first = controls[0];
      const last = controls.at(-1);
      const focused = document.activeElement;
      if (!dialogRef.current?.contains(focused) || (!event.shiftKey && focused === last) || (event.shiftKey && focused === first)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    // Keep the page behind still while the panel is open.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const query = value.trim();
  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    onSubmit(query);
  };

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="study-search-backdrop animate-[search-backdrop-in_150ms_ease-out] motion-reduce:animate-none"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Tìm nhóm học"
        className="study-search-sheet animate-[search-sheet-in_200ms_ease-out] motion-reduce:animate-none"
      >
        <form role="search" onSubmit={submit} className="study-search-sheet__form">
          <div className="study-header__search study-search-sheet__field">
            <Search size={20} aria-hidden="true" className="study-header__search-icon" />
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              id="header-search-input"
              aria-label="Tìm nhóm học"
              placeholder="Tìm theo tên nhóm"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              // 16px text: iOS Safari zooms the page into smaller inputs.
            />
            {value && (
              <button
                type="button"
                aria-label="Xóa nội dung tìm kiếm"
                onClick={() => { onChange(''); inputRef.current?.focus(); }}
                className="study-header__search-clear"
              >
                <X size={15} strokeWidth={3} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="study-search-sheet__action"
          >
            Hủy
          </button>
        </form>

        <div className="mt-3">
          {query ? (
            <button
              type="button"
              onClick={() => onSubmit(query)}
              className="study-search-sheet__suggestion"
            >
              <span className="study-search-sheet__suggestion-icon">
                <Search size={17} aria-hidden="true" />
              </span>
              <span className="min-w-0 text-sm">
                Tìm nhóm có tên “<strong className="wrap-anywhere font-semibold">{query}</strong>”
              </span>
            </button>
          ) : (
            <div className="study-search-sheet__hint">
              <p className="study-search-sheet__hint-text">Nhập tên nhóm, ví dụ: IELTS, Giải tích…</p>
              <button
                type="button"
                onClick={() => onSubmit('')}
                className="study-search-sheet__action"
              >
                Xem tất cả
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export function Header() {
  const { isLoggedIn, currentUser } = useAuth();
  const { setDevSession, profile } = useAuthContext();
  const unreadChats = useInboxBadge(isLoggedIn ? currentUser.id ?? null : null);
  const inboxName = unreadChats ? 'Tin nhắn, ' + unreadChats + ' tin chưa đọc' : 'Tin nhắn';
  const inboxCount = unreadChats > 0 ? <span aria-hidden="true" className="study-header__inbox-count">{unreadChats > 99 ? '99+' : unreadChats}</span> : null;
  const navigate = useNavigate();
  const workspaceGroupId = useMatch('/groups/:id')?.params.id;
  const [searchParams] = useSearchParams();
  const routeQuery = searchParams.get('q') ?? '';
  const [headerSearch, setHeaderSearch] = useState(routeQuery);
  useEffect(() => setHeaderSearch(routeQuery), [routeQuery]);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const searchTabRef = useRef<HTMLButtonElement>(null);
  const desktopSearchRef = useRef<HTMLInputElement>(null);
  // Same breakpoint as Tailwind `sm` (640px): below it, search + user move to the bottom bar.
  const isPhone = useIsMobile(PHONE_MEDIA_QUERY);

  function runSearch(query: string) {
    navigate(query ? `/groups?q=${encodeURIComponent(query)}` : '/groups');
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') runSearch(headerSearch.trim());
    if (e.key === 'Escape') setHeaderSearch('');
  }

  const closeMobileSearch = useCallback(() => {
    setIsMobileSearchOpen(false);
    searchTabRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!isPhone) setIsMobileSearchOpen(false);
  }, [isPhone]);

  const handleLogout = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setSignOutError(null);
    try {
      // Supabase owns the real session. Never show a successful logout while its API failed.
      // Local scope signs out this browser without unexpectedly revoking other devices.
      if (!USE_MOCK) {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
      }
      setDevSession(null);
      navigate('/login', { replace: true });
    } catch {
      setSignOutError('Đăng xuất chưa thành công. Vui lòng thử lại.');
    } finally {
      setIsSigningOut(false);
    }
  };

  const signOutAlert = signOutError && (
    <div role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-center text-xs text-red-600 md:px-8">
      {signOutError}
    </div>
  );

  const logo = (
    <Link to="/" className="study-header__wordmark">
      <span className="study-header__mark"><BookOpen size={17} aria-hidden="true" strokeWidth={2.25} /></span>
      <span>StudyTogether</span>
    </Link>
  );

  const avatar = (size: number) => <FramedAvatar size={size} userId={currentUser.id} initials={currentUser.initials}
    color={currentUser.color} avatarUrl={profile?.avatarUrl} />;
  const frameShortcut = isLoggedIn && (
    <Link to="/settings#avatar-frames" aria-label="Sửa khung viền avatar" title="Sửa khung viền avatar"
      className="study-header__frames">
      <ScanFace size={18} aria-hidden="true" />
      <span>Khung viền</span>
    </Link>
  );

  const workspaceSwitcher = isLoggedIn && workspaceGroupId ? <WorkspaceSwitcher key={workspaceGroupId} groupId={workspaceGroupId} /> : null;

  // ── Phone (< 640px): logo-only top bar + floating bottom "island" ──────────
  if (isPhone) {
    return (
      <>
        <header className="study-header">
          <div className="study-header__mobile">{logo}{workspaceSwitcher}{frameShortcut}<ThemeToggle /></div>
          {signOutAlert}
        </header>

        {/* Floating island above the iPhone home bar. Signed in: Nhóm · Tìm kiếm · Thông báo
            · Tôi · Thoát. Signed out: Nhóm · Tìm kiếm · Đăng nhập · Đăng ký. Logout sits last,
            in red, away from the thumb's most-used middle slots. */}
        <nav
          aria-label="Điều hướng chính"
          className="study-header__island fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-50 flex h-15 items-stretch gap-1 rounded-2xl border p-1"
        >
          <NavLink
            to="/groups"
            end
            aria-label="Nhóm học"
            className={({ isActive }) => `${TAB_CLASSES} ${isActive ? TAB_ACTIVE : TAB_IDLE}`}
          >
            <BottomTab icon={<LayoutGrid size={21} strokeWidth={2.2} />} label="Khám phá" />
          </NavLink>

          <button
            ref={searchTabRef}
            type="button"
            aria-label="Tìm kiếm"
            aria-haspopup="dialog"
            aria-expanded={isMobileSearchOpen}
            onClick={() => setIsMobileSearchOpen(true)}
            className={`${TAB_CLASSES} ${isMobileSearchOpen || headerSearch ? TAB_ACTIVE : TAB_IDLE}`}
          >
            <BottomTab icon={<Search size={21} strokeWidth={2.2} />} label="Tìm kiếm" />
          </button>

          {isLoggedIn ? (
            <>
              <NavLink to="/messages" aria-label={inboxName}
                className={({ isActive }) => TAB_CLASSES + ' study-header__chat-tab ' + (isActive ? TAB_ACTIVE : TAB_IDLE)}>
                <BottomTab icon={<MessageCircle size={21} strokeWidth={2.2} aria-hidden="true" />} label="Tin nhắn" />{inboxCount}
              </NavLink>
              <NotificationBell placement="above" variant="tab" />
              <NavLink
                to="/settings"
                aria-label="Trang cài đặt"
                className={({ isActive }) => `${TAB_CLASSES} ${isActive ? TAB_ACTIVE : TAB_IDLE}`}
              >
                <BottomTab
                  icon={avatar(24)}
                  label="Tôi"
                />
              </NavLink>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isSigningOut}
                aria-label="Đăng xuất"
                className={`${TAB_CLASSES} text-red-500 active:bg-red-50 disabled:opacity-60`}
              >
                <BottomTab icon={<LogOut size={21} strokeWidth={2.2} />} label={isSigningOut ? '...' : 'Thoát'} />
              </button>
            </>
          ) : (
            <>
              <NavLink
                to="/login"
                aria-label="Đăng nhập"
                className={({ isActive }) => `${TAB_CLASSES} ${isActive ? TAB_ACTIVE : TAB_IDLE}`}
              >
                <BottomTab icon={<LogIn size={21} strokeWidth={2.2} />} label="Đăng nhập" />
              </NavLink>
              <NavLink to="/register" aria-label="Đăng ký" className={`${TAB_CLASSES} study-header-tab-active`}>
                <BottomTab icon={<UserPlus size={21} strokeWidth={2.2} />} label="Đăng ký" />
              </NavLink>
            </>
          )}
        </nav>

        {isMobileSearchOpen && (
          <MobileSearchPanel
            value={headerSearch}
            onChange={setHeaderSearch}
            onClose={closeMobileSearch}
            onSubmit={(query) => {
              runSearch(query);
              setIsMobileSearchOpen(false);
            }}
          />
        )}
      </>
    );
  }

  // Tablet / desktop: primary navigation, centered search and account tools.
  return (
    <header className="study-header">
      <div className="study-header__inner">
        <nav aria-label="Điều hướng chính" className="study-header__identity">
          {logo}
          <NavLink to="/groups" end aria-label="Khám phá" title="Khám phá" className="study-header__explore">
            <Compass aria-hidden="true" size={17} strokeWidth={2.2} />
            <span>Khám phá</span>
          </NavLink>
          {workspaceSwitcher}
        </nav>

        <div role="search" className="study-header__search">
          <Search size={18} aria-hidden="true" className="study-header__search-icon" />
          <input
            ref={desktopSearchRef}
            type="search"
            enterKeyHint="search"
            id="header-search-input"
            aria-label="Tìm nhóm học"
            placeholder="Tìm theo tên nhóm"
            value={headerSearch}
            onChange={(e) => setHeaderSearch(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          {headerSearch && (
            <button type="button" aria-label="Xóa nội dung tìm kiếm" className="study-header__search-clear"
              onClick={() => { setHeaderSearch(''); desktopSearchRef.current?.focus(); }}>
              <X aria-hidden="true" size={15} />
            </button>
          )}
        </div>

        {isLoggedIn ? (
          <nav aria-label="Tài khoản và thông báo" className="study-header__account">
            <NavLink to="/messages" aria-label={inboxName} title="Tin nhắn" className="study-header__inbox">
              <MessageCircle size={19} aria-hidden="true" /><span className="study-header__inbox-label">Tin nhắn</span>{inboxCount}
            </NavLink>
            <NotificationBell />
            <ThemeToggle />
            {frameShortcut}
            <NavLink to="/settings" aria-label="Trang cài đặt" title="Cài đặt tài khoản" className="study-header__profile">
              {avatar(32)}
              <span className="study-header__profile-name">{currentUser.name}</span>
            </NavLink>
            <button type="button" onClick={handleLogout} disabled={isSigningOut} aria-label="Đăng xuất" title="Đăng xuất"
              className="study-header__logout">
              <LogOut aria-hidden="true" size={18} />
            </button>
          </nav>
        ) : (
          <nav aria-label="Tài khoản" className="study-header__account">
            <ThemeToggle />
            <NavLink to="/login" className="study-header__login">Đăng nhập</NavLink>
            <NavLink to="/register" className="study-header__register">Đăng ký</NavLink>
          </nav>
        )}
      </div>
      {signOutAlert}
    </header>
  );
}
