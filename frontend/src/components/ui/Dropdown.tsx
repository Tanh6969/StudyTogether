import type { ReactNode } from 'react';
import { StudySelect } from './StudySelect';

export interface DropdownOption {
  label: string;
  value: string;
}

export interface DropdownProps {
  options: DropdownOption[];
  value: string;
  onChange: (value: string) => void;
  icon?: ReactNode;
  label?: string;
}

/** Backward-compatible entry point; all dropdowns use the same accessible picker. */
export function Dropdown({ options, value, onChange, icon, label = 'Chọn tùy chọn' }: DropdownProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', minInlineSize: 0 }}>
      {icon && <span aria-hidden="true">{icon}</span>}
      <StudySelect label={label} options={options} value={value} onChange={onChange} />
    </div>
  );
}
