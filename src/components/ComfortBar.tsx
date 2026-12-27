import { Eye, LogOut, Maximize2, Minimize2, Moon, Sun } from 'lucide-react';
import type { FontSizeScale, LineSpacingScale, ReadingTheme } from '../types';

interface ComfortBarProps {
  theme: ReadingTheme;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  focusMode: boolean;
  onChangeTheme: (theme: ReadingTheme) => void;
  onChangeFontSize: (size: FontSizeScale) => void;
  onChangeLineSpacing: (spacing: LineSpacingScale) => void;
  onToggleFocus: () => void;
  onSignOut: () => void;
  userDisplayName: string;
  compact?: boolean;
}

const THEME_OPTIONS: Array<{ value: ReadingTheme; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'نهاري', icon: Sun },
  { value: 'sepia', label: 'سيبيا', icon: Eye },
  { value: 'dark', label: 'ليلي', icon: Moon },
];

const FONT_OPTIONS: Array<{ value: FontSizeScale; label: string }> = [
  { value: 'sm', label: 'صغير' },
  { value: 'md', label: 'متوسط' },
  { value: 'lg', label: 'كبير' },
  { value: 'xl', label: 'أكبر' },
];

const SPACING_OPTIONS: Array<{ value: LineSpacingScale; label: string }> = [
  { value: 'normal', label: 'قياسي' },
  { value: 'relaxed', label: 'مريح' },
  { value: 'loose', label: 'واسع' },
];

export function ComfortBar({
  theme,
  fontSize,
  lineSpacing,
  focusMode,
  onChangeTheme,
  onChangeFontSize,
  onChangeLineSpacing,
  onToggleFocus,
  onSignOut,
  userDisplayName,
  compact = false,
}: ComfortBarProps) {
  return (
    <div
      className={
        compact
          ? 'space-y-4'
          : 'flex flex-wrap items-center justify-between gap-3 py-3 border-b'
      }
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <div className={compact ? 'space-y-4' : 'flex flex-wrap items-center gap-x-5 gap-y-2'}>
        {/* وضع الألوان */}
        <div className="flex items-center gap-2">
          <span className="text-xs whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
            الإضاءة
          </span>
          <div
            className="inline-flex items-center p-0.5 rounded-lg"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeTheme(opt.value)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                  aria-pressed={active}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* حجم الخط */}
        <div className="flex items-center gap-2">
          <span className="text-xs whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
            الخط
          </span>
          <div
            className="inline-flex items-center p-0.5 rounded-lg"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            {FONT_OPTIONS.map((opt) => {
              const active = fontSize === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeFontSize(opt.value)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                  aria-pressed={active}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* تباعد الأسطر */}
        <div className="flex items-center gap-2">
          <span className="text-xs whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
            التباعد
          </span>
          <div
            className="inline-flex items-center p-0.5 rounded-lg"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          >
            {SPACING_OPTIONS.map((opt) => {
              const active = lineSpacing === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeLineSpacing(opt.value)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                  aria-pressed={active}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* التركيز والحساب */}
      <div className={compact ? 'flex items-center justify-between pt-3 border-t' : 'flex items-center gap-3'} style={compact ? { borderColor: 'var(--border-hairline)' } : undefined}>
        <button
          type="button"
          onClick={onToggleFocus}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          style={
            focusMode
              ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
              : { color: 'var(--text-secondary)' }
          }
          aria-pressed={focusMode}
        >
          {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          {focusMode ? 'إظهار القائمة' : 'وضع التركيز'}
        </button>

        <span aria-hidden="true" className="hidden sm:inline text-xs" style={{ color: 'var(--border-strong)' }}>
          |
        </span>

        <div className="flex items-center gap-2.5">
          {userDisplayName && (
            <span className="text-xs max-w-[140px] truncate" style={{ color: 'var(--text-muted)' }}>
              {userDisplayName}
            </span>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            title="تسجيل الخروج"
          >
            <LogOut className="w-3.5 h-3.5" />
            خروج
          </button>
        </div>
      </div>
    </div>
  );
}
