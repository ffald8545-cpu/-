import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Printer,
  Share,
  X,
} from 'lucide-react';
import type { ActiveTab, Chapter, Question, Summary } from '../types';
import {
  downloadPlainTextFile,
  EXPORT_BATCH_SIZE,
  formatQuestionsAsPlainText,
  formatSummariesAsPlainText,
} from '../lib/plainTextExport';

interface ShareExportModalProps {
  open: boolean;
  onClose: () => void;
  activeTab: ActiveTab;
  chapters: Chapter[];
  selectedChapterId: string;
  questions: Question[];
  summaries: Summary[];
  onPreparePrint: (title: string, text: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function ShareExportModal({
  open,
  onClose,
  activeTab,
  chapters,
  selectedChapterId,
  questions,
  summaries,
  onPreparePrint,
  onNotify,
}: ShareExportModalProps) {
  const [contentKind, setContentKind] = useState<'questions' | 'summaries'>(
    activeTab === 'random' ? 'summaries' : 'questions'
  );
  const [chapterScope, setChapterScope] = useState<string>(selectedChapterId);
  const [batchIndex, setBatchIndex] = useState(0);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [includeExplanations, setIncludeExplanations] = useState(true);
  const [includeChapterHeaders, setIncludeChapterHeaders] = useState(true);
  const [includeSource, setIncludeSource] = useState(false);
  const [copied, setCopied] = useState(false);

  const chapterMap = useMemo(() => {
    const map = new Map<string, Chapter>();
    for (const c of chapters) map.set(c.id, c);
    return map;
  }, [chapters]);

  const scopedQuestions = useMemo(() => {
    return chapterScope === 'all'
      ? questions
      : questions.filter((q) => q.chapterId === chapterScope);
  }, [questions, chapterScope]);

  const scopedSummaries = useMemo(() => {
    return chapterScope === 'all'
      ? summaries
      : summaries.filter((s) => s.chapterId === chapterScope);
  }, [summaries, chapterScope]);

  const totalItems =
    contentKind === 'questions' ? scopedQuestions.length : scopedSummaries.length;
  const totalBatches = Math.max(1, Math.ceil(totalItems / EXPORT_BATCH_SIZE));
  const safeBatchIndex = Math.min(batchIndex, totalBatches - 1);
  const startOffset = safeBatchIndex * EXPORT_BATCH_SIZE;

  const scopeLabel =
    chapterScope === 'all'
      ? 'جميع الأبواب'
      : chapterMap.get(chapterScope)?.name || 'المبحث المختار';

  const documentTitle =
    contentKind === 'questions'
      ? `تجميعات الأسئلة — ${scopeLabel}${totalBatches > 1 ? ` (دفعة ${safeBatchIndex + 1})` : ''}`
      : `ملخصات القروبات المرتبة — ${scopeLabel}${totalBatches > 1 ? ` (دفعة ${safeBatchIndex + 1})` : ''}`;

  const formattedText = useMemo(() => {
    if (contentKind === 'questions') {
      const slice = scopedQuestions.slice(startOffset, startOffset + EXPORT_BATCH_SIZE);
      return formatQuestionsAsPlainText(slice, chapters, documentTitle, {
        includeAnswers,
        includeExplanations,
        includeChapterHeaders,
        includeSource,
        startNumber: startOffset + 1,
      });
    }
    const slice = scopedSummaries.slice(startOffset, startOffset + EXPORT_BATCH_SIZE);
    return formatSummariesAsPlainText(slice, chapters, documentTitle, includeSource);
  }, [
    contentKind,
    scopedQuestions,
    scopedSummaries,
    startOffset,
    chapters,
    documentTitle,
    includeAnswers,
    includeExplanations,
    includeChapterHeaders,
    includeSource,
  ]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!formattedText) return;
    try {
      await navigator.clipboard.writeText(formattedText);
      setCopied(true);
      onNotify('تم نسخ الأسئلة المرتبة كنص إلى الحافظة.');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify('تعذّر النسخ التلقائي. يمكنك تحديد النص في المعاينة ونسخه يدوياً.', 'error');
    }
  };

  const handleNativeShare = async () => {
    if (!formattedText) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: documentTitle,
          text: formattedText,
        });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    await handleCopy();
  };

  const handleDownload = () => {
    if (!formattedText) return;
    const count = Math.min(EXPORT_BATCH_SIZE, Math.max(0, totalItems - startOffset));
    const fileName = `${scopeLabel}-${contentKind === 'questions' ? 'اسئلة' : 'ملخصات'}-${count}.txt`;
    downloadPlainTextFile(fileName, formattedText);
    onNotify('تم تنزيل الملف النصي المرتب بنجاح.');
  };

  const handlePrint = () => {
    if (!formattedText) return;
    onPreparePrint(documentTitle, formattedText);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 no-print">
      <div className="surface-card rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <Share className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <h2 className="font-display text-2xl font-bold">مشاركة ونسخ للطباعة</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            تُرتَّب حتى 150 مسألة كنص عربي صافي بدون جداول، جاهزة للنسخ إلى الحافظة أو الملاحظات
            أو الطباعة المباشرة على الورق.
          </p>

          {/* Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="grid grid-cols-2 p-1 rounded-xl text-xs"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              <button
                type="button"
                onClick={() => {
                  setContentKind('questions');
                  setBatchIndex(0);
                }}
                className="py-2 rounded-lg font-medium cursor-pointer"
                style={
                  contentKind === 'questions'
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                التجميعات ({questions.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setContentKind('summaries');
                  setBatchIndex(0);
                }}
                className="py-2 rounded-lg font-medium cursor-pointer"
                style={
                  contentKind === 'summaries'
                    ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                    : { color: 'var(--text-secondary)' }
                }
              >
                العشوائيات ({summaries.length})
              </button>
            </div>

            <select
              value={chapterScope}
              onChange={(e) => {
                setChapterScope(e.target.value);
                setBatchIndex(0);
              }}
              className="px-3 py-2 rounded-xl text-sm border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="all">جميع الأبواب</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {totalBatches > 1 && (
            <select
              value={safeBatchIndex}
              onChange={(e) => setBatchIndex(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl text-xs border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {Array.from({ length: totalBatches }).map((_, i) => {
                const start = i * EXPORT_BATCH_SIZE + 1;
                const end = Math.min(totalItems, (i + 1) * EXPORT_BATCH_SIZE);
                return (
                  <option key={i} value={i}>
                    الدفعة {i + 1}: من {start} إلى {end}
                  </option>
                );
              })}
            </select>
          )}

          {/* Checkboxes */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            {contentKind === 'questions' && (
              <>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeAnswers}
                    onChange={(e) => setIncludeAnswers(e.target.checked)}
                    className="accent-[#146c5b]"
                  />
                  تضمين الإجابات
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeExplanations}
                    onChange={(e) => setIncludeExplanations(e.target.checked)}
                    className="accent-[#146c5b]"
                  />
                  تضمين الشرح المبسط
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeChapterHeaders}
                    onChange={(e) => setIncludeChapterHeaders(e.target.checked)}
                    className="accent-[#146c5b]"
                  />
                  تقسيم حسب الأبواب
                </label>
              </>
            )}
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSource}
                onChange={(e) => setIncludeSource(e.target.checked)}
                className="accent-[#146c5b]"
              />
              ذكر اسم القروب
            </label>
          </div>

          {/* Plain-text Preview */}
          {formattedText ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                <span>معاينة النص المرتب (بدون جداول)</span>
                <span className="tabular-nums">
                  {Math.min(EXPORT_BATCH_SIZE, totalItems - startOffset)} عنصر
                </span>
              </div>
              <textarea
                readOnly
                rows={10}
                value={formattedText}
                className="w-full px-4 py-3 rounded-xl text-sm border leading-relaxed select-all"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          ) : (
            <div
              className="rounded-xl py-10 px-4 text-center text-sm border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-muted)',
              }}
            >
              لا توجد عناصر في هذا القسم حالياً للنسخ أو الطباعة.
            </div>
          )}
        </div>

        {/* Actions Footer — Safari Share Sheet style */}
        <div
          className="px-6 py-4 border-t grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={handleCopy}
            disabled={!formattedText}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-45"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'تم النسخ' : 'نسخ للحافظة'}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            disabled={!formattedText}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border cursor-pointer disabled:opacity-45"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Printer className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            طباعة / PDF
          </button>

          <button
            type="button"
            onClick={handleDownload}
            disabled={!formattedText}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border cursor-pointer disabled:opacity-45"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Download className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            تنزيل نص (.txt)
          </button>

          <button
            type="button"
            onClick={handleNativeShare}
            disabled={!formattedText}
            className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border cursor-pointer disabled:opacity-45"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Share className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            مشاركة
          </button>
        </div>
      </div>
    </div>
  );
}
