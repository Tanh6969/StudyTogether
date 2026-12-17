import { useState, useRef, useEffect, useCallback } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, BookOpen, CalendarDays, Clock3, Compass, Flame, Plus, Search, Ticket, Users, X } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { getGroups, getMyGroups, createGroup, joinGroup, getMemberCounts, getMyMemberships } from '../../lib/group.api';
import { ApiError } from '../../lib/apiClient';
import { useLiveCollectionRefresh } from '../../hooks/useLiveCollectionRefresh';
import type { Group, GroupMember, GroupMemberRole, MemberStatus } from '../../lib/group.types';
import { getAvatarInitials, getAvatarColor } from '../../utils/avatarUtils';
import { groupPath, lastGroupId } from '../../lib/workspaceNavigation';
import './StudyGroups.css';
import { DialogSurface } from '../../components/ui/Modal';
import { StudySelect } from '../../components/ui/StudySelect';
import { JoinByCodeModal } from '../../components/invitations/JoinByCodeModal';
import { RestrictionBanner } from '../../components/ui/RestrictionBanner';

interface GroupWithMembership {
    group: Group;
    activeMembersCount: number;
    isMember: boolean;
    membershipStatus: MemberStatus | null;
    role: GroupMemberRole | null;
}

function roleLabel(role: GroupMemberRole | null): string {
    if (role === 'owner') return 'Trưởng nhóm';
    if (role === 'moderator') return 'Điều hành viên';
    return 'Thành viên';
}

const MY_GROUP_STEP = 5;
const DISCOVERY_STEP = 6;

function GroupBadge({ group }: { group: Group }) {
    const art = group.background_url || group.avatar_url;
    return (
        <div className="group-directory__mark" aria-hidden="true" style={{ '--group-color': getAvatarColor(group.id) } as CSSProperties}>
            {art ? <img src={art} alt="" loading="lazy" /> : <span>{getAvatarInitials(group.name)}</span>}
        </div>
    );
}

const groupDateFormat = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
});
const groupCreatedAtFormat = new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short',
});

const currentStreak = (group: Group) => group.streak?.current_streak ?? 0;

function GroupFacts({ item }: { item: GroupWithMembership }) {
    const streak = currentStreak(item.group);
    // This is the original server timestamp, not the membership or edit date.
    const createdAt = new Date(item.group.created_at);
    const hasCreationDate = Boolean(item.group.created_at) && Number.isFinite(createdAt.getTime());
    return <span className="group-directory__facts">
        <span><Users size={14} aria-hidden="true" /> {item.activeMembersCount} thành viên</span>
        {streak > 0 && <span className="group-directory__streak"><Flame size={14} aria-hidden="true" /> {streak} tuần</span>}
        {hasCreationDate && <span className="group-directory__created">
            <CalendarDays size={14} aria-hidden="true" />
            <time dateTime={createdAt.toISOString()} title={groupCreatedAtFormat.format(createdAt)}>
                Tạo ngày {groupDateFormat.format(createdAt)}
            </time>
        </span>}
    </span>;
}

function GroupDirectoryCard({ item, compact, recent, onJoin, joiningRestricted }: {
    item: GroupWithMembership; compact?: boolean; recent?: boolean; onJoin?: (group: Group) => void; joiningRestricted?: boolean;
}) {
    const { group, role, membershipStatus } = item;
    if (compact) return (
        <li className="group-directory__item">
            <Link className="group-directory__member" data-recent={recent || undefined} to={groupPath(group.id)} aria-label={`${recent ? 'Học tiếp ở' : 'Vào nhóm'} ${group.name}`}>
                <GroupBadge group={group} />
                <span className="group-directory__member-content">
                    <strong>{group.name}</strong>
                    <span className="group-directory__member-meta">
                        <span className="group-directory__pill" data-role={role ?? undefined}>{roleLabel(role)}</span>
                        <GroupFacts item={item} />
                        {recent && <span className="group-directory__recent"><Clock3 size={13} aria-hidden="true" /> Mở gần đây</span>}
                    </span>
                </span>
                <span className="group-directory__member-arrow" aria-hidden="true"><span>{recent ? 'Học tiếp' : 'Vào nhóm'}</span><ArrowUpRight size={16} /></span>
            </Link>
        </li>
    );
    return (
        <li className="group-directory__item group-directory__discover-card">
            <div className="group-directory__card-header">
                <GroupBadge group={group} />
                <div>
                    <span className="group-directory__pill" data-role={membershipStatus === 'banned' ? 'blocked' : undefined}>
                        {membershipStatus === 'banned' ? 'Bị cấm' : 'Công khai'}
                    </span>
                    <h3>{group.name}</h3>
                </div>
            </div>
            {group.description && <p className="group-directory__description">{group.description}</p>}
            <div className="group-directory__card-footer">
                <GroupFacts item={item} />
                {membershipStatus === 'banned' ? <span className="group-directory__blocked">Đã bị cấm</span> :
                    <button type="button" className="group-directory__join" disabled={joiningRestricted}
                        aria-label={`Tham gia nhóm ${group.name}`}
                        title={joiningRestricted ? 'Bạn đang bị hạn chế tham gia nhóm học tập' : undefined}
                        onClick={() => onJoin?.(group)}><span>Tham gia</span><ArrowRight size={15} aria-hidden="true" /></button>}
            </div>
        </li>
    );
}

function DirectoryHeading({ icon, title, count, label }: { icon: ReactNode; title: string; count: number; label: string }) {
    return <header className="group-directory__section-header">
        <span className="group-directory__section-icon" aria-hidden="true">{icon}</span>
        <div><h2>{title} ({count})</h2><p>{label}</p></div>
    </header>;
}

const BTN_SECONDARY = 'rounded-md border-none bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:hover:bg-slate-100';
const BTN_PRIMARY = 'rounded-md border-none bg-[#00236F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#001a52] disabled:cursor-not-allowed disabled:bg-[#93A4C7]';
const ERROR_BOX = 'mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-[13px] text-red-700';
const FIELD_INPUT = 'w-full rounded-md border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50';

export function StudyRooms() {
    const navigate = useNavigate();
    const { user, getBan } = useAuth();
    const createGroupBan = getBan('create_group');
    const joinGroupBan = getBan('join_group');
    const currentUserId = user?.id ?? null;

    const [isJoinModalOpen, setIsJoinModalOpen] = useState(false);
    const [groupToJoin, setGroupToJoin] = useState<Group | null>(null);
    const [isJoining, setIsJoining] = useState(false);
    const [joinActionError, setJoinActionError] = useState<string | null>(null);

    // Create Group modal state
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [createName, setCreateName] = useState('');
    const [createDescription, setCreateDescription] = useState('');
    const [createIsPublic, setCreateIsPublic] = useState(true);
    const [isCreating, setIsCreating] = useState(false);
    const [createError, setCreateError] = useState<string | null>(null);

    // Discovery groups from GET /groups (public_only=true) merged with "My Groups" from
    // GET /groups/mine (active membership, public OR private -- see group.api.ts), enriched
    // with real membership from GET /groups/{id}/members so "Nhóm học của tôi" vs "Khám phá"
    // reflects backend truth. /groups/mine is what makes a Private Group the caller actively
    // belongs to still show up here after it's switched to private (it used to disappear
    // because only the public-discovery list was ever fetched).
    const [groups, setGroups] = useState<GroupWithMembership[] | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const loadSequence = useRef(0);
    
    const [searchParams, setSearchParams] = useSearchParams();
    const searchQuery = (searchParams.get('q') || '').trim();
    const [queryInput, setQueryInput] = useState(searchQuery);
    const [myLimit, setMyLimit] = useState(MY_GROUP_STEP);
    const [discoverLimit, setDiscoverLimit] = useState(DISCOVERY_STEP);
    useEffect(() => {
        setQueryInput(searchQuery);
        setMyLimit(MY_GROUP_STEP);
        setDiscoverLimit(DISCOVERY_STEP);
    }, [searchQuery]);

    const [sortOrder, setSortOrder] = useState<'newest' | 'oldest' | 'members' | 'streak-desc' | 'streak-asc' | 'name' | 'role'>('newest');

    const loadGroups = useCallback(async (silent = false) => {
        const sequence = ++loadSequence.current;
        if (!silent) setIsLoading(true);
        setLoadError(null);
        try {
            const [publicGroups, myGroupsList, memberCountsObj, myMemberships] = await Promise.all([
                getGroups(true, searchQuery),
                // Not swallowed: an empty "my groups" list would silently hide private groups
                // the user belongs to. A failure shows the error + retry instead.
                currentUserId ? getMyGroups() : Promise.resolve([]),
                getMemberCounts().catch(() => ({} as Record<string, number>)),
                currentUserId ? getMyMemberships() : Promise.resolve([]),
            ]);

            const merged = new Map<string, Group>();
            for (const group of publicGroups) merged.set(group.id, group);
            
            // For my groups, if there is a search query, filter them client-side
            for (const group of myGroupsList) {
                if (searchQuery && !group.name.toLowerCase().includes(searchQuery.toLowerCase())) {
                    continue;
                }
                merged.set(group.id, group);
            }

            // Membership lookup
            const myMembershipMap = new Map<string, GroupMember>();
            for (const member of myMemberships) {
                myMembershipMap.set(member.group_id, member);
            }

            const enriched = Array.from(merged.values()).map((group): GroupWithMembership => {
                const mine = myMembershipMap.get(group.id);
                return {
                    group,
                    activeMembersCount: memberCountsObj[group.id] || 0,
                    // A retained left/banned row is history, NOT active membership.
                    isMember: mine?.status === 'active',
                    membershipStatus: mine?.status ?? null,
                    role: mine?.status === 'active' ? mine.role : null,
                };
            });

            if (sequence !== loadSequence.current) return;
            setGroups(enriched);
            setLoadError(null);
        } catch (err) {
            if (sequence === loadSequence.current) {
              setLoadError(err instanceof ApiError ? err.message : 'Không thể tải danh sách nhóm học.');
              if (!silent) setGroups(null);
            }
        } finally {
            if (sequence === loadSequence.current) setIsLoading(false);
        }
    }, [currentUserId, searchQuery]);

    useEffect(() => {
        void loadGroups();
        return () => { loadSequence.current += 1; };
    }, [loadGroups]);

    useLiveCollectionRefresh({
        enabled: !!currentUserId,
        watchPaths: ['/groups', '/invitations'],
        onRefresh: () => loadGroups(true),
    });

    async function handleConfirmJoin() {
        if (!groupToJoin || isJoining) return;
        setIsJoining(true);
        setJoinActionError(null);
        try {
            await joinGroup(groupToJoin.id);
            ++loadSequence.current;
            setGroupToJoin(null);
            setGroups((current) => current?.map((item) => item.group.id === groupToJoin.id
              ? { ...item, isMember: true, membershipStatus: 'active', role: 'member', activeMembersCount: item.activeMembersCount + 1 }
              : item) ?? null);
            void loadGroups(true);
        } catch (err) {
            setJoinActionError(
                err instanceof ApiError ? err.message : 'Không thể tham gia nhóm học.'
            );
        } finally {
            setIsJoining(false);
        }
    }

    async function handleCreateGroup() {
        if (!createName.trim() || isCreating) return;
        setIsCreating(true);
        setCreateError(null);
        try {
            const newGroup = await createGroup({
                name: createName.trim(),
                description: createDescription.trim() || null,
                is_public: createIsPublic,
            });
            setIsCreateModalOpen(false);
            setCreateName('');
            setCreateDescription('');
            setCreateIsPublic(true);
            navigate(`/groups/${newGroup.id}`);
        } catch (err) {
            setCreateError(err instanceof ApiError ? err.message : 'Không thể tạo nhóm học.');
        } finally {
            setIsCreating(false);
        }
    }

    const rolePriority = (role: GroupMemberRole | null) => role === 'owner' ? 2 : role === 'moderator' ? 1 : 0;
    const compareGroups = (a: GroupWithMembership, b: GroupWithMembership) => {
        const newest = Date.parse(b.group.created_at) - Date.parse(a.group.created_at);
        const primary = sortOrder === 'oldest' ? -newest
            : sortOrder === 'members' ? b.activeMembersCount - a.activeMembersCount
            : sortOrder === 'streak-desc' ? currentStreak(b.group) - currentStreak(a.group)
            : sortOrder === 'streak-asc' ? currentStreak(a.group) - currentStreak(b.group)
            : sortOrder === 'name' ? a.group.name.localeCompare(b.group.name, 'vi')
            : sortOrder === 'role' ? rolePriority(b.role) - rolePriority(a.role) : newest;
        return primary || newest || a.group.id.localeCompare(b.group.id);
    };
    const myGroups = (groups?.filter(g => g.isMember) ?? []).sort(compareGroups);
    const discoverGroups = (groups?.filter(g => !g.isMember && g.group.is_public) ?? []).sort(compareGroups);

    const rememberedGroup = currentUserId ? lastGroupId(currentUserId) : null;
    const lastGroup = myGroups.find(item => item.group.id === rememberedGroup);
    const groupRows = lastGroup && !searchQuery && sortOrder === 'newest'
        ? [lastGroup, ...myGroups.filter(item => item !== lastGroup)]
        : myGroups;
    const currentMine = groupRows.slice(0, myLimit);
    const currentDiscover = discoverGroups.slice(0, discoverLimit);

    const showCreate = () => {
        if (createGroupBan) return;
        setCreateError(null);
        setIsCreateModalOpen(true);
    };

    const setQuery = (value: string) => {
        const next = new URLSearchParams(searchParams);
        const trimmed = value.trim();
        if (trimmed) next.set('q', trimmed);
        else next.delete('q');
        if (next.toString() !== searchParams.toString()) setSearchParams(next);
    };

    return (
        <div>
            <main className="group-directory">
                <header className="group-directory__intro">
                    <div className="group-directory__intro-title">
                        <span className="group-directory__intro-icon" aria-hidden="true"><BookOpen size={24} /></span>
                        <div><h1>Nhóm học</h1><p>Học cùng nhóm, tìm bạn cùng mục tiêu.</p></div>
                    </div>
                    <nav className="group-directory__jump" aria-label="Đến danh sách nhóm">
                        <a href="#nhom-cua-toi" aria-label="Nhóm của tôi"><span>Nhóm của tôi</span><strong aria-hidden="true">{isLoading || loadError ? '–' : myGroups.length}</strong></a>
                        <a href="#kham-pha-nhom" aria-label="Khám phá"><span>Khám phá</span><strong aria-hidden="true">{isLoading || loadError ? '–' : discoverGroups.length}</strong></a>
                    </nav>
                    <div className="group-directory__intro-actions" aria-label="Thao tác với nhóm">
                        <button type="button" className="group-directory__invite" disabled={!!joinGroupBan}
                            title={joinGroupBan ? 'Bạn đang bị hạn chế tham gia nhóm học tập' : undefined}
                            onClick={() => setIsJoinModalOpen(true)}><Ticket size={17} aria-hidden="true" /> Nhập mã mời</button>

                        <button type="button" className="group-directory__create" disabled={!!createGroupBan}
                            title={createGroupBan ? 'Bạn đang bị hạn chế tạo nhóm học tập' : undefined}
                            onClick={showCreate}><Plus size={17} aria-hidden="true" /> Tạo nhóm</button>
                    </div>
                </header>

                <div className="group-directory__toolbar">
                    <form className="group-directory__search ui-focus-field" role="search" aria-label="Tìm trong danh sách nhóm"
                        onSubmit={event => { event.preventDefault(); setQuery(queryInput); }}>
                        <Search size={17} aria-hidden="true" />
                        <input type="search" aria-label="Tìm trong danh sách nhóm" placeholder="Tìm theo tên nhóm"
                            value={queryInput} onChange={event => setQueryInput(event.target.value)} />
                        <button type="submit">Tìm</button>
                    </form>

                    <div className="group-directory__sort">
                          <span aria-hidden="true">Sắp xếp</span>
                          <StudySelect label="Sắp xếp nhóm học" value={sortOrder}
                              onChange={value => { setSortOrder(value as typeof sortOrder); setMyLimit(MY_GROUP_STEP); setDiscoverLimit(DISCOVERY_STEP); }}
                              options={[
                                  { value: 'newest', label: 'Mới nhất' },
                                  { value: 'oldest', label: 'Cũ nhất' },
                                  { value: 'members', label: 'Đông thành viên' },
                                  { value: 'streak-desc', label: 'Chuỗi: lớn → bé' },
                                  { value: 'streak-asc', label: 'Chuỗi: bé → lớn' },
                                  { value: 'name', label: 'Tên A–Z' },
                                  { value: 'role', label: 'Vai trò của tôi' },
                              ]}
                          />
                      </div>
                </div>

                {searchQuery && <div className="group-directory__filter">
                    <span>Kết quả cho: <strong>{searchQuery}</strong></span>
                    <button type="button" onClick={() => { setQueryInput(''); setQuery(''); }}>Xóa tìm kiếm</button>
                </div>}

                {loadError && <div role="alert" className="group-directory__error"><span>{loadError}</span>
                    <button type="button" onClick={() => void loadGroups()}>Thử lại</button>
                </div>}

                <div className="group-directory__sections" aria-busy={isLoading}>
                    <section id="nhom-cua-toi" className="group-directory__panel" aria-label="Nhóm học của tôi">
                        <DirectoryHeading icon={<BookOpen size={21} />} title="Nhóm học của tôi" count={myGroups.length} label="Mở nhanh không gian nhóm của bạn." />
                        {isLoading ? <p className="group-directory__empty" role="status">Đang tải nhóm của bạn…</p>
                            : currentMine.length ? <ul className="group-directory__mine">{currentMine.map(item =>
                                <GroupDirectoryCard key={item.group.id} item={item} compact recent={item === lastGroup} />)}</ul>
                            : <p className="group-directory__empty">{searchQuery ? 'Không có nhóm của bạn khớp từ khóa.' : 'Chưa có nhóm nào. Bạn có thể tạo nhóm hoặc dùng mã mời ở trên.'}</p>}
                        {myGroups.length > MY_GROUP_STEP && <button type="button" className="group-directory__more"
                            onClick={() => setMyLimit(value => value < myGroups.length ? value + MY_GROUP_STEP : MY_GROUP_STEP)}>
                            {myLimit < myGroups.length ? `Xem thêm nhóm của tôi (${myGroups.length - currentMine.length})` : 'Thu gọn nhóm của tôi'}
                        </button>}
                    </section>

                    <section id="kham-pha-nhom" className="group-directory__panel" aria-label="Khám phá nhóm học">
                        <DirectoryHeading icon={<Compass size={21} />} title="Khám phá nhóm học" count={discoverGroups.length} label="Tìm nhóm công khai phù hợp với bạn." />
                        {isLoading ? <p className="group-directory__empty" role="status">Đang tải nhóm công khai…</p>
                            : currentDiscover.length ? <ul className="group-directory__discover">{currentDiscover.map(item =>
                                <GroupDirectoryCard key={item.group.id} item={item} joiningRestricted={!!joinGroupBan}
                                    onJoin={group => { if (!joinGroupBan) { setJoinActionError(null); setGroupToJoin(group); } }} />)}</ul>
                            : <p className="group-directory__empty">{searchQuery ? 'Không tìm thấy nhóm công khai phù hợp.' : 'Chưa có nhóm công khai mới để khám phá.'}</p>}
                        {discoverGroups.length > DISCOVERY_STEP && <button type="button" className="group-directory__more"
                            onClick={() => setDiscoverLimit(value => value < discoverGroups.length ? value + DISCOVERY_STEP : DISCOVERY_STEP)}>
                            {discoverLimit < discoverGroups.length ? `Xem thêm nhóm công khai (${discoverGroups.length - currentDiscover.length})` : 'Thu gọn nhóm công khai'}
                        </button>}
                    </section>
                </div>

            </main>

            <JoinByCodeModal isOpen={isJoinModalOpen} onClose={() => setIsJoinModalOpen(false)} expectedTarget="group" />


            {/* Modal: Xác nhận tham gia nhóm */}
            {groupToJoin && (
                <DialogSurface className="app-dialog group-directory-dialog" labelledBy="group-join" dismissible={!isJoining} onClose={() => { setGroupToJoin(null); setJoinActionError(null); }}>
                    <div className="app-dialog-header">
                        <h2 id="group-join">Tham gia nhóm</h2>
                        <button type="button" onClick={() => { setGroupToJoin(null); setJoinActionError(null); }} disabled={isJoining}
                            className="app-dialog-close" aria-label="Đóng hộp thoại"><X aria-hidden="true" size={18} /></button>
                    </div>
                    <div className="group-directory-dialog__body">
                        <p className="mb-4 text-sm leading-5 text-slate-600">
                            Bạn muốn tham gia nhóm học <strong>{groupToJoin.name}</strong>.
                        </p>

                        {groupToJoin.description && <p className="mb-4 whitespace-pre-wrap wrap-anywhere text-sm text-slate-600">{groupToJoin.description}</p>}

                        {joinGroupBan && (
                            <div className="mb-4">
                                <RestrictionBanner ban={joinGroupBan} actionLabel="tham gia nhóm học tập" />
                            </div>
                        )}

                        {joinActionError && <div className={ERROR_BOX}>{joinActionError}</div>}

                        <div className="flex justify-end gap-3">
                            <button
                                onClick={() => { setGroupToJoin(null); setJoinActionError(null); }}
                                disabled={isJoining}
                                className={BTN_SECONDARY}
                            >
                                Hủy
                            </button>
                            <button
                                onClick={handleConfirmJoin}
                                disabled={isJoining || !!joinGroupBan}
                                className={BTN_PRIMARY}
                            >
                                {isJoining ? 'Đang tham gia...' : 'Tham gia'}
                            </button>
                        </div>
                    </div>
                </DialogSurface>
            )}

            {/* Modal: Tạo nhóm học mới */}
            {isCreateModalOpen && (
                <DialogSurface className="app-dialog group-directory-dialog" labelledBy="group-create" dismissible={!isCreating} onClose={() => { setIsCreateModalOpen(false); setCreateError(null); }}>
                    <div className="app-dialog-header">
                        <h2 id="group-create">Tạo nhóm học mới</h2>
                        <button type="button" onClick={() => { setIsCreateModalOpen(false); setCreateError(null); }} disabled={isCreating}
                            className="app-dialog-close" aria-label="Đóng hộp thoại"><X aria-hidden="true" size={18} /></button>
                    </div>
                    <div className="group-directory-dialog__body">

                        <div className="mb-4 flex flex-col gap-1.5">
                            <label htmlFor="create-group-name" className="text-[13px] font-semibold text-slate-700">Tên nhóm học *</label>
                            <input
                                type="text"
                                id="create-group-name"
                                value={createName}
                                onChange={(e) => setCreateName(e.target.value)}
                                placeholder="VD: Nhóm ôn thi Toán rời rạc"
                                disabled={isCreating}
                                className={FIELD_INPUT}
                                data-dialog-initial-focus
                            />
                        </div>

                        <div className="mb-4 flex flex-col gap-1.5">
                            <label htmlFor="create-group-description" className="text-[13px] font-semibold text-slate-700">Mô tả</label>
                            <textarea
                                id="create-group-description"
                                value={createDescription}
                                onChange={(e) => setCreateDescription(e.target.value)}
                                placeholder="Mô tả ngắn về mục tiêu của nhóm học (không bắt buộc)"
                                disabled={isCreating}
                                className={`${FIELD_INPUT} min-h-18 resize-y`}
                            />
                        </div>

                        <div className="mb-6 flex items-center gap-2.5">
                            <input
                                type="checkbox"
                                id="create-group-public"
                                checked={createIsPublic}
                                onChange={(e) => setCreateIsPublic(e.target.checked)}
                                disabled={isCreating}
                                className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed"
                            />
                            <label
                                htmlFor="create-group-public"
                                className={`text-[13px] text-slate-700 ${isCreating ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                            >
                                Nhóm công khai (mọi người có thể tìm và tham gia)
                            </label>
                        </div>

                        {createGroupBan && (
                            <div className="mb-4">
                                <RestrictionBanner ban={createGroupBan} actionLabel="tạo nhóm học tập" />
                            </div>
                        )}

                        {createError && <div className={ERROR_BOX}>{createError}</div>}

                        <div className="flex justify-end gap-3">
                            <button
                                onClick={() => { if (!isCreating) { setIsCreateModalOpen(false); setCreateError(null); } }}
                                disabled={isCreating}
                                className={BTN_SECONDARY}
                            >
                                Hủy
                            </button>
                            <button
                                onClick={handleCreateGroup}
                                disabled={isCreating || !createName.trim() || !!createGroupBan}
                                className={BTN_PRIMARY}
                            >
                                {isCreating ? 'Đang tạo...' : 'Tạo nhóm'}
                            </button>
                        </div>
                    </div>
                </DialogSurface>
            )}
        </div>
    );
}
