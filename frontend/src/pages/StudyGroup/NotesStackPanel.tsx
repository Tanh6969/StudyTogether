import './groupWorkspace.css';
import { StickyNote, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2, X } from 'lucide-react';
import { getDisplayName } from '../../utils/userDisplay';
import { NOTE_CONTENT_MAX_LENGTH, NOTE_TITLE_MAX_LENGTH } from '../../lib/note.types';
import type { GroupNotesController } from '../../hooks/useGroupNotes';

export interface NotesStackPanelProps extends GroupNotesController {
  isGroupManager: boolean;
}

export function NotesStackPanel({
  notes, loading, listError, focusedIndex, focusedNote, goToPrev, goToNext,
  isAdding, newTitle, newContent, setNewTitle, setNewContent, createError,
  isCreating, startAdd, cancelAdd, submitCreate, isEditing, editingTitle,
  editingContent, setEditingTitle, setEditingContent, editError, isSavingFocused,
  startEdit, cancelEdit, submitEdit, deleteError, isDeletingFocused, submitDelete,
  isGroupManager,
}: NotesStackPanelProps) {
  const editing = isAdding || isEditing;
  const error = listError ?? createError ?? editError ?? deleteError;
  const content = focusedNote
    ? [focusedNote.title, focusedNote.content].filter(Boolean).join(' · ')
    : loading ? 'Đang tải ghi chú…' : 'Chưa có ghi chú';

  const buttonClass = 'group-notes__button';
  return (
    <section className="group-notes" aria-label="Ghi chú của nhóm">
      <h2 className="group-notes__heading"><StickyNote size={16} aria-hidden="true" /> Ghi chú</h2>
      {editing ? (
        <form className="group-notes__editor" onSubmit={event => { event.preventDefault(); isAdding ? submitCreate() : submitEdit(); }}>
          <input aria-label="Tiêu đề ghi chú" value={isAdding ? newTitle : editingTitle}
            onChange={event => isAdding ? setNewTitle(event.target.value) : setEditingTitle(event.target.value)}
            maxLength={NOTE_TITLE_MAX_LENGTH} placeholder="Tiêu đề (không bắt buộc)" />
          <textarea aria-label="Nội dung ghi chú" value={isAdding ? newContent : editingContent}
            onChange={event => isAdding ? setNewContent(event.target.value) : setEditingContent(event.target.value)}
            maxLength={NOTE_CONTENT_MAX_LENGTH} placeholder="Nội dung ghi chú" rows={2} />
          <div className="group-notes__actions">
            <button type="submit" disabled={isAdding ? isCreating || !newContent.trim() : isSavingFocused || !editingContent.trim()}
              className={buttonClass} title="Lưu ghi chú"><Check size={16} aria-hidden="true" /> Lưu ghi chú</button>
            <button type="button" onClick={isAdding ? cancelAdd : cancelEdit} className={buttonClass} title="Hủy"><X size={16} aria-hidden="true" /> Hủy</button>
          </div>
        </form>
      ) : (
        <>
          <p className="group-notes__content" title={focusedNote ? getDisplayName(focusedNote.author) + ' · ' + focusedNote.content : undefined}>{content}</p>
          {(notes.length > 1 || isGroupManager) && <div className="group-notes__actions">
            {notes.length > 1 && <div className="group-notes__actions" role="group" aria-label="Duyệt ghi chú">
              <button type="button" onClick={goToPrev} disabled={focusedIndex === 0} title="Ghi chú trước" aria-label="Ghi chú trước" className={buttonClass}><ChevronLeft size={16} /></button>
              <span className="group-notes__count">{focusedIndex + 1}/{notes.length}</span>
              <button type="button" onClick={goToNext} disabled={focusedIndex >= notes.length - 1} title="Ghi chú tiếp" aria-label="Ghi chú tiếp" className={buttonClass}><ChevronRight size={16} /></button>
            </div>}
            {isGroupManager && <>
              {focusedNote && <>
                <button type="button" onClick={startEdit} title="Sửa ghi chú" aria-label="Sửa ghi chú" className={buttonClass}><Pencil size={15} /></button>
                <button type="button" onClick={submitDelete} disabled={isDeletingFocused} title="Xóa ghi chú" aria-label="Xóa ghi chú" className={buttonClass}><Trash2 size={15} /></button>
              </>}
              <button type="button" onClick={startAdd} title="Thêm ghi chú" aria-label="Thêm ghi chú" className={buttonClass}><Plus size={17} /></button>
            </>}
          </div>}
        </>
      )}
      {error && <p className="group-notes__error" role="alert">{error.message}</p>}
    </section>
  );
}
