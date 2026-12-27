import { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import type { Chapter, FontSizeScale, LineSpacingScale, Question, Summary } from '../types';
import { SummariesView } from './SummariesView';

interface RandomTabProps {
  summaries: Summary[];
  noteOnlyQuestions: Question[];
  chapters: Chapter[];
  selectedChapterId: string;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  onOpenIngest: (mode: 'summary' | 'auto') => void;
  onToggleBookmark: (summaryId: string, bookmarked: boolean) => Promise<void>;
  onUpdateSummary: (
    summaryId: string,
    input: {
      chapterId: string;
      subtopic: string;
      title: string;
      cleanText: string;
      keyPoints: string[];
      sourceGroup: string;
    }
  ) => Promise<void>;
  onDeleteSummary: (summaryId: string) => Promise<void>;
  onDeleteNoteOnly: (questionId: string) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function RandomTab({
  summaries,
  noteOnlyQuestions,
  chapters,
  selectedChapterId,
  fontSize,
  lineSpacing,
  onOpenIngest,
  onToggleBookmark,
  onUpdateSummary,
  onDeleteSummary,
  onDeleteNoteOnly,
  onNotify,
}: RandomTabProps) {
  const chapterMap = useMemo(
    () => new Map(chapters.map((c) => [c.id, c.name])),
    [chapters]
  );

  const visibleNotes = useMemo(() => {
    if (selectedChapterId === 'all') return noteOnlyQuestions;
    return noteOnlyQuestions.filter((n) => n.chapterId === selectedChapterId);
  }, [noteOnlyQuestions, selectedChapterId]);

  const readingClass = `reading-${fontSize} leading-comfort-${lineSpacing}`;

  return (
    <div className="space-y-8">
      <SummariesView
        summaries={summaries}
        chapters={chapters}
        selectedChapterId={selectedChapterId}
        fontSize={fontSize}
        lineSpacing={lineSpacing}
        onOpenIngest={onOpenIngest}
        onToggleBookmark={onToggleBookmark}
        onUpdateSummary={onUpdateSummary}
        onDeleteSummary={onDeleteSummary}
        onNotify={onNotify}
      />

      {/* Legacy text-only notes/screenshot explanations kept strictly independent from MCQs (التجميعات) */}
      {visibleNotes.length > 0 && (
        <section className="space-y-4 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold">معلومات ونصوص مصوّرة مضافة</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              محتوى مستقل عن «التجميعات» (ليست أسئلة أ/ب/ج/د)، مرتب هنا حسب باب الدين.
            </p>
          </div>
          <div className="space-y-3">
            {visibleNotes.map((n) => (
              <article key={n.id} className="surface-card rounded-2xl p-5 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>{chapterMap.get(n.chapterId) || 'باب عام'}</span>
                    {n.subtopic && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{n.subtopic}</span>
                      </>
                    )}
                    {n.sourceGroup && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{n.sourceGroup}</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteNoteOnly(n.id);
                      onNotify('تم حذف الملاحظة.');
                    }}
                    className="p-1.5 rounded-lg cursor-pointer shrink-0"
                    style={{ color: 'var(--text-muted)' }}
                    aria-label="حذف الملاحظة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className={`whitespace-pre-line font-medium ${readingClass}`}>{n.prompt}</p>
                {n.correctAnswer && (
                  <p className={`whitespace-pre-line ${readingClass}`} style={{ color: 'var(--text-secondary)' }}>
                    {n.correctAnswer}
                  </p>
                )}
                {n.aiExplanation && (
                  <p className={`whitespace-pre-line ${readingClass}`} style={{ color: 'var(--text-secondary)' }}>
                    {n.aiExplanation}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
