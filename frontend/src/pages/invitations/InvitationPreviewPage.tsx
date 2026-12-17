/**
 * InvitationPreviewPage — Trang xem trước lời mời từ link email hoặc mã nhập tay.
 *
 * Route: /invitations/:secret (public -- không yêu cầu đăng nhập để xem trước;
 * Accept/Decline yêu cầu đăng nhập, được backend enforce lại độc lập).
 */

import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Loader2, Mail, Ticket } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ApiError } from '../../lib/apiClient';
import { resolveInvitation, redeemInvitation, declineInvitation } from '../../lib/invitation.api';
import { targetRoute, TARGET_TYPE_LABEL } from '../../lib/invitationNavigation';
import type { InvitationPreview } from '../../lib/invitation.types';

export function InvitationPreviewPage() {
  const { secret } = useParams<{ secret: string }>();
  const navigate = useNavigate();
  const { isLoggedIn, loading: authLoading } = useAuth();

  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    if (!secret) return;
    setLoading(true);
    resolveInvitation(secret)
      .then(setPreview)
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'Không thể tải lời mời này.'))
      .finally(() => setLoading(false));
  }, [secret]);

  async function handleAccept() {
    if (!secret || accepting) return;
    setAccepting(true);
    setActionError(null);
    try {
      const result = await redeemInvitation(secret);
      if (result.outcome === 'group_membership_required') {
        setActionError(
          `Bạn cần tham gia nhóm "${result.target.group_name}" trước khi có thể vào đây.`
        );
        return;
      }
      navigate(targetRoute(result.target));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Không thể chấp nhận lời mời này.');
    } finally {
      setAccepting(false);
    }
  }

  async function handleDecline() {
    if (!preview || declining) return;
    setDeclining(true);
    setActionError(null);
    try {
      await declineInvitation(preview.id);
      setDeclined(true);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Không thể từ chối lời mời này.');
    } finally {
      setDeclining(false);
    }
  }

  if (loading || authLoading) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'light-dark(#64748B, var(--ui-subtle))' }}>
        <Loader2 className="animate-spin" size={20} style={{ marginRight: 8 }} /> Đang tải lời mời...
      </div>
    );
  }

  if (loadError || !preview) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <div style={{ color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 15 }}>{loadError ?? 'Lời mời không tồn tại hoặc đã hết hạn.'}</div>
        <Link to="/groups" style={{ color: 'light-dark(#00236F, var(--ui-accent-ink))', fontSize: 14, fontWeight: 600 }}>Về danh sách nhóm học</Link>
      </div>
    );
  }

  if (declined) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <div style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 15 }}>Bạn đã từ chối lời mời này.</div>
        <Link to="/groups" style={{ color: 'light-dark(#00236F, var(--ui-accent-ink))', fontSize: 14, fontWeight: 600 }}>Về danh sách nhóm học</Link>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 420, background: 'light-dark(white, var(--ui-surface))', borderRadius: 16, padding: 32, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)', display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center', textAlign: 'center' }}>
        {preview.method === 'email' ? <Mail size={32} color="#00236F" /> : <Ticket size={32} color="#00236F" />}
        <div style={{ color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 13 }}>{preview.inviter_name} đã mời bạn tham gia</div>
        <div style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 20, fontWeight: 700 }}>{preview.target.name}</div>
        <div style={{ color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 13 }}>{TARGET_TYPE_LABEL[preview.target.type]}</div>
        {preview.target.type !== 'group' && (
          <div style={{ color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12 }}>Thuộc nhóm: {preview.target.group_name}</div>
        )}
        {preview.expires_at && (
          <div style={{ color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12 }}>
            Hết hạn lúc {new Date(preview.expires_at).toLocaleString()}
          </div>
        )}

        {actionError && (
          <div style={{ width: '100%', background: 'light-dark(#FEF2F2, var(--ui-danger-soft))', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, padding: 12, color: 'light-dark(#B91C1C, var(--ui-danger))', fontSize: 13, boxSizing: 'border-box' }}>
            {actionError}
          </div>
        )}

        {!isLoggedIn ? (
          <button
            onClick={() => navigate('/login')}
            style={{ width: '100%', padding: '12px', background: 'var(--ui-accent)', color: 'var(--ui-accent-text)', border: 'none', borderRadius: 8, fontWeight: 600, cursor: 'pointer' }}
          >
            Đăng nhập để tham gia
          </button>
        ) : (
          <div style={{ display: 'flex', gap: 12, width: '100%' }}>
            {preview.method === 'email' && (
              <button
                onClick={handleDecline}
                disabled={declining || accepting}
                style={{ flex: 1, padding: '12px', background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#64748B, var(--ui-subtle))', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 8, fontWeight: 600, cursor: declining ? 'not-allowed' : 'pointer' }}
              >
                {declining ? 'Đang từ chối...' : 'Từ chối'}
              </button>
            )}
            <button
              onClick={handleAccept}
              disabled={accepting || declining}
              style={{ flex: 1, padding: '12px', background: (accepting) ? 'var(--ui-raised)' : 'var(--ui-accent)', color: (accepting) ? 'var(--ui-muted)' : 'var(--ui-accent-text)', border: 'none', borderRadius: 8, fontWeight: 600, cursor: accepting ? 'not-allowed' : 'pointer' }}
            >
              {accepting ? 'Đang tham gia...' : 'Tham gia'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
