import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../lib/theme';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { resolved, setPreference } = useTheme();
  const dark = resolved === 'dark';
  const Icon = dark ? Sun : Moon;
  const label = dark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối';
  return (
    <button type="button" onClick={() => setPreference(dark ? 'light' : 'dark')} title={label} aria-label={label} className={'ui-theme-toggle ' + className}>
      <Icon size={19} aria-hidden="true" />
    </button>
  );
}
