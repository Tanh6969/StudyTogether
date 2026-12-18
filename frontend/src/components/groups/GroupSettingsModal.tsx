import { FramedAvatar } from '../ui/FramedAvatar';
import { getAvatarColor, getAvatarInitials } from '../../utils/avatarUtils';
import '../ui/responsive-dialog.css';
import { useRef, useState } from 'react';
import { DialogSurface } from '../ui/Modal';
import {
  Check,
  Globe,
  ImageIcon,
  Lock,
  Settings,
  Shield,
  ShieldOff,
  Trash2,
  Upload,
  UsersRound,
  X,
} from 'lucide-react';
import { ApiError } from '../../lib/apiClient';
import { removeGroupBackground, updateGroup, uploadGroupBackground } from '../../lib/group.api';
import type { Group, GroupMember } from '../../lib/group.types';
import { getDisplayName } from '../../utils/userDisplay';

export interface GroupSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: Group;
  onUpdated: (updated: Group) => void;
  members: GroupMember[];
  /** Group details are owner-only; moderators can change only the background image. */
  isOwner: boolean;
  pendingMemberId: string | null;
  memberActionError: string | null;
  onPromote: (member: GroupMember) => void;
  onDemote: (member: GroupMember) => void;
  onRemove: (member: GroupMember) => void;
}

type SettingsTab = 'overview' | 'members' | 'appearance';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Settings }> = [
  { id: 'overview', label: 'Tổng quan', icon: Settings },
  { id: 'members', label: 'Thành viên & vai trò', icon: UsersRound },
  { id: 'appearance', label: 'Giao diện', icon: ImageIcon },
];

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return 'Đã có lỗi xảy ra. Vui lòng thử lại.';
}

export function GroupSettingsModal(props: GroupSettingsModalProps) {
  // A settings session belongs to an open dialog and stable group ID, not a fetched object.
  if (!props.isOpen) return null;
  return <GroupSettingsSession key={props.group.id} {...props} />;
}

function GroupSettingsSession({
  onClose,
  group,
  onUpdated,
  members,
  isOwner,
  pendingMemberId,
  memberActionError,
  onPromote,
  onDemote,
  onRemove,
}: GroupSettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('overview');
  // Only edited fields override live data; a background update cannot erase a draft
  // or make untouched fields stale when it is later submitted.
  const [draft, setDraft] = useState<{ name?: string; description?: string; isPublic?: boolean }>({});
  const name = draft.name ?? group.name;
  const description = draft.description ?? group.description ?? '';
  const isPublic = draft.isPublic ?? group.is_public;
  const setName = (value: string) => { setDraft(prev => ({ ...prev, name: value })); setSuccess(false); };
  const setDescription = (value: string) => { setDraft(prev => ({ ...prev, description: value })); setSuccess(false); };
  const setIsPublic = (value: boolean) => { setDraft(prev => ({ ...prev, isPublic: value })); setSuccess(false); };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const [backgroundError, setBackgroundError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeMembers = members.filter((member) => member.status === 'active');
  const trimmedName = name.trim();
  const busy = saving || backgroundBusy || pendingMemberId !== null;

  const handleSave = async () => {
    if (saving) return;
    if (!trimmedName) {
      setError('Tên nhóm không được để trống');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      const updated = await updateGroup(group.id, {
        name: trimmedName,
        description: description.trim() || null,
        is_public: isPublic,
      });
      onUpdated(updated);
      setDraft({});
      setSuccess(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleBackgroundFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackgroundBusy(true);
    setBackgroundError(null);
    try {
      const updated = await uploadGroupBackground(group.id, file);
      onUpdated(updated);
    } catch (err) {
      setBackgroundError(errorMessage(err));
    } finally {
      setBackgroundBusy(false);
    }
  };

  const handleRemoveBackground = async () => {
    if (backgroundBusy) return;
    setBackgroundBusy(true);
    setBackgroundError(null);
    try {
      const updated = await removeGroupBackground(group.id);
      onUpdated(updated);
    } catch (err) {
      setBackgroundError(errorMessage(err));
    } finally {
      setBackgroundBusy(false);
    }
  };

  const visibilityButtonStyle = (active: boolean): React.CSSProperties => ({
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: '11px 14px',
    borderRadius: 8,
    border: `1px solid ${active ? '#4F46E5' : '#E2E8F0'}`,
    background: active ?'light-dark(#EEF2FF, var(--ui-accent-soft))' : 'light-dark(white, var(--ui-surface))',
    color: active ?'#4338CA' : 'light-dark(#64748B, var(--ui-subtle))',
    fontWeight: 600,
    fontSize: 13,
    cursor: saving || !isOwner ? 'not-allowed' : 'pointer',
  });

  const sectionTitle = (title: string, subtitle: string) => (
    <div style={{ marginBottom: 24 }}>
      <h3 style={{ margin: 0, color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 20, fontWeight: 700 }}>{title}</h3>
      <p style={{ margin: '7px 0 0', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 13, lineHeight: 1.55 }}>{subtitle}</p>
    </div>
  );

  return (
    <DialogSurface onClose={onClose} dismissible={!busy} labelledBy="group-settings-title" className="group-settings-dialog" style={{ width: 'min(960px, 96vw)', height: 'min(700px, 92vh)', display: 'flex', overflow: 'hidden', borderRadius: 14 }}>        <nav
          className="group-settings-nav" aria-label="Danh mục cài đặt nhóm"
          style={{
            width: 232,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            padding: '24px 14px',
            background: 'light-dark(#F8FAFC, var(--ui-canvas))',
            borderRight: '1px solid light-dark(#E2E8F0, var(--ui-border))',
          }}
        >
          <div style={{ padding: '0 10px 24px' }}>
            <div style={{ color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 10, fontWeight: 800, letterSpacing: 1.1 }}>CÀI ĐẶT NHÓM</div>
            <div style={{ marginTop: 7, color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 16, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{group.name}</div>
          </div>
          <div role="tablist" className="group-settings-tabs" style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {TABS.map(({ id, label, icon: Icon }) => {
              const selected = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`group-settings-tab-${id}`}
                  aria-selected={selected}
                  aria-controls="group-settings-panel"
                  onClick={() => setActiveTab(id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '11px 12px',
                    border: 0,
                    borderRadius: 8,
                    background: selected ?'light-dark(#E0E7FF, var(--ui-violet-soft))' : 'transparent',
                    color: selected ?'light-dark(#3730A3, var(--ui-violet))' : 'light-dark(#475569, var(--ui-muted))',
                    fontSize: 13,
                    fontWeight: selected ? 700 : 550,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={16} /> {label}
                </button>
              );
            })}
          </div>
          <div className="group-settings-nav-foot" style={{ marginTop: 'auto', padding: '14px 10px 0', color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 11, lineHeight: 1.5 }}>
            Quyền truy cập được áp dụng theo vai trò của từng thành viên.
          </div>
        </nav>

        <div className="group-settings-main" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <header className="group-settings-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '20px 28px', borderBottom: '1px solid light-dark(#E2E8F0, var(--ui-border))' }}>
            <div>
              <h2 id="group-settings-title" style={{ margin: 0, color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 18, fontWeight: 700 }}>Cài đặt nhóm học</h2>
              <div style={{ marginTop: 4, color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12 }}>{TABS.find((tab) => tab.id === activeTab)?.label}</div>
            </div>
            <button type="button" onClick={onClose} disabled={busy} aria-label="Đóng cài đặt" style={{ display: 'flex', padding: 8, border: 0, borderRadius: 7, background: 'transparent', color: 'light-dark(#64748B, var(--ui-subtle))', cursor: busy ? 'not-allowed' : 'pointer' }}>
              <X size={20} />
            </button>
          </header>

          <div
            id="group-settings-panel" className="group-settings-panel"
            role="tabpanel"
            aria-labelledby={`group-settings-tab-${activeTab}`}
            style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '28px 34px' }}
          >
            {activeTab === 'overview' && (
              <div style={{ maxWidth: 640 }}>
                {sectionTitle('Tổng quan nhóm', 'Quản lý thông tin cơ bản và khả năng tìm thấy nhóm của bạn.')}
                {!isOwner && (
                  <div style={{ marginBottom: 18, padding: '11px 13px', borderRadius: 8, background: 'light-dark(#F8FAFC, var(--ui-canvas))', color: 'light-dark(#64748B, var(--ui-subtle))', fontSize: 12 }}>
                    Chỉ trưởng nhóm mới có thể chỉnh sửa thông tin và chế độ hiển thị.
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 20 }}>
                  <label htmlFor="group-settings-name" style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 13, fontWeight: 650 }}>Tên nhóm *</label>
                  <input
                    id="group-settings-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={saving || !isOwner}
                    maxLength={100}
                    style={{ padding: '11px 12px', border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 8, fontSize: 14, outline: 'none' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 22 }}>
                  <label htmlFor="group-settings-description" style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 13, fontWeight: 650 }}>Mô tả</label>
                  <textarea
                    id="group-settings-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={saving || !isOwner}
                    placeholder="Mô tả ngắn về nhóm học (không bắt buộc)"
                    style={{ padding: '11px 12px', border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 8, fontSize: 14, outline: 'none', resize: 'vertical', minHeight: 100, fontFamily: 'inherit' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 13, fontWeight: 650 }}>Chế độ hiển thị</div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button type="button" onClick={() => isOwner && !saving && setIsPublic(true)} disabled={saving || !isOwner} style={visibilityButtonStyle(isPublic)}>
                      <Globe size={16} /> Công khai
                    </button>
                    <button type="button" onClick={() => isOwner && !saving && setIsPublic(false)} disabled={saving || !isOwner} style={visibilityButtonStyle(!isPublic)}>
                      <Lock size={16} /> Riêng tư
                    </button>
                  </div>
                  <div style={{ color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12, lineHeight: 1.5 }}>
                    {isPublic ? 'Nhóm công khai có thể được tìm thấy và xem thông tin cơ bản.' : 'Nhóm riêng tư không xuất hiện trong danh sách khám phá.'}
                  </div>
                </div>
                {error && <div role="alert" style={{ marginTop: 18, color: 'light-dark(#DC2626, var(--ui-danger))', fontSize: 13 }}>{error}</div>}
                {success && !error && <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 18, color: '#16A34A', fontSize: 13 }}><Check size={15} /> Đã lưu thay đổi</div>}
              </div>
            )}

            {activeTab === 'members' && (
              <div style={{ maxWidth: 700 }}>
                {sectionTitle('Thành viên & vai trò', 'Chọn những thành viên đáng tin cậy để hỗ trợ điều hành nhóm.')}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, marginBottom: 18, borderRadius: 9, background: 'light-dark(#F5F3FF, var(--ui-violet-soft))', color: 'light-dark(#5B21B6, var(--ui-violet))', fontSize: 12, lineHeight: 1.55 }}>
                  <Shield size={18} style={{ flexShrink: 0 }} />
                  <span><b>Điều hành viên</b> có thể mời thành viên, quản lý kênh và phòng học, và thay hình nền. Chỉ trưởng nhóm được thay đổi vai trò hoặc xóa thành viên.</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {activeMembers.map((member) => {
                    const isPending = pendingMemberId === member.id;
                    const displayName = getDisplayName(member.user);
                    return (
                      <div key={member.id} className="group-settings-member" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: '11px 12px', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 9 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
                          <FramedAvatar userId={member.user_id} size={38} initials={getAvatarInitials(displayName)} color={getAvatarColor(displayName)}
                            avatarUrl={member.user.avatar_url} frame={member.user.avatar_frame} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 13, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</div>
                            <div style={{ marginTop: 3, color: member.role === 'moderator' ? '#6D28D9' : '#64748B', fontSize: 11 }}>
                              {member.role === 'owner' ? 'Trưởng nhóm' : member.role === 'moderator' ? 'Điều hành viên' : 'Thành viên'}
                            </div>
                          </div>
                        </div>
                        {isOwner && member.role !== 'owner' && member.user_id !== group.owner_id && (
                          <div className="group-settings-member-actions">
                          <button
                            type="button"
                            onClick={() => member.role === 'moderator' ? onDemote(member) : onPromote(member)}
                            disabled={isPending || pendingMemberId !== null}
                            title={member.role === 'moderator' ? 'Hạ xuống thành viên' : 'Cấp quyền điều hành viên'}
                            style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, padding: '8px 10px', border: '1px solid light-dark(#DDD6FE, var(--ui-violet))', borderRadius: 7, background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#6D28D9, var(--ui-violet))', fontSize: 12, fontWeight: 650, cursor: pendingMemberId !== null ? 'not-allowed' : 'pointer', opacity: isPending ? 0.6 : 1 }}
                          >
                            {member.role === 'moderator' ? <ShieldOff size={14} /> : <Shield size={14} />}
                            {member.role === 'moderator' ? 'Thu hồi quyền' : 'Cấp quyền'}
                          </button>
                          <button type="button" className="group-settings-kick" title="Xóa khỏi nhóm"
                            aria-label={'Xóa ' + displayName + ' khỏi nhóm'} disabled={busy} onClick={() => onRemove(member)}>
                            <Trash2 size={14} aria-hidden="true" /> Xóa khỏi nhóm
                          </button>
                          {isPending && <span className="group-settings-member-pending" role="status">Đang xử lý…</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {activeMembers.length === 0 && <div style={{ padding: 20, border: '1px dashed light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 9, color: 'light-dark(#94A3B8, var(--ui-subtle))', textAlign: 'center', fontSize: 13 }}>Chưa có thành viên trong nhóm.</div>}
                </div>
                {!isOwner && <div style={{ marginTop: 14, color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12 }}>Chỉ trưởng nhóm mới có thể cấp hoặc thu hồi quyền moderator.</div>}
                {memberActionError && <div role="alert" style={{ marginTop: 14, color: 'light-dark(#DC2626, var(--ui-danger))', fontSize: 13 }}>{memberActionError}</div>}
              </div>
            )}

            {activeTab === 'appearance' && (
              <div style={{ maxWidth: 640 }}>
                {sectionTitle('Giao diện nhóm', 'Tùy chỉnh hình nền để nhóm học có dấu ấn riêng.')}
                <div style={{ marginBottom: 9, color: 'light-dark(#0F172A, var(--ui-text))', fontSize: 13, fontWeight: 650 }}>Hình nền nhóm</div>
                <div style={{ height: 220, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid light-dark(#E2E8F0, var(--ui-border))', borderRadius: 10, background: group.background_url ?'light-dark(#E2E8F0, var(--ui-raised))' : 'light-dark(#F1F5F9, var(--ui-raised))' }}>
                  {group.background_url ? <img src={group.background_url} alt="Hình nền nhóm" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <ImageIcon size={34} color="#94A3B8" />}
                </div>
                <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={handleBackgroundFileChange} style={{ display: 'none' }} />
                <div style={{ display: 'flex', gap: 9, marginTop: 12 }}>
                  <button type="button" onClick={() => fileInputRef.current?.click()} disabled={backgroundBusy} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: '9px 13px', border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 8, background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#334155, var(--ui-muted))', fontWeight: 650, fontSize: 12, cursor: backgroundBusy ? 'not-allowed' : 'pointer' }}>
                    <Upload size={15} /> {backgroundBusy ? 'Đang tải lên...' : 'Tải ảnh lên'}
                  </button>
                  {group.background_url && (
                    <button type="button" onClick={handleRemoveBackground} disabled={backgroundBusy} style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '9px 13px', border: '1px solid light-dark(#FECACA, var(--ui-danger))', borderRadius: 8, background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#DC2626, var(--ui-danger))', fontWeight: 650, fontSize: 12, cursor: backgroundBusy ? 'not-allowed' : 'pointer' }}>
                      <Trash2 size={15} /> Xóa hình nền
                    </button>
                  )}
                </div>
                <div style={{ marginTop: 10, color: 'light-dark(#94A3B8, var(--ui-subtle))', fontSize: 12, lineHeight: 1.5 }}>
                  Trưởng nhóm và điều hành viên được thay đổi hình nền. Hỗ trợ JPEG, PNG, WebP hoặc GIF, tối đa 5 MB.
                </div>
                {backgroundError && <div role="alert" style={{ marginTop: 12, color: 'light-dark(#DC2626, var(--ui-danger))', fontSize: 13 }}>{backgroundError}</div>}
              </div>
            )}
          </div>

          <footer style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, padding: '14px 28px', borderTop: '1px solid light-dark(#E2E8F0, var(--ui-border))', background: 'light-dark(#F8FAFC, var(--ui-canvas))' }}>
            <button type="button" onClick={onClose} disabled={busy} style={{ padding: '9px 14px', border: '1px solid light-dark(#CBD5E1, var(--ui-border-strong))', borderRadius: 8, background: 'light-dark(white, var(--ui-surface))', color: 'light-dark(#475569, var(--ui-muted))', fontSize: 13, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer' }}>
              Đóng
            </button>
            {activeTab === 'overview' && isOwner && (
              <button type="button" onClick={handleSave} disabled={saving || !trimmedName} style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '9px 15px', border: 0, borderRadius: 8, background: saving || !trimmedName ?'#94A3B8' : '#4F46E5', color: 'white', fontSize: 13, fontWeight: 650, cursor: saving || !trimmedName ? 'not-allowed' : 'pointer' }}>
                {saving ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            )}
          </footer>
        </div>
    </DialogSurface>
  );
}
