import { BookOpen, Eye, Layers, Moon, Sun } from 'lucide-react';
import type { ReadingTheme } from '../types';

interface AuthGateProps {
  theme: ReadingTheme;
  onChangeTheme: (theme: ReadingTheme) => void;
  onSignIn: () => void;
  loading: boolean;
  error: string;
}

export function AuthGate({
  theme,
  onChangeTheme,
  onSignIn,
  loading,
  error,
}: AuthGateProps) {
  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <header
        className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-8 border-b"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <span className="font-display text-2xl font-bold tracking-tight whitespace-nowrap shrink-0">
          مُرتَّب
        </span>
        <div
          className="inline-flex items-center p-0.5 rounded-lg"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {([
            { value: 'light', label: 'نهاري', icon: Sun },
            { value: 'sepia', label: 'سيبيا', icon: Eye },
            { value: 'dark', label: 'ليلي', icon: Moon },
          ] as const).map((opt) => {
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
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                <Icon className="w-3.5 h-3.5" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-6 py-16 md:py-24 flex flex-col justify-center">
        <div className="max-w-2xl space-y-8">
          <h1
            className="font-display text-4xl sm:text-5xl font-bold leading-tight"
            style={{ textWrap: 'balance' }}
          >
            مكان واحد هادئ لأسئلة التجميعات وملخصات قروبات تليجرام
          </h1>

          <p
            className="text-base sm:text-lg leading-relaxed max-w-xl"
            style={{ color: 'var(--text-secondary)' }}
          >
            ارفع ما لديك من رسائل أو صور متبعثرة، فيفرزها التطبيق تلقائياً وفق أبواب الدين:
            التجميعات والأسئلة بدون تكرار في قسم، والملخصات معادة الصياغة بأسلوب سلس ومفهوم
            في قسم القروبات المتبعثرة، مع مزامنة سحابية خاصة بين جوالك وجهازك.
          </p>

          <div className="space-y-3 pt-2">
            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="inline-flex items-center justify-center gap-3 px-7 py-3.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {loading ? 'جارٍ تسجيل الدخول...' : 'الدخول بحساب Google للمزامنة'}
            </button>

            {error && (
              <p
                className="text-sm rounded-lg px-4 py-2.5 max-w-md"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {error}
              </p>
            )}
          </div>

          <div
            className="grid grid-cols-1 sm:grid-cols-3 gap-8 pt-10 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Layers className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                تصنيف وفق أبواب الدين
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                العقيدة، الفقه وأبوابه، القرآن، الحديث، الأصول، مع حرية إضافة أبوابك الخاصة.
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <BookOpen className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                ملخصات سلسة بدون تبعثر
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                إعادة صياغة رسائل القروبات لنص عربي مرتب وسهل القراءة مع نقاط مركزة.
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Eye className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                راحة كاملة أثناء المذاكرة
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                حذف المكرر، شرح مبسط لكل سؤال، وأوضاع إضاءة نهاري وسيبيا وليلي مع تكبير الخط.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
