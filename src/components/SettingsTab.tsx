import { useState } from 'react';
import {
  ClipboardCheck,
  FileUp,
  Library,
  MessageSquare,
  Share,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type {
  Chapter,
  FontSizeScale,
  LineSpacingScale,
  Question,
  ReadingTheme,
  Summary,
} from '../types';
import { ChaptersView } from './ChaptersView';
import { ComfortBar } from './ComfortBar';

type SettingsSection = 'important' | 'library' | 'io' | 'comfort';

interface SettingsTabProps {
  chapters: Chapter[];
  questions: Question[];
  summaries: Summary[];
  importantQuestions: Question[];
  theme: ReadingTheme;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  focusMode: boolean;
  userDisplayName: string;
  onChangeTheme: (t: ReadingTheme) => void;
  onChangeFontSize: (s: FontSizeScale) => void;
  onChangeLineSpacing: (l: LineSpacingScale) => void;
  onToggleFocus: () => void;
  onSignOut: () => void;
  onToggleImportant: (questionId: string, important: boolean) => Promise<void>;
  onCreateChapter: (input: {
    name: string;
    description: string;
    subtopics: string[];
    sortOrder: number;
  }) => Promise<void>;
  onUpdateChapter: (
    chapterId: string,
    input: {
      name: string;
      description: string;
      subtopics: string[];
      sortOrder: number;
    }
  ) => Promise<void>;
  onDeleteChapter: (chapterId: string, targetChapterId: string) => Promise<void>;
  onJumpToChapter: (chapterId: string, target: 'verified' | 'random') => void;
  onOpenIngest: () => void;
  onOpenBrowserCapture: () => void;
  onOpenShareExport: () => void;
  onAskProfessorAboutImportant: (prompt: string) => void;
  onQuizImportant: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function SettingsTab({
  chapters,
  questions,
  summaries,
  importantQuestions,
  theme,
  fontSize,
  lineSpacing,
  focusMode,
  userDisplayName,
  onChangeTheme,
  onChangeFontSize,
  onChangeLineSpacing,
  onToggleFocus,
  onSignOut,
  onToggleImportant,
  onCreateChapter,
  onUpdateChapter,
  onDeleteChapter,
  onJumpToChapter,
  onOpenIngest,
  onOpenBrowserCapture,
  onOpenShareExport,
  onAskProfessorAboutImportant,
  onQuizImportant,
  onNotify,
}: SettingsTabProps) {
  const [section, setSection] = useState<SettingsSection>('important');
  const chapterMap = new Map(chapters.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold">الضبط</h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          مهم لابد نراجعه، إدارة المكتبة والأبواب، أدوات الرفع والتصدير، وراحة القراءة.
        </p>
      </div>

      {/* Clean section tabs */}
      <div
        className="flex flex-wrap items-center gap-2 border-b pb-3"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        {([
          { id: 'important', label: `مهم لابد نراجعه (${importantQuestions.length})`, icon: Star },
          { id: 'library', label: 'المكتبة والأبواب', icon: Library },
          { id: 'io', label: 'الرفع والتصدير', icon: FileUp },
          { id: 'comfort', label: 'راحة القراءة والحساب', icon: SlidersHorizontal },
        ] as const).map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer border"
              style={
                active
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    }
                  : {
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Section 1: مهم لابد نراجعه */}
      {section === 'important' && (
        <div className="space-y-4">
          <div className="surface-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h2 className="font-display text-2xl font-bold">مهم لابد نراجعه</h2>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                كل مسألة تميّزها بالنجمة هنا تظهر مباشرة في ذهن البروفيسور «اسألني» ليذكّرك بها ويركّز عليها مع المعايير التخصصية.
              </p>
            </div>
            {importantQuestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onQuizImportant}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  <ClipboardCheck className="w-4 h-4" />
                  اختبرني فيها
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAskProfessorAboutImportant(
                      'راجع معي جميع مسائل «مهم لابد نراجعه» واقترح لي من أين نبدأ اليوم حسب أولوية قياس.'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <MessageSquare className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                  ناقشها مع «اسألني»
                </button>
              </div>
            )}
          </div>

          {importantQuestions.length === 0 ? (
            <div className="surface-card rounded-2xl py-12 px-6 text-center space-y-2">
              <p className="font-display text-2xl font-bold">القائمة فارغة حالياً</p>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
                اضغط علامة النجمة على أي سؤال داخل «التجميعات» أو اعتمد اقتراحات التدقيق لإضافته هنا.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {importantQuestions.map((q, idx) => (
                <article key={q.id} className="surface-card rounded-2xl p-5 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        <span>{idx + 1}</span>
                        <span aria-hidden="true">·</span>
                        <span>{chapterMap.get(q.chapterId) || 'باب عام'}</span>
                        {q.standardRef && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{q.standardRef}</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold leading-relaxed">{q.prompt}</h3>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await onToggleImportant(q.id, false);
                        onNotify('أُزيلت من «مهم لابد نراجعه».');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border whitespace-nowrap shrink-0 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--warning-soft)',
                        borderColor: 'var(--warning)',
                        color: 'var(--warning)',
                      }}
                    >
                      <Star className="w-3.5 h-3.5" fill="currentColor" />
                      إزالة التمييز
                    </button>
                  </div>

                  {q.correctAnswer && (
                    <p className="text-xs" style={{ color: 'var(--success)' }}>
                      <strong>الإجابة: </strong>
                      {q.correctAnswer}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Section 2: المكتبة والأبواب */}
      {section === 'library' && (
        <ChaptersView
          chapters={chapters}
          questions={questions}
          summaries={summaries}
          onCreateChapter={onCreateChapter}
          onUpdateChapter={onUpdateChapter}
          onDeleteChapter={onDeleteChapter}
          onJumpToChapter={onJumpToChapter}
        />
      )}

      {/* Section 3: الرفع والتصدير */}
      {section === 'io' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <FileUp className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <h2 className="font-display text-2xl font-bold">إضافة ذكية سريعة</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                الصق نصوصاً أو أسئلة أو ارفع لقطة شاشة لتُصنّف فوراً بين «عشوائيات» و«التجميعات».
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenIngest}
              className="w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              فتح الإضافة الذكية
            </button>
          </div>

          <div className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <Library className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <h2 className="font-display text-2xl font-bold">الاختصارات وملفات JSON</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                انسخ كود تطبيق الاختصارات لسفاري أو ارفع ملف تجميعات JSON أو دفعة لقطات شاشة.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenBrowserCapture}
              className="w-full py-2.5 rounded-xl text-xs font-semibold border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              فتح أداة الاختصارات والرفع
            </button>
          </div>

          <div className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <Share className="w-5 h-5" style={{ color: 'var(--accent)' }} />
              <h2 className="font-display text-2xl font-bold">تصدير وطباعة نص صافي</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                نسخ ومشاركة حتى 150 سؤالاً أو ملخصاً كنص عربي نظيف بدون جداول جاهز للطباعة أو PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenShareExport}
              className="w-full py-2.5 rounded-xl text-xs font-semibold border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              فتح المشاركة والتصدير
            </button>
          </div>
        </div>
      )}

      {/* Section 4: راحة القراءة والحساب */}
      {section === 'comfort' && (
        <div className="surface-card rounded-2xl p-6">
          <ComfortBar
            compact
            theme={theme}
            fontSize={fontSize}
            lineSpacing={lineSpacing}
            focusMode={focusMode}
            onChangeTheme={onChangeTheme}
            onChangeFontSize={onChangeFontSize}
            onChangeLineSpacing={onChangeLineSpacing}
            onToggleFocus={onToggleFocus}
            onSignOut={onSignOut}
            userDisplayName={userDisplayName}
          />
        </div>
      )}
    </div>
  );
}
