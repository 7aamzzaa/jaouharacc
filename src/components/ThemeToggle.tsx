import { Moon, Sun } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useTheme } from '../ThemeContext';

interface ThemeToggleProps {
  className?: string;
  compact?: boolean;
}

export default function ThemeToggle({ className = '', compact = false }: ThemeToggleProps) {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? t('nav.switchToLight') : t('nav.switchToDark');
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      data-theme-toggle="true"
      className={`theme-toggle group inline-flex shrink-0 items-center justify-center rounded-full border border-champagne-150/80 bg-white/60 text-stone-700 shadow-xs transition-all duration-300 hover:-translate-y-0.5 hover:border-champagne-300 hover:bg-white hover:text-champagne-500 focus:outline-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-champagne-500 active:scale-95 ${compact ? 'h-8 w-8 max-[419px]:h-7 max-[419px]:w-7 max-[359px]:h-6 max-[359px]:w-6' : 'h-9 w-9'} ${className}`}
    >
      <Icon
        size={compact ? 16 : 18}
        strokeWidth={1.6}
        aria-hidden="true"
        className="transition-transform duration-500 group-hover:rotate-12"
      />
    </button>
  );
}
