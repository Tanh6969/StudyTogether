import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import './study-date.css';

export interface StudyDateProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  style?: CSSProperties;
  className?: string;
}

const FIRST = '0001-01-01';
const LAST = '9999-12-31';
const DAYS = ['Th 2', 'Th 3', 'Th 4', 'Th 5', 'Th 6', 'Th 7', 'CN'];
const dayMs = 86_400_000;
const longDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fromIso = (iso: string) => new Date(iso + 'T00:00:00Z');
function validIso(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < FIRST || iso > LAST) return false;
  const date = fromIso(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso;
}
function dateIso(date: Date) {
  const year = date.getUTCFullYear();
  if (year < 1) return FIRST;
  if (year > 9999) return LAST;
  return date.toISOString().slice(0, 10);
}
function todayIso() {
  const today = new Date();
  const part = (n: number) => String(n).padStart(2, '0');
  return `${String(today.getFullYear()).padStart(4, '0')}-${part(today.getMonth() + 1)}-${part(today.getDate())}`;
}
function addDays(iso: string, n: number) {
  return dateIso(new Date(fromIso(iso).getTime() + n * dayMs));
}
function moveMonth(iso: string, n: number) {
  const date = fromIso(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + n);
  const end = new Date(date);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, end.getUTCDate()));
  return dateIso(date);
}
function currentMonthCells(iso: string) {
  const first = iso.slice(0, 7) + '-01';
  const offset = (fromIso(first).getUTCDay() + 6) % 7;
  const end = fromIso(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return Array.from({ length: Math.ceil((offset + end.getUTCDate()) / 7) * 7 }, (_, index) => {
    const day = index - offset + 1;
    return day > 0 && day <= end.getUTCDate() ? first.slice(0, 8) + String(day).padStart(2, '0') : null;
  });
}

/**
 * Controlled ISO date field. Text entry stays in the native input; the date grid uses virtual focus
 * on the trigger. When nested, its portal stays inside the enclosing modal for screen readers.
 */
export function StudyDate({ label, value, onChange, id, name, min, max, disabled, required, style, className = '' }: StudyDateProps) {
  const uid = useId();
  const inputId = id ?? uid + '-input';
  const gridId = uid + '-grid';
  const formatId = uid + '-help';
  const today = todayIso();
  const lower = min && validIso(min) ? min : FIRST;
  const upper = max && validIso(max) ? max : LAST;
  const inRange = (date: string) => date >= lower && date <= upper;
  const clamp = (date: string) => date < lower ? lower : date > upper ? upper : date;
  const input = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState({ base: value, text: value });
  const [showError, setShowError] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeRaw, setActive] = useState(today);
  const [placement, setPlacement] = useState<CSSProperties>({ visibility: 'hidden' });
  const text = draft.base === value ? draft.text : value;
  const error = text && !validIso(text) ? 'Nhập ngày theo dạng YYYY-MM-DD.'
    : text && !inRange(text) ? `Ngày phải ${lower === FIRST ? '' : `từ ${lower}`}${lower !== FIRST && upper !== LAST ? ' ' : ''}${upper === LAST ? '' : `đến ${upper}`}.`
    : '';
  const shown = open && !disabled && lower <= upper;
  const active = clamp(activeRaw);
  const idForDay = (date: string) => uid + '-day-' + date;

  useEffect(() => { input.current?.setCustomValidity(error); }, [error]);

  const openCalendar = () => {
    setActive(clamp(validIso(text) ? text : today));
    setOpen(true);
  };
  const select = (iso: string) => {
    if (iso && !inRange(iso)) return;
    input.current?.setCustomValidity('');
    setDraft({ base: value, text: iso });
    setShowError(false);
    setOpen(false);
    if (iso !== value) onChange(iso);
    trigger.current?.focus({ preventScroll: true });
  };
  const monthKey = active.slice(0, 7);
  const canMoveBack = monthKey > lower.slice(0, 7);
  const canMoveNext = monthKey < upper.slice(0, 7);
  const changeMonth = (offset: number) => setActive(clamp(moveMonth(active, offset)));

  function onCalendarKey(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key;
    if (key === 'Tab') { setOpen(false); return; }
    if (key === 'Escape' && shown) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (shown) select(active);
      else openCalendar();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown'].includes(key)) return;
    event.preventDefault();
    if (!shown) { openCalendar(); return; }
    if (key === 'PageUp' || key === 'PageDown') { changeMonth((event.shiftKey ? 12 : 1) * (key === 'PageUp' ? -1 : 1)); return; }
    const weekday = (fromIso(active).getUTCDay() + 6) % 7;
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 7, ArrowUp: -7, Home: -weekday, End: 6 - weekday };
    setActive(clamp(addDays(active, steps[key])));
  }

  useLayoutEffect(() => {
    if (!shown) return;
    const update = () => {
      const rect = field.current?.getBoundingClientRect();
      if (!rect) return;
      const viewport = window.visualViewport;
      const leftEdge = (viewport?.offsetLeft ?? 0) + 8;
      const topEdge = (viewport?.offsetTop ?? 0) + 8;
      const rightEdge = leftEdge + (viewport?.width || window.innerWidth) - 16;
      const bottomEdge = topEdge + (viewport?.height || window.innerHeight) - 16;
      const width = Math.max(1, Math.min(324, rightEdge - leftEdge));
      const below = bottomEdge - rect.bottom - 6;
      const above = rect.top - 6 - topEdge;
      const desired = Math.min(324, bottomEdge - topEdge);
      let top = rect.bottom + 6;
      let maxHeight = Math.min(desired, below);
      if (below < desired && above > below) {
        maxHeight = Math.min(desired, above);
        top = rect.top - maxHeight - 6;
      }
      // In a very short or magnified viewport, use a scrollable centered card.
      if (maxHeight < 205) {
        maxHeight = desired;
        top = topEdge + Math.max(0, (bottomEdge - topEdge - desired) / 2);
      }
      setPlacement({ position: 'fixed', width, left: Math.max(leftEdge, Math.min(rect.left, rightEdge - width)), top, maxHeight });
    };
    update();
    const viewport = window.visualViewport;
    document.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    return () => {
      document.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
    };
  }, [shown, monthKey]);

  useEffect(() => {
    if (!shown) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !field.current?.contains(event.target) && !popup.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, [shown]);

  useEffect(() => {
    if (!shown || !popup.current) return;
    const selected = document.getElementById(uid + '-day-' + active);
    if (!selected) return;
    const panel = popup.current.getBoundingClientRect();
    const day = selected.getBoundingClientRect();
    if (day.bottom > panel.bottom) popup.current.scrollTop += day.bottom - panel.bottom + 6;
    if (day.top < panel.top) popup.current.scrollTop -= panel.top - day.top + 6;
  }, [shown, active, uid]);

  const cells = shown ? currentMonthCells(active) : [];
  return (
    <div className={`study-date ${className}`.trim()} style={style} ref={field}>
      <div className="study-date__field" data-invalid={showError && error ? true : undefined} data-disabled={disabled || undefined}>
        <input
          ref={input}
          id={inputId}
          name={name}
          aria-label={label}
          aria-describedby={formatId}
          aria-invalid={showError && error ? true : undefined}
          type="text"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          required={required}
          maxLength={10}
          placeholder="YYYY-MM-DD"
          value={text}
          onInvalid={() => setShowError(true)}
          onBlur={() => setShowError(true)}
          onFocus={() => setOpen(false)}
          onChange={(event) => {
            const next = event.target.value;
            setDraft({ base: value, text: next });
            setShowError(false);
            if (next === '' || (validIso(next) && inRange(next))) {
              event.target.setCustomValidity('');
              if (next !== value) onChange(next);
            }
          }}
        />
        <button type="button" ref={trigger} className="study-date__trigger" role="combobox"
          aria-label={`Mở lịch: ${label}`} aria-expanded={shown} aria-haspopup="grid"
          aria-controls={shown ? gridId : undefined}
          aria-activedescendant={shown ? idForDay(active) : undefined}
          disabled={disabled || lower > upper} title={`Chọn ngày: ${label}`}
          onClick={() => shown ? setOpen(false) : openCalendar()}
          onBlur={() => setOpen(false)} onKeyDown={onCalendarKey}>
          <CalendarDays size={17} aria-hidden="true" />
        </button>
      </div>
      <span id={formatId} className={showError && error ? 'study-date__error' : 'study-date__sr'}>
        {showError && error ? error : 'Định dạng: năm-tháng-ngày. Dùng nút lịch để chọn ngày.'}
      </span>
      {shown && createPortal(
        <div ref={popup} className="ui-popover study-date__popover" style={placement}
          onMouseDown={event => event.preventDefault()}
          onClick={event => event.stopPropagation()}>
          <div className="study-date__month">
            <button type="button" tabIndex={-1} disabled={!canMoveBack}
              aria-label="Tháng trước" title="Tháng trước" onClick={() => { changeMonth(-1); trigger.current?.focus({ preventScroll: true }); }}><ChevronLeft size={18} aria-hidden="true" /></button>
            <strong aria-live="polite">{monthName.format(fromIso(active))}</strong>
            <button type="button" tabIndex={-1} disabled={!canMoveNext}
              aria-label="Tháng sau" title="Tháng sau" onClick={() => { changeMonth(1); trigger.current?.focus({ preventScroll: true }); }}><ChevronRight size={18} aria-hidden="true" /></button>
          </div>
          <div role="grid" id={gridId} aria-label={`Lịch ${monthName.format(fromIso(active))}`} className="study-date__grid">
            <div className="study-date__week" role="row">
              {DAYS.map(day => <span key={day} role="columnheader">{day}</span>)}
            </div>
            {Array.from({ length: cells.length / 7 }, (_, row) => (
              <div className="study-date__week" role="row" key={row}>
                {cells.slice(row * 7, row * 7 + 7).map((date, column) => date ? (
                  <div key={date} role="gridcell" id={idForDay(date)} aria-label={longDate.format(fromIso(date))}
                    aria-selected={date === value} aria-disabled={!inRange(date) || undefined}
                    aria-current={date === today ? 'date' : undefined}
                    data-active={date === active || undefined}>
                    <button type="button" tabIndex={-1} disabled={!inRange(date)}
                      aria-label={longDate.format(fromIso(date))}
                      onClick={() => select(date)}>{Number(date.slice(-2))}</button>
                  </div>
                ) : <span key={column} role="gridcell" aria-disabled="true" />)}
              </div>
            ))}
          </div>
          <div className="study-date__footer">
            {!required && <button type="button" tabIndex={-1} disabled={!text} onClick={() => select('')}>Xóa ngày</button>}
            <button type="button" tabIndex={-1} disabled={!inRange(today)} onClick={() => select(today)}>Hôm nay</button>
          </div>
        </div>,
        field.current?.closest('[aria-modal="true"]') ?? document.body
      )}
    </div>
  );
}
