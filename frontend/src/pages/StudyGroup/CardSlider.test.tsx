import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { StudyRooms } from './StudyGroups';

vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'viewer' }, getBan: () => null }) }));
vi.mock('../../lib/group.api', () => ({
    getGroups: async () => [], getMyGroups: async () => [], getMemberCounts: async () => ({}),
    getMyMemberships: async () => [], joinGroup: vi.fn(), createGroup: vi.fn(),
}));
vi.mock('../../hooks/useLiveCollectionRefresh', () => ({ useLiveCollectionRefresh: () => {} }));
vi.mock('../../components/invitations/JoinByCodeModal', () => ({ JoinByCodeModal: () => null }));

describe('group directory navigation', () => {
    it('shows both sections and functional empty-state actions without redundant anchor navigation', async () => {
        render(<MemoryRouter><StudyRooms /></MemoryRouter>);
        await screen.findByText('Chưa có nhóm công khai mới để khám phá.');
        const shortcuts = within(screen.getByRole('navigation', { name: 'Đến danh sách nhóm' }));
        expect(shortcuts.getByRole('link', { name: 'Nhóm của tôi' })).toHaveAttribute('href', '#nhom-cua-toi');
        expect(shortcuts.getByRole('link', { name: 'Khám phá' })).toHaveAttribute('href', '#kham-pha-nhom');
        expect(screen.getAllByRole('region')).toHaveLength(2);
        expect(screen.getByRole('button', { name: 'Tạo nhóm' })).toBeEnabled();
        expect(screen.getByRole('button', { name: 'Nhập mã mời' })).toBeEnabled();
    });
});
