import { ThemeToggle } from '../components/ui/ThemeToggle';
import './AuthResponsive.css';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, ArrowRight, CheckCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { describeAuthError, readAuthUrlError } from '../lib/authFlow';
import { useAuth } from '../hooks/useAuth';

export function UpdatePasswordPage() {
  const navigate = useNavigate();
  const { isLoggedIn, loading } = useAuth();
  
  const [invalidLink] = useState(() => Boolean(readAuthUrlError()));
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // If Supabase handles the password reset flow, the user will automatically 
  // be logged in via the access token in the URL fragment when arriving at this page.
  // We can double check if they are logged in before allowing them to update the password.

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    if (new TextEncoder().encode(password).length > 72) {
      setError('Mật khẩu quá dài (tối đa 72 byte).');
      return;
    }

    if (password.length < 8) {
      setError('Mật khẩu phải có ít nhất 8 ký tự.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: password
      });

      if (updateError) {
        setError(describeAuthError(updateError));
      } else {
        setSuccess(true);
        // Redirect to login or home after a few seconds
        setTimeout(() => navigate('/'), 3000);
      }
    } catch {
      setError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return <div style={{ minHeight: '100vh', display: 'flex', justifyContent: 'center', alignItems: 'center' }}>Đang tải...</div>;
  }

  // If we require the user to be logged in (which the reset link does by establishing a session)
  // If they are not logged in, maybe the link is invalid or expired.
  if ((invalidLink || !isLoggedIn) && !success) {
    return (
      <div style={{minHeight: '100vh', width: '100%', background: 'light-dark(#F8FAFC, var(--ui-canvas))', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 24}}>
        <div style={{textAlign: 'center', maxWidth: 400}}>
          <h2 style={{color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 24, marginBottom: 16}}>Liên kết không hợp lệ hoặc đã hết hạn</h2>
          <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', marginBottom: 24}}>Vui lòng yêu cầu lại liên kết khôi phục mật khẩu mới.</p>
          <button onClick={() => navigate('/forgot-password')} style={{padding: '12px 24px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 8, cursor: 'pointer'}}>
            Quay lại trang Quên mật khẩu
          </button>
        </div>
      </div>
    );
  }

  return (
    <div role="main" className="auth-responsive-page">
      <ThemeToggle className="ui-auth-appearance" />
      <div className="auth-responsive-card" style={{width: '100%', maxWidth: 420, background: 'light-dark(white, var(--ui-surface))', borderRadius: 24, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)', overflow: 'hidden'}}>
        
        <div className="auth-responsive-content">
          <div style={{textAlign: 'center', marginBottom: 32}}>
            <h1 style={{fontSize: 28, fontWeight: '800', color: 'light-dark(#00236F, var(--ui-accent-ink))', margin: '0 0 8px 0'}}>Tạo mật khẩu mới</h1>
            <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 15, margin: 0}}>Vui lòng nhập mật khẩu mới cho tài khoản của bạn</p>
          </div>

          {success ? (
            <div style={{textAlign: 'center', padding: '24px 0'}}>
              <CheckCircle size={48} color="#059669" style={{marginBottom: 16}} />
              <h2 style={{color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 20, marginBottom: 8}}>Cập nhật thành công!</h2>
              <p style={{color: 'light-dark(#64748B, var(--ui-subtle))'}}>Mật khẩu của bạn đã được thay đổi. Đang chuyển hướng...</p>
            </div>
          ) : (
            <form onSubmit={handleUpdate} style={{display: 'flex', flexDirection: 'column', gap: 20}}>
              <div>
                <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="update-password">Mật khẩu mới</label>
                <div style={{position: 'relative'}}>
                  <Lock size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                  <input
                    id="update-password" type="password"
                    autoComplete="new-password"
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

              <div>
                <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="update-confirm-password">Xác nhận mật khẩu</label>
                <div style={{position: 'relative'}}>
                  <Lock size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                  <input
                    id="update-confirm-password" type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    style={{width: '100%', padding: '12px 16px 12px 42px', background: 'light-dark(#F8FAFC, var(--ui-canvas))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 12, outline: 'none', fontSize: 15, color: 'light-dark(#0F172A, var(--ui-text))', boxSizing: 'border-box', transition: 'border-color 0.2s'}}
                    onFocus={e => e.currentTarget.style.borderColor = 'var(--ui-focus)'}
                    onBlur={e => e.currentTarget.style.borderColor = 'var(--ui-border-strong)'}
                  />
                </div>
              </div>

              {error && (
                <p style={{color: 'light-dark(#EF4444, var(--ui-danger))', fontSize: 14, margin: 0}}>{error}</p>
              )}

              <button type="submit" disabled={isSubmitting} style={{width: '100%', marginTop: 8, padding: '14px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: '600', cursor: isSubmitting ? 'default' : 'pointer', opacity: isSubmitting ? 0.7 : 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, transition: 'background 0.2s'}} className="auth-responsive-primary">
                {isSubmitting ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
                <ArrowRight size={18} />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
