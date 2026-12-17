import { ThemeToggle } from '../components/ui/ThemeToggle';
import './AuthResponsive.css';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, ArrowRight, ArrowLeft } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { describeAuthError, normalizeAuthEmail } from '../lib/authFlow';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizeAuthEmail(email), {
        redirectTo: `${window.location.origin}/update-password`,
      });

      if (resetError) {
        setError(describeAuthError(resetError));
      } else {
        setSuccess(true);
      }
    } catch {
      setError('Không thể kết nối đến máy chủ. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div role="main" className="auth-responsive-page">
      <ThemeToggle className="ui-auth-appearance" />
      <div className="auth-responsive-card" style={{width: '100%', maxWidth: 420, background: 'light-dark(white, var(--ui-surface))', borderRadius: 24, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)', overflow: 'hidden'}}>
        
        <div className="auth-responsive-content">
          <div style={{textAlign: 'center', marginBottom: 32}}>
            <h1 style={{fontSize: 28, fontWeight: '800', color: 'light-dark(#00236F, var(--ui-accent-ink))', margin: '0 0 8px 0'}}>Quên mật khẩu</h1>
            <p style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 15, margin: 0}}>Nhập email của bạn để nhận liên kết khôi phục</p>
          </div>

          {success ? (
            <div style={{textAlign: 'center', padding: '24px 0'}}>
              <div style={{background: 'light-dark(#ECFDF5, var(--ui-success-soft))', color: 'light-dark(#059669, var(--ui-success))', padding: '16px', borderRadius: '12px', marginBottom: '24px'}}>
                <p style={{margin: 0, fontWeight: '500'}}>Đã tiếp nhận yêu cầu khôi phục.</p>
                <p style={{margin: '8px 0 0 0', fontSize: '14px'}}>Nếu email đã được đăng ký, bạn sẽ nhận được liên kết đặt lại mật khẩu. Vui lòng kiểm tra hộp thư đến và thư rác.</p>
              </div>
              <Link to="/login" style={{display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'light-dark(#00236F, var(--ui-accent-ink))', fontWeight: '600', textDecoration: 'none'}}>
                <ArrowLeft size={18} />
                Quay lại đăng nhập
              </Link>
            </div>
          ) : (
            <form onSubmit={handleReset} style={{display: 'flex', flexDirection: 'column', gap: 20}}>
              <div>
                <label style={{display: 'block', fontSize: 14, fontWeight: '600', color: 'light-dark(#334155, var(--ui-muted))', marginBottom: 8}} htmlFor="forgot-email">Email</label>
                <div style={{position: 'relative'}}>
                  <Mail size={18} color="var(--ui-subtle)" style={{position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)'}} />
                  <input
                    id="forgot-email" type="email"
                    autoComplete="email"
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

              {error && (
                <p style={{color: 'light-dark(#EF4444, var(--ui-danger))', fontSize: 14, margin: 0}}>{error}</p>
              )}

              <button type="submit" disabled={isSubmitting} style={{width: '100%', marginTop: 8, padding: '14px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: '600', cursor: isSubmitting ? 'default' : 'pointer', opacity: isSubmitting ? 0.7 : 1, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, transition: 'background 0.2s'}} className="auth-responsive-primary">
                {isSubmitting ? 'Đang gửi...' : 'Gửi liên kết khôi phục'}
                <ArrowRight size={18} />
              </button>
            </form>
          )}

          {!success && (
            <div style={{marginTop: 32, textAlign: 'center'}}>
              <Link to="/login" style={{color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 14, fontWeight: '600', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6}}>
                <ArrowLeft size={16} />
                Quay lại đăng nhập
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
