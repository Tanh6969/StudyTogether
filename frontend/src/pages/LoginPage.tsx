import { ThemeToggle } from '../components/ui/ThemeToggle';
import './AuthResponsive.css';
import { WORKSPACE_ENTRY_PATH } from '../lib/workspaceNavigation';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuthContext } from '../contexts/auth-context';
import { clearAuthUrlError, describeAuthError, readAuthUrlError, resendSignupConfirmation, normalizeAuthEmail } from '../lib/authFlow';
import { useResendCooldown } from '../hooks/useResendCooldown';
import type { AuthError, Session } from '@supabase/supabase-js';
import { USE_MOCK, MOCK_PASSWORD } from '../mocks/config';
import { getDb } from '../mocks/db';
import { DEFAULT_MOCK_EMAIL } from '../mocks/seed';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, SHOW_DEMO_ACCOUNTS, type DemoAccount } from '../lib/demoAccounts';

// Only used when Supabase itself isn't configured for this environment (no URL/anon key
// set -- see lib/supabase.ts's placeholder fallback). A REAL Supabase project rejecting a
// login (wrong password, unconfirmed email, unknown account) must never be masked by this --
// that previously produced a session that "looked" logged in client-side but carried a
// non-UUID user id (`dev-user-<timestamp>`) the backend rejected on every single request
// with 401 "Token missing subject claim", since app/auth/dependencies.py requires the
// dev-token's suffix to parse as a UUID.
const IS_SUPABASE_CONFIGURED = Boolean(import.meta.env.VITE_SUPABASE_URL) && Boolean(import.meta.env.VITE_SUPABASE_ANON_KEY);

const DEV_USER_MAP: Record<string, string> = {
  'user1@study.local': '10000000-0000-0000-0000-000000000001',
  'user2@study.local': '10000000-0000-0000-0000-000000000002',
  'user3@study.local': '10000000-0000-0000-0000-000000000003',
  'user4@study.local': '10000000-0000-0000-0000-000000000004',
  'user5@study.local': '10000000-0000-0000-0000-000000000005',
};

function createDevSession(email: string): Session {
  const mockUser = USE_MOCK ? getDb().users.find((user) => user.email === email) : undefined;
  const userId = mockUser?.id ?? DEV_USER_MAP[email] ?? `dev-user-${Date.now()}`;
  return {
    access_token: `dev-token-${userId}`,
    refresh_token: `dev-refresh-token-${userId}`,
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id: userId,
      email: email,
      user_metadata: { full_name: email.split('@')[0] },
      app_metadata: {},
      aud: 'authenticated',
      created_at: new Date().toISOString(),
    },
  } as unknown as Session;
}

function describeSignInError(err: AuthError): string {
  console.error('signIn error', err);
  if (err.code === 'invalid_credentials' || err.message.includes('Invalid login credentials')) {
    return 'Email hoặc mật khẩu không đúng.';
  }
  if (err.code === 'email_not_confirmed' || err.message.includes('Email not confirmed')) {
    return 'Email chưa được xác thực. Vui lòng kiểm tra hộp thư của bạn.';
  }
  return describeAuthError(err);
}

export function LoginPage() {
  const navigate = useNavigate();
  const { setDevSession, session, loading } = useAuthContext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [initialUrlError] = useState(readAuthUrlError);
  const [error, setError] = useState<string | null>(initialUrlError);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendInfo, setResendInfo] = useState<string | null>(null);
  const { cooldown: resendCooldown, start: startResendCooldown } = useResendCooldown();

  useEffect(() => {
    if (initialUrlError) clearAuthUrlError();
  }, [initialUrlError]);

  useEffect(() => {
    if (!loading && session && !initialUrlError) navigate(WORKSPACE_ENTRY_PATH, { replace: true });
  }, [loading, session, initialUrlError, navigate]);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    void signIn(email, password);
  };

  const loginAsDemo = (account: DemoAccount) => {
    setEmail(account.email);
    setPassword(DEMO_PASSWORD);
    void signIn(account.email, DEMO_PASSWORD);
  };

  const signIn = async (email: string, password: string) => {
    if (isSubmitting) return;

    setError(null);
    setResendInfo(null);
    setNeedsConfirmation(false);
    setIsSubmitting(true);

    try {
      if (USE_MOCK) {
        const mockUser = getDb().users.find((user) => user.email.toLowerCase() === email.trim().toLowerCase());
        if (!mockUser || password !== MOCK_PASSWORD) {
          setError(`Dùng ${DEFAULT_MOCK_EMAIL} với mật khẩu ${MOCK_PASSWORD} để vào dữ liệu demo.`);
          return;
        }
        setDevSession(createDevSession(mockUser.email));
        navigate(WORKSPACE_ENTRY_PATH, { replace: true });
        return;
      }

      const { data, error: signInError } = await supabase.auth.signInWithPassword({ email: normalizeAuthEmail(email), password });

      if (!signInError && data.session) {
        navigate(WORKSPACE_ENTRY_PATH, { replace: true });
        return;
      }

      if (signInError) {
        if (import.meta.env.DEV && !IS_SUPABASE_CONFIGURED) {
          setDevSession(createDevSession(email));
          navigate(WORKSPACE_ENTRY_PATH, { replace: true });
          return;
        }
        setError(describeSignInError(signInError));
        setNeedsConfirmation(signInError.code === 'email_not_confirmed' || signInError.message.includes('Email not confirmed'));
      }
    } catch (err) {
      if (import.meta.env.DEV && !IS_SUPABASE_CONFIGURED) {
        setDevSession(createDevSession(email));
        navigate(WORKSPACE_ENTRY_PATH, { replace: true });
        return;
      }
      console.error('signIn failed unexpectedly', err);
      setError('Không thể kết nối đến máy chủ đăng nhập. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (isResending || isSubmitting || resendCooldown > 0) return;
    setIsResending(true);
    setResendInfo(null);
    try {
      const { error: resendError } = await resendSignupConfirmation(email);
      if (resendError) {
        console.error('resend confirmation error', resendError);
        setError(describeAuthError(resendError));
      } else {
        setResendInfo('Yêu cầu gửi lại đã được tiếp nhận. Vui lòng kiểm tra hộp thư đến và thư rác.');
        startResendCooldown();
      }
    } catch (err) {
      console.error('resend confirmation failed unexpectedly', err);
      setError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div role="main" className="auth-responsive-page">
      <ThemeToggle className="ui-auth-appearance" />
      <div className="auth-responsive-card" style={{width: '100%', maxWidth: 420, background: 'light-dark(white, var(--ui-surface))', borderRadius: 24, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)', overflow: 'hidden'}}>
        
        <div className="auth-responsive-content">
          <div style={{textAlign: 'center', marginBottom: 32}}>
            <h1 style={{fontSize: 28, fontWeight: '800', color: 'light-dark(#00236F, var(--ui-accent-ink))', margin: '0 0 8px 0'}}>Chào mừng trở lại</h1>
            <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 15, margin: 0}}>Đăng nhập để tiếp tục học tập và thảo luận</p>
            {USE_MOCK && (
              <p style={{color: 'light-dark(#475569, var(--ui-muted))', fontSize: 13, margin: '12px 0 0'}}>
                Demo: <strong>{DEFAULT_MOCK_EMAIL}</strong> / <strong>{MOCK_PASSWORD}</strong>
              </p>
            )}
          </div>

          <form onSubmit={handleLogin} style={{display: 'flex', flexDirection: 'column', gap: 20}}>
            <div>
              <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="login-email">Email</label>
              <div style={{position: 'relative'}}>
                <Mail size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                <input
                  id="login-email" type="email"
                  required
                  value={email}
                  onChange={e => { setEmail(e.target.value); setNeedsConfirmation(false); setResendInfo(null); setError(null); }}
                  autoComplete="email"
                  disabled={isSubmitting || isResending}
                  placeholder="nhapemail@example.com"
                  style={{width: '100%', padding: '12px 16px 12px 42px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, outline: 'none', fontSize: 15, color: 'light-dark(#0F172A, var(--ui-text))', boxSizing: 'border-box', transition: 'border-color 0.2s'}}
                  onFocus={e => e.currentTarget.style.borderColor = 'var(--ui-focus)'}
                  onBlur={e => e.currentTarget.style.borderColor = 'var(--ui-border-strong)'}
                />
              </div>
            </div>

            <div>
              <div style={{display: 'flex', flexWrap: 'wrap', gap: '4px 12px', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8}}>
                <label style={{fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))'}} htmlFor="login-password">Mật khẩu</label>
                {import.meta.env.VITE_PREVIEW_MODE !== 'true' && <Link to="/forgot-password" style={{fontSize: 13, fontWeight: '600', color: 'var(--ui-accent-ink)', textDecoration: 'none'}}>Quên mật khẩu?</Link>}
              </div>
              <div style={{position: 'relative'}}>
                <Lock size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                <input
                  id="login-password" type="password"
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{width: '100%', padding: '12px 16px 12px 42px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, outline: 'none', fontSize: 15, color: 'light-dark(#0F172A, var(--ui-text))', boxSizing: 'border-box', transition: 'border-color 0.2s'}}
                  onFocus={e => e.currentTarget.style.borderColor = 'var(--ui-focus)'}
                  onBlur={e => e.currentTarget.style.borderColor = 'var(--ui-border-strong)'}
                />
              </div>
            </div>

            {error && (
              <p role="alert" style={{color: 'light-dark(#EF4444, var(--ui-danger))', fontSize: 14, margin: 0}}>{error}</p>
            )}
            {resendInfo && (
              <p style={{color: 'var(--ui-success)', fontSize: 14, margin: 0}}>{resendInfo}</p>
            )}

            {(needsConfirmation || (initialUrlError && email.trim())) && (
              <button
                type="button"
                onClick={handleResend}
                disabled={isResending || isSubmitting || resendCooldown > 0}
                style={{width: '100%', padding: '10px', background: 'transparent', color: 'light-dark(#00236F, var(--ui-accent-ink))', border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 12, fontSize: 14, fontWeight: '600', cursor: isResending || resendCooldown > 0 ? 'default' : 'pointer', opacity: isResending || resendCooldown > 0 ? 0.6 : 1}}
              >
                {isResending
                  ? 'Đang gửi lại...'
                  : resendCooldown > 0
                    ? `Gửi lại email xác nhận (${resendCooldown}s)`
                    : 'Gửi lại email xác nhận'}
              </button>
            )}

            <button type="submit" disabled={isSubmitting || isResending} style={{width: '100%', marginTop: 8, padding: '14px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: '600', cursor: isSubmitting ? 'default' : 'pointer', opacity: isSubmitting ? 0.7 : 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, transition: 'background 0.2s'}} className="auth-responsive-primary">
              {isSubmitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              <ArrowRight size={18} />
            </button>
          </form>

          {SHOW_DEMO_ACCOUNTS && (
            <div style={{marginTop: 24}}>
              <div style={{display: 'flex', alignItems: 'center', gap: 10, color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4}}>
                <span style={{flex: 1, height: 1, background: 'light-dark(#E2E8F0, var(--ui-raised))'}} />
                Tài khoản test nhanh
                <span style={{flex: 1, height: 1, background: 'light-dark(#E2E8F0, var(--ui-raised))'}} />
              </div>
              {/* minmax(0, 1fr): without it the nowrap email line sets the track's min width and overflows the card. */}
              <div style={{display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, marginTop: 12}}>
                {DEMO_ACCOUNTS.map(account => (
                  <button
                    key={account.email}
                    type="button"
                    onClick={() => loginAsDemo(account)}
                    disabled={isSubmitting}
                    style={{display: 'flex', alignItems: 'center', gap: 12, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '10px 12px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, cursor: isSubmitting ? 'default' : 'pointer', textAlign: 'left', opacity: isSubmitting ? 0.6 : 1}}
                  >
                    <span style={{width: 34, height: 34, flexShrink: 0, borderRadius: '50%', background: 'light-dark(#DBEAFE, var(--ui-hover))', color: 'light-dark(#1D4ED8, var(--ui-accent-ink))', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 700}}>
                      {account.name.split(' ').map(part => part[0]).join('').slice(0, 2)}
                    </span>
                    <span style={{minWidth: 0, flex: 1}}>
                      <span style={{display: 'block', color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 14, fontWeight: 600}}>{account.name}</span>
                      <span style={{display: 'block', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{account.email} · {account.hint}</span>
                    </span>
                    <ArrowRight size={16} color="var(--ui-subtle)" />
                  </button>
                ))}
              </div>
              <p style={{color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12, margin: '8px 0 0', textAlign: 'center'}}>
                Mật khẩu chung: <strong style={{color: 'light-dark(#475569, var(--ui-muted))'}}>{DEMO_PASSWORD}</strong>
              </p>
            </div>
          )}

          <div style={{marginTop: 32, textAlign: 'center'}}>
            <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 14, margin: 0}}>
              {import.meta.env.VITE_PREVIEW_MODE === 'true'
                ? 'Bản nghiệm thu dùng tài khoản hiện có; chức năng đăng ký và đổi mật khẩu đang tạm khóa.'
                : <>Chưa có tài khoản? <Link to="/register" style={{color: 'light-dark(#00236F, var(--ui-accent-ink))', fontWeight: '700', textDecoration: 'none'}}>Đăng ký ngay</Link></>}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
