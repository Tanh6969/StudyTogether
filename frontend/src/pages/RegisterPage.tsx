import { ThemeToggle } from '../components/ui/ThemeToggle';
import './AuthResponsive.css';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, User, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { describeAuthError, getEmailConfirmationRedirect, normalizeAuthEmail, resendSignupConfirmation, validateRegistration, isDuplicateSignup } from '../lib/authFlow';
import { useResendCooldown } from '../hooks/useResendCooldown';

export function RegisterPage() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const busy = useRef(false);
  const { cooldown, start: startCooldown } = useResendCooldown();
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy.current || pendingEmail) return;
    setError(null);
    setInfo(null);
    const name = fullName.trim();
    const address = normalizeAuthEmail(email);
    const validation = validateRegistration(name, address, password, confirmPassword);
    if (validation) { setError(validation); return; }
    busy.current = true;
    setIsSubmitting(true);
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: address,
        password,
        options: { data: { full_name: name }, emailRedirectTo: getEmailConfirmationRedirect() },
      });
      if (signUpError) { setError(describeAuthError(signUpError)); return; }
      if (data.session) { navigate('/', { replace: true }); return; }
      if (isDuplicateSignup(data.user)) {
        setError('Email này đã được đăng ký. Vui lòng đăng nhập hoặc khôi phục mật khẩu.');
        return;
      }
      if (!data.user) { setError('Chưa thể hoàn tất đăng ký. Vui lòng thử lại.'); return; }
      setPendingEmail(address);
      setPassword('');
      setConfirmPassword('');
      startCooldown();
      setInfo('Vui lòng kiểm tra hộp thư đến và thư rác, sau đó mở liên kết xác nhận để kích hoạt tài khoản.');
    } catch {
      setError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
    } finally {
      busy.current = false;
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingEmail || busy.current || cooldown > 0) return;
    busy.current = true;
    setIsResending(true);
    setError(null);
    setInfo(null);
    try {
      const { error: resendError } = await resendSignupConfirmation(pendingEmail);
      if (resendError) { setError(describeAuthError(resendError)); return; }
      setInfo('Yêu cầu gửi lại đã được tiếp nhận. Vui lòng kiểm tra hộp thư đến và thư rác.');
      startCooldown();
    } catch {
      setError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
    } finally {
      busy.current = false;
      setIsResending(false);
    }
  };

  return (
    <div role="main" className="auth-responsive-page">
      <ThemeToggle className="ui-auth-appearance" />
      <div className="auth-responsive-card" style={{width: '100%', maxWidth: 420, background: 'light-dark(white, var(--ui-surface))', borderRadius: 24, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)', overflow: 'hidden'}}>
        
        <div className="auth-responsive-content">
          <div style={{textAlign: 'center', marginBottom: 32}}>
            <h1 style={{fontSize: 28, fontWeight: '800', color: 'light-dark(#00236F, var(--ui-accent-ink))', margin: '0 0 8px 0'}}>Tạo tài khoản</h1>
            <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 15, margin: 0}}>Tham gia cộng đồng học tập trực tuyến</p>
          </div>

          {pendingEmail ? (
            <section aria-label="Xác nhận email" style={{display: 'grid', gap: 16}}>
              <h2 style={{fontSize: 20, margin: 0, color: 'light-dark(#00236F, var(--ui-accent-ink))'}}>Xác nhận email của bạn</h2>
              <p style={{overflowWrap: 'anywhere', margin: 0}}>Email: <strong>{pendingEmail}</strong></p>
              {info && <p role="status" style={{color: 'light-dark(#15803D, var(--ui-success))', margin: 0}}>{info}</p>}
              {error && <p role="alert" style={{color: 'light-dark(#B91C1C, var(--ui-danger))', margin: 0}}>{error}</p>}
              <button type="button" disabled={isResending || cooldown > 0} onClick={handleResend} style={{padding: 12, border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 12, color: 'light-dark(#00236F, var(--ui-accent-ink))', background: 'light-dark(#F8FAFC, var(--ui-canvas))', fontWeight: 600}}>
                {isResending ? 'Đang gửi...' : cooldown > 0 ? `Gửi lại email xác nhận (${cooldown}s)` : 'Gửi lại email xác nhận'}
              </button>
              <button type="button" disabled={isResending} onClick={() => { setPendingEmail(null); setInfo(null); setError(null); }} style={{padding: 12, color: 'light-dark(#00236F, var(--ui-accent-ink))', borderRadius: 12, border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', background: 'light-dark(white, var(--ui-surface))'}}>Dùng email khác</button>
              <Link to="/login">Đã xác nhận? Đăng nhập</Link>
            </section>
          ) : <form onSubmit={handleRegister} style={{display: 'flex', flexDirection: 'column', gap: 20}}>
            <div>
              <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="register-name">Họ và tên</label>
              <div style={{position: 'relative'}}>
                <User size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                <input
                  id="register-name"
                  autoComplete="name"
                  type="text"
                  maxLength={120}
                  disabled={isSubmitting}
                  required
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  style={{width: '100%', padding: '12px 16px 12px 42px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, outline: 'none', fontSize: 15, color: 'light-dark(#0F172A, var(--ui-text))', boxSizing: 'border-box', transition: 'border-color 0.2s'}}
                  onFocus={e => e.currentTarget.style.borderColor = 'var(--ui-focus)'}
                  onBlur={e => e.currentTarget.style.borderColor = 'var(--ui-border-strong)'}
                />
              </div>
            </div>

            <div>
              <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="register-email">Email</label>
              <div style={{position: 'relative'}}>
                <Mail size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                <input
                  id="register-email"
                  autoComplete="email"
                  type="email"
                  maxLength={254}
                  disabled={isSubmitting}
                  required
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="nhapemail@example.com"
                  style={{width: '100%', padding: '12px 16px 12px 42px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, outline: 'none', fontSize: 15, color: 'light-dark(#0F172A, var(--ui-text))', boxSizing: 'border-box', transition: 'border-color 0.2s'}}
                  onFocus={e => e.currentTarget.style.borderColor = 'var(--ui-focus)'}
                  onBlur={e => e.currentTarget.style.borderColor = 'var(--ui-border-strong)'}
                />
              </div>
            </div>

            <div>
              <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="register-password">Mật khẩu</label>
              <div style={{position: 'relative'}}>
                <Lock size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                <input
                  id="register-password"
                  autoComplete="new-password"
                  type="password"
                  required
                  disabled={isSubmitting}
                  minLength={8}
                  maxLength={72}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="••••••••"
                  style={{width: '100%', padding: '12px 16px 12px 42px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, outline: 'none', fontSize: 15, color: 'light-dark(#0F172A, var(--ui-text))', boxSizing: 'border-box', transition: 'border-color 0.2s'}}
                  onFocus={e => e.currentTarget.style.borderColor = 'var(--ui-focus)'}
                  onBlur={e => e.currentTarget.style.borderColor = 'var(--ui-border-strong)'}
                />
              </div>
            </div>

            <div>
              <label htmlFor="register-confirm" style={{display: 'block', fontSize: 14, fontWeight: 600, color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}}>Xác nhận mật khẩu</label>
              <input id="register-confirm" autoComplete="new-password" type="password" required disabled={isSubmitting} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} style={{width: '100%', padding: 12, background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, boxSizing: 'border-box'}} />
              <p style={{fontSize: 12, color: 'light-dark(#64748B, var(--ui-subtle))', margin: '8px 0 0'}}>Mật khẩu từ 8 ký tự trở lên.</p>
            </div>
            {error && (
              <div role="alert" style={{color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 14}}>{error}{error.startsWith('Email này đã được đăng ký') && <div style={{display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8}}><Link to="/login">Đăng nhập</Link><Link to="/forgot-password">Quên mật khẩu?</Link></div>}</div>
            )}
            {info && (
              <p style={{color: 'var(--ui-success)', fontSize: 14, margin: 0}}>{info}</p>
            )}

            <button type="submit" disabled={isSubmitting} style={{width: '100%', marginTop: 8, padding: '14px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: '600', cursor: isSubmitting ? 'default' : 'pointer', opacity: isSubmitting ? 0.7 : 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, transition: 'background 0.2s'}} className="auth-responsive-primary">
              {isSubmitting ? 'Đang đăng ký...' : 'Đăng ký tài khoản'}
              <ArrowRight size={18} />
            </button>
          </form>}

          <div style={{marginTop: 32, textAlign: 'center'}}>
            <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 14, margin: 0}}>
              Đã có tài khoản? <Link to="/login" style={{color: 'light-dark(#00236F, var(--ui-accent-ink))', fontWeight: '700', textDecoration: 'none'}}>Đăng nhập ngay</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
