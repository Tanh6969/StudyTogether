import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { Header } from './Header';
import { AuthContext } from '../../contexts/auth-context';
import { AvatarFrameContext } from '../../contexts/avatar-frame-context';
import { FramedAvatar } from '../ui/FramedAvatar';
import { vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({ supabase: { auth: {} } }));
vi.mock('../notifications/NotificationBell', () => ({ NotificationBell: () => null }));

const user = { id: 'me', email: 'test@example.com' };
const auth = {
  session: { user }, user, profile: null, bans: [], loading: false,
  setDevSession: vi.fn(), refreshProfile: vi.fn(), setAvatarFrame: vi.fn(),
} as unknown as NonNullable<React.ContextType<typeof AuthContext>>;

function ui(frame: string | null, loggedIn = true) {
  const identity = { userId: 'me', frame };
  return (
    <AuthContext.Provider value={loggedIn ? auth : { ...auth, session: null, user: null }}>
      <AvatarFrameContext.Provider value={loggedIn ? identity : null}>
        <MemoryRouter>
          <Header />
          <FramedAvatar userId="me" size={52} initials="ME" color="blue" frame="ring-gold" avatarUrl="/my-avatar.png" alt="My avatar" />
          <FramedAvatar userId="other" size={44} initials="OT" color="red" frame="ring-gold" avatarUrl="/other.png" alt="Another avatar" />
          <FramedAvatar size={44} initials="ME" color="blue" frame="ring-aurora" avatarUrl="/preview.png" alt="Preview" />
        </MemoryRouter>
      </AvatarFrameContext.Provider>
    </AuthContext.Provider>
  );
}

describe('avatar frame shortcut and shared rendering', () => {
  it('links to the exact rewards heading (signed in only)', () => {
    const { rerender } = render(ui('ring-sky'));
    expect(screen.getByRole('link', { name: 'Sửa khung viền avatar' })).toHaveAttribute('href', '/settings#avatar-frames');
    rerender(ui(null, false));
    expect(screen.queryByRole('link', { name: 'Sửa khung viền avatar' })).not.toBeInTheDocument();
  });

  it('updates current user avatars without replacing other profiles or previews', () => {
    const { rerender } = render(ui('ring-sky'));
    const avatarRing = (name: string) => screen.getByRole('img', { name }).closest('.avatar-frame');
    const headerRing = () => screen.getByRole('link', { name: 'Trang cài đặt' }).querySelector('.avatar-frame');
    expect(headerRing()).toHaveClass('avatar-frame--ring-sky');
    expect(avatarRing('My avatar')).toHaveClass('avatar-frame--ring-sky');
    expect(avatarRing('Another avatar')).toHaveClass('avatar-frame--ring-gold');
    expect(avatarRing('Preview')).toHaveClass('avatar-frame--ring-aurora');
    rerender(ui(null));
    expect(headerRing()).toHaveClass('avatar-frame');
    expect(avatarRing('My avatar')?.className).toBe('avatar-frame');
    expect(avatarRing('Another avatar')).toHaveClass('avatar-frame--ring-gold');
  });
});
