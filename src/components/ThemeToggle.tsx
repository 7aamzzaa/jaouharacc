import { Moon, Sun } from 'lucide-react';
import { useTranslation } from '../i18n';
import { useTheme } from '../ThemeContext';

interface ThemeToggleProps {
  className?: string;
  iconClassName?: string;
}

export default function ThemeToggle({ className = '', iconClassName = '' }: ThemeToggleProps) {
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
      className={`theme-toggle cursor-pointer relative p-2 max-[419px]:p-1.5 max-[359px]:p-1 ${className} transition-colors duration-300 focus:outline-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-champagne-500`}
    >
      <Icon
        size={22}
        strokeWidth={1.5}
        aria-hidden="true"
        className={iconClassName}
      />
    </button>
  );
}
