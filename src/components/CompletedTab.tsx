import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  CaptureRecord,
  CaptureSourceType,
  Chapter,
  FontSizeScale,
  LineSpacingScale,
  Question,
  Summary,
} from '../types';
import {
  formatQuestionsAsPlainText,
  formatSummariesAsPlainText,
} from '../lib/plainTextExport';

interface CompletedTabProps {
  captures: CaptureRecord[];
  questions: Question[];
  summaries: Summary[];
  chapters: Chapter[];
  activeCaptureId: string | null;
  onSelectCapture: (captureId: string | null) => void;
  onDeleteCapture: (captureId: string) => Promise<void>;
  onOpenSafariTool: () => void;
  onPreparePrint: (title: string, text: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
}

const SOURCE_LABELS: Record<CaptureSourceType, string> = {
  shortcut: 'اختصار سفاري',
  images: 'دفعة صور ولقطات شاشة',
  export: 'ملف تصدير تليجرام',
  paste: 'لصق مباشر',
};

function formatDate(ts: unknown): string {
  if (!ts || typeof ts !== 'object') return '';
  const maybe = ts as { toDate?: () => Date; seconds?: number };
  let date: Date | null = null;
  if (typeof maybe.toDate === 'function') {
    date = maybe.toDate();
  } else if (typeof maybe.seconds === 'number') {
    date = new Date(maybe.seconds * 1000);
  }
  if (!date || Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('ar-SA', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleDateString('ar');
  }
}

export function CompletedTab({
  captures,
  questions,
  summaries,
  chapters,
  activeCaptureId,
  onSelectCapture,
  onDeleteCapture,
  onOpenSafariTool,
  onPreparePrint,
  onNotify,
  fontSize,
  lineSpacing,
}: CompletedTabProps) {
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeCapture = useMemo(
    () => (activeCaptureId ? captures.find((c) => c.id === activeCaptureId) || null : null),
    [captures, activeCaptureId]
  );

  const buildPlainTextForCapture = (cap: CaptureRecord): string => {
    const capQ = questions.filter((q) => q.captureId === cap.id);
    const capS = summaries.filter((s) => s.captureId === cap.id);
    const sections: string[] = [];

    if (capQ.length > 0) {
      sections.push(
        formatQuestionsAsPlainText(capQ, chapters, cap.title, {
          includeAnswers: true,
          includeExplanations: true,
          includeChapterHeaders: true,
          includeSource: false,
        })
      );
    }
    if (capS.length > 0) {
      sections.push(
        formatSummariesAsPlainText(capS, chapters, `${cap.title} — النصوص والملخصات`, false)
      );
    }
    return sections.join('\n\n────────────────────\n\n').trim();
  };

  const handleCopyBatch = async (cap: CaptureRecord) => {
    const text = buildPlainTextForCapture(cap);
    if (!text) {
      onNotify('لا توجد عناصر نصية داخل هذه الدفعة حالياً.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(cap.id);
      onNotify('تم نسخ محتوى الدفعة مرتباً كنص إلى الحافظة.');
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      onNotify('تعذّر النسخ التلقائي للحافظة.', 'error');
    }
  };

  const handlePrintBatch = (cap: CaptureRecord) => {
    const text = buildPlainTextForCapture(cap);
    if (!text) {
      onNotify('لا توجد عناصر للطباعة في هذه الدفعة.', 'error');
      return;
    }
    onPreparePrint(cap.title, text);
  };

  const readingClass = `reading-${fontSize} leading-comfort-${lineSpacing}`;

  // Detail view for one completed batch
  if (activeCapture) {
    const capQuestions = questions.filter((q) => q.captureId === activeCapture.id);
    const capSummaries = summaries.filter((s) => s.captureId === activeCapture.id);
    const needle = search.trim().toLowerCase();
    const visibleQ = needle
      ? capQuestions.filter((q) =>
          `${q.prompt} ${q.correctAnswer} ${q.options.join(' ')} ${q.aiExplanation}`
            .toLowerCase()
            .includes(needle)
        )
      : capQuestions;
    const visibleS = needle
      ? capSummaries.filter((s) =>
          `${s.title} ${s.cleanText} ${s.keyPoints.join(' ')}`.toLowerCase().includes(needle)
        )
      : capSummaries;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setSearch('');
                onSelectCapture(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium hover:underline cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              <ArrowRight className="w-3.5 h-3.5" />
              العودة إلى قائمة «تمت»
            </button>
            <h1 className="font-display text-3xl font-bold">{activeCapture.title}</h1>
            <div
              className="flex flex-wrap items-center gap-2 text-xs tabular-nums"
              style={{ color: 'var(--text-muted)' }}
            >
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--success)' }}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                تمت
              </span>
              <span aria-hidden="true">·</span>
              <span>{SOURCE_LABELS[activeCapture.sourceType] || 'استيراد'}</span>
              <span aria-hidden="true">·</span>
              <span>{capQuestions.length} سؤال وشرح</span>
              {capSummaries.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{capSummaries.length} ملخص</span>
                </>
              )}
              {formatDate(activeCapture.createdAt) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatDate(activeCapture.createdAt)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyBatch(activeCapture)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {copiedId === activeCapture.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedId === activeCapture.id ? 'تم النسخ' : 'نسخ كنص صافي'}
            </button>
            <button
              type="button"
              onClick={() => handlePrintBatch(activeCapture)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium border whitespace-nowrap cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Printer className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              طباعة / PDF
            </button>
          </div>
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث داخل هذه الدفعة..."
            className="w-full pr-10 pl-4 py-2.5 rounded-xl text-sm border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {visibleQ.length === 0 && visibleS.length === 0 ? (
          <div className="surface-card rounded-2xl py-12 px-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            لا توجد عناصر مطابقة للبحث في هذه الدفعة.
          </div>
        ) : (
          <div className="surface-card rounded-2xl p-6 sm:p-8 space-y-6">
            {visibleQ.map((q, idx) => (
              <div
                key={q.id}
                className={`space-y-2 pb-5 ${idx < visibleQ.length - 1 || visibleS.length > 0 ? 'border-b' : ''}`}
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <p className={`font-semibold ${readingClass}`}>
                  <span className="tabular-nums ml-1.5" style={{ color: 'var(--accent)' }}>
                    {idx + 1}.
                  </span>
                  {q.prompt}
                </p>

                {q.options.length > 0 && (
                  <div className={`space-y-1 pr-4 ${readingClass}`} style={{ color: 'var(--text-secondary)' }}>
                    {q.options.map((opt, oIdx) => (
                      <div key={`${q.id}-o-${oIdx}`}>
                        {['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'][oIdx] || oIdx + 1}) {opt}
                      </div>
                    ))}
                  </div>
                )}

                {q.correctAnswer && (
                  <p className={`pr-4 ${readingClass}`}>
                    <strong style={{ color: 'var(--success)' }}>الإجابة / الشرح: </strong>
                    {q.correctAnswer}
                  </p>
                )}

                {q.aiExplanation && (
                  <p
                    className={`pr-4 whitespace-pre-line ${readingClass}`}
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <strong>توضيح: </strong>
                    {q.aiExplanation}
                  </p>
                )}
              </div>
            ))}

            {visibleS.map((s, idx) => (
              <div
                key={s.id}
                className={`space-y-2 pb-5 ${idx < visibleS.length - 1 ? 'border-b' : ''}`}
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <h3 className="font-display text-xl font-bold">{s.title}</h3>
                <p className={`whitespace-pre-line ${readingClass}`}>{s.cleanText}</p>
                {s.keyPoints.length > 0 && (
                  <ul className={`list-disc pr-6 space-y-1 ${readingClass}`} style={{ color: 'var(--text-secondary)' }}>
                    {s.keyPoints.map((pt, i) => (
                      <li key={`${s.id}-p-${i}`}>{pt}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Completed batches list
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold">تمت</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            كل دفعة تلتقطها وتحفظها من تليجرام أو الصور تظهر هنا فور اكتمالها جاهزة للمراجعة والنسخ والطباعة.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSafariTool}
          className="px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
        >
          التقاط دفعة جديدة
        </button>
      </div>

      {captures.length === 0 ? (
        <div className="surface-card rounded-2xl py-16 px-6 text-center space-y-4">
          <h2 className="font-display text-2xl font-bold">لا توجد دفعات مكتملة بعد</h2>
          <p className="text-sm max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            استخدم «أداة سفاري» لالتقاط أكثر من 150 رسالة من قناة تليجرام أو لرفع دفعة صور ولقطات شاشة، وبمجرد الحفظ ستظهر هنا مباشرة بحالة «تمت».
          </p>
          <button
            type="button"
            onClick={onOpenSafariTool}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            فتح أداة سفاري
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {captures.map((cap) => {
            const liveQ = questions.filter((q) => q.captureId === cap.id).length;
            const liveS = summaries.filter((s) => s.captureId === cap.id).length;
            const displayQ = liveQ > 0 ? liveQ : cap.questionCount;
            const displayS = liveS > 0 ? liveS : cap.summaryCount;
            const confirming = confirmDeleteId === cap.id;

            return (
              <article
                key={cap.id}
                className="surface-card rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="inline-flex items-center gap-1 font-semibold"
                      style={{ color: 'var(--success)' }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      تمت
                    </span>
                    <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {SOURCE_LABELS[cap.sourceType] || 'استيراد'}
                    </span>
                    {formatDate(cap.createdAt) && (
                      <>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                        <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {formatDate(cap.createdAt)}
                        </span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectCapture(cap.id)}
                    className="text-right font-display text-2xl font-bold hover:underline cursor-pointer block truncate max-w-full"
                  >
                    {cap.title}
                  </button>

                  <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {displayQ} سؤال وشرح
                    {displayS > 0 ? ` · ${displayS} ملخص` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectCapture(cap.id)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                  >
                    دخول ومشاهدة
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyBatch(cap)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {copiedId === cap.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    نسخ
                  </button>

                  <button
                    type="button"
                    onClick={() => handlePrintBatch(cap)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Printer className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    طباعة
                  </button>

                  {confirming ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteCapture(cap.id);
                          setConfirmDeleteId(null);
                          onNotify('تم حذف السجل من قائمة تمت.');
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
                      >
                        تأكيد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 rounded-lg text-xs cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(cap.id)}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      aria-label="حذف السجل"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
