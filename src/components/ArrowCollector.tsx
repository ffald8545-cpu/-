import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  ClipboardPaste,
  FileUp,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CaptureSourceType,
  Chapter,
  IngestedQuestionDraft,
  IngestedSummaryDraft,
  IngestMode,
  Question,
} from '../types';
import { ingestTelegramContent } from '../lib/ai';
import {
  chunkTextForAi,
  parseTelegramExportContent,
  type TelegramMessageChunk,
} from '../lib/telegramExport';
import { computeTokenSimilarity, normalizeArabicText } from '../lib/validation';

const MAX_COLLECT_ITEMS = 300;

interface ArrowCollectorProps {
  open: boolean;
  onToggleOpen: (open: boolean) => void;
  chapters: Chapter[];
  activeChapterId: string;
  existingQuestions: Question[];
  onSaveBatch: (
    questions: IngestedQuestionDraft[],
    summaries: IngestedSummaryDraft[],
    meta?: { title?: string; chapterId?: string; sourceType?: CaptureSourceType }
  ) => Promise<{ savedQuestions: number; savedSummaries: number; captureId?: string }>;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

async function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّرت قراءة الصورة.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const img = new Image();
      img.onerror = () => resolve(result);
      img.onload = () => {
        const maxSide = 1600;
        let { width, height } = img;
        if (width <= maxSide && height <= maxSide && file.size <= 1_800_000) {
          resolve(result);
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export function ArrowCollector({
  open,
  onToggleOpen,
  chapters,
  activeChapterId,
  existingQuestions,
  onSaveBatch,
  onNotify,
}: ArrowCollectorProps) {
  const [targetChapterId, setTargetChapterId] = useState<string>(
    activeChapterId !== 'all' ? activeChapterId : 'auto'
  );
  const [mode, setMode] = useState<IngestMode>('all_as_questions');
  const [sourceGroup, setSourceGroup] = useState('');
  const [rawText, setRawText] = useState('');
  const [imagePreview, setImagePreview] = useState('');
  const [parsedExport, setParsedExport] = useState<TelegramMessageChunk[]>([]);
  const [exportBatchIndex, setExportBatchIndex] = useState(0);
  const [exportFileName, setExportFileName] = useState('');

  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');

  const [reviewQ, setReviewQ] = useState<IngestedQuestionDraft[]>([]);
  const [reviewS, setReviewS] = useState<IngestedSummaryDraft[]>([]);
  const [saving, setSaving] = useState(false);

  // Pull/drag arrow state (on the left edge in RTL)
  const dragStartXRef = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const exportInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeChapterId !== 'all') {
      setTargetChapterId(activeChapterId);
    }
  }, [activeChapterId]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartXRef.current === null) return;
    // Pulling inward from the left edge means moving right (+deltaX)
    const delta = Math.max(0, Math.min(96, e.clientX - dragStartXRef.current));
    setDragOffset(delta);
  };

  const handlePointerUp = () => {
    if (dragStartXRef.current === null) return;
    const pulled = dragOffset;
    dragStartXRef.current = null;
    setDragOffset(0);
    // Open either on pull (> 28px) or simple click/tap
    if (pulled >= 0) {
      onToggleOpen(true);
    }
  };

  const handlePasteFromClipboard = async () => {
    setError('');
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError('الحافظة فارغة حالياً. انسخ رسائل من تليجرام ثم اضغط هنا.');
        return;
      }
      setRawText((prev) => (prev ? `${prev}\n\n${text}` : text));
      onNotify('تم لصق المحتوى من الحافظة.');
    } catch {
      setError('لم يسمح المتصفح بقراءة الحافظة تلقائياً. الصق مباشرة داخل المربع (Ctrl+V).');
    }
  };

  const handleExportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const messages = parseTelegramExportContent(file.name, text);
      if (messages.length === 0) {
        setError('لم يتم العثور على رسائل نصية داخل الملف المرفق.');
        return;
      }
      setParsedExport(messages);
      setExportBatchIndex(0);
      setExportFileName(file.name);
      onNotify(`تمت قراءة ${messages.length} رسالة من الملف.`);
    } catch {
      setError('تعذّرت قراءة ملف التصدير. تأكد أنه ملف result.json أو .txt.');
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setError('');
    try {
      const dataUrl = await compressImage(file);
      setImagePreview(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الصورة.');
    }
  };

  const totalBatches =
    parsedExport.length > 0 ? Math.ceil(parsedExport.length / MAX_COLLECT_ITEMS) : 0;

  const handleCollect = async () => {
    setError('');
    setReviewQ([]);
    setReviewS([]);

    const preferredChapterId = targetChapterId !== 'auto' ? targetChapterId : undefined;
    const collectedQ: IngestedQuestionDraft[] = [];
    const collectedS: IngestedSummaryDraft[] = [];

    let textChunks: string[] = [];
    if (parsedExport.length > 0) {
      const start = exportBatchIndex * MAX_COLLECT_ITEMS;
      const slice = parsedExport.slice(start, start + MAX_COLLECT_ITEMS);
      textChunks = chunkTextForAi(slice, MAX_COLLECT_ITEMS, 9000);
    } else if (rawText.trim()) {
      const splitMessages = parseTelegramExportContent('paste.txt', rawText);
      textChunks = chunkTextForAi(splitMessages, MAX_COLLECT_ITEMS, 9000);
    }

    if (textChunks.length === 0 && !imagePreview) {
      setError('الصق رسائل من تليجرام، أو ارفع ملف تصدير، أو أرفق لقطة شاشة.');
      return;
    }

    setProcessing(true);
    try {
      const totalSteps = textChunks.length + (imagePreview ? 1 : 0);
      let stepNum = 0;

      const knownNorms = new Set(existingQuestions.map((q) => q.normalizedText));

      const processChunk = async (chunkText: string, img?: string) => {
        stepNum += 1;
        setProgressText(`جارٍ جمع وتصنيف الدفعة ${stepNum} من ${totalSteps}...`);
        const res = await ingestTelegramContent({
          rawText: chunkText,
          imageDataUrl: img,
          mode,
          sourceGroup: sourceGroup.trim() || exportFileName,
          preferredChapterId,
          chapters,
          existingQuestions,
        });

        for (const q of res.questions) {
          if (collectedQ.length + collectedS.length >= MAX_COLLECT_ITEMS) break;
          const norm = normalizeArabicText(q.prompt);
          const dupInBatch = collectedQ.some(
            (x) =>
              normalizeArabicText(x.prompt) === norm ||
              computeTokenSimilarity(normalizeArabicText(x.prompt), norm) >= 0.85
          );
          const dupInDb =
            knownNorms.has(norm) ||
            existingQuestions.some(
              (ex) => computeTokenSimilarity(ex.normalizedText, norm) >= 0.85
            );
          const isDup = dupInBatch || dupInDb || Boolean(q.possibleDuplicateOfId);

          collectedQ.push({
            tempId: `cq-${Date.now()}-${collectedQ.length}`,
            include: !isDup,
            prompt: q.prompt,
            options: q.options,
            correctAnswer: q.correctAnswer,
            chapterId: preferredChapterId || q.chapterId,
            subtopic: q.subtopic,
            sourceGroup: q.sourceGroup || sourceGroup.trim(),
            possibleDuplicateOfId: isDup ? q.possibleDuplicateOfId || 'local' : '',
            duplicateReason: dupInBatch
              ? 'مكرر داخل نفس الدفعة.'
              : dupInDb
              ? 'موجود مسبقاً في مكتبتك.'
              : q.duplicateReason,
            exactDuplicate: dupInDb || dupInBatch,
          });
        }

        for (const s of res.summaries) {
          if (collectedQ.length + collectedS.length >= MAX_COLLECT_ITEMS) break;
          collectedS.push({
            tempId: `cs-${Date.now()}-${collectedS.length}`,
            include: true,
            title: s.title,
            cleanText: s.cleanText,
            keyPoints: s.keyPoints,
            originalText: s.originalText || chunkText.slice(0, 6000),
            chapterId: preferredChapterId || s.chapterId,
            subtopic: s.subtopic,
            sourceGroup: s.sourceGroup || sourceGroup.trim(),
          });
        }
      };

      for (const chunk of textChunks) {
        if (collectedQ.length + collectedS.length >= MAX_COLLECT_ITEMS) break;
        await processChunk(chunk);
      }
      if (imagePreview && collectedQ.length + collectedS.length < MAX_COLLECT_ITEMS) {
        await processChunk('', imagePreview);
      }

      if (collectedQ.length === 0 && collectedS.length === 0) {
        setError('لم يتم العثور على أسئلة أو ملخصات واضحة في هذا المحتوى.');
        return;
      }

      setReviewQ(collectedQ);
      setReviewS(collectedS);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء الجمع الذكي.');
    } finally {
      setProcessing(false);
      setProgressText('');
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const sourceType: CaptureSourceType =
        parsedExport.length > 0
          ? 'export'
          : imagePreview && !rawText.trim()
          ? 'images'
          : 'paste';
      await onSaveBatch(reviewQ, reviewS, {
        title: sourceGroup.trim() || exportFileName || undefined,
        chapterId: targetChapterId !== 'auto' ? targetChapterId : '',
        sourceType,
      });
      setReviewQ([]);
      setReviewS([]);
      setRawText('');
      setImagePreview('');
      onToggleOpen(false);
    } catch {
      setError('تعذّر حفظ العناصر. حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const activeChapterName =
    targetChapterId === 'auto'
      ? 'تصنيف تلقائي حسب أبواب الدين'
      : chapters.find((c) => c.id === targetChapterId)?.name || 'المبحث الحالي';

  const selectedCount =
    reviewQ.filter((q) => q.include).length + reviewS.filter((s) => s.include).length;

  return (
    <>
      {/* Draggable pull arrow handle on the left edge */}
      {!open && (
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          aria-label="اسحب السهم لفتح جامِع المباحث (أكثر من 150 سؤالاً)"
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-text)',
            transform: `translate(${dragOffset}px, -50%)`,
            touchAction: 'none',
          }}
          className="no-print fixed left-0 top-1/2 z-40 py-4 pl-2.5 pr-3 rounded-r-2xl flex flex-col items-center gap-1.5 shadow-sm cursor-grab active:cursor-grabbing select-none"
        >
          <ChevronRight className="w-5 h-5" />
          <span
            className="text-[11px] font-bold tracking-tight tabular-nums"
            style={{ writingMode: 'vertical-rl' }}
          >
            اسحب · +150
          </span>
        </button>
      )}

      {/* Slide-out Collector Drawer */}
      {open && (
        <div className="no-print fixed inset-0 z-50 flex justify-start bg-black/40" dir="ltr">
          <div
            dir="rtl"
            className="w-full max-w-md h-full flex flex-col border-r"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {/* Drawer Header */}
            <div
              className="px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="space-y-0.5 min-w-0">
                <h2 className="font-display text-xl font-bold">ساحب المباحث · جمع +150</h2>
                <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                  الوجهة: {activeChapterName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onToggleOpen(false)}
                className="p-2 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {reviewQ.length === 0 && reviewS.length === 0 ? (
                <>
                  {/* Target chapter lock */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">جمع في المبحث / الباب</label>
                    <select
                      value={targetChapterId}
                      onChange={(e) => setTargetChapterId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl text-sm border"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <option value="auto">تصنيف تلقائي ذكي بين جميع الأبواب</option>
                      {chapters.map((c) => (
                        <option key={c.id} value={c.id}>
                          تثبيت في: {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Mode */}
                  <div
                    className="grid grid-cols-3 p-1 rounded-xl text-xs"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    {([
                      { value: 'all_as_questions', label: 'الكل كأسئلة' },
                      { value: 'auto', label: 'تلقائي' },
                      { value: 'summary', label: 'ملخصات' },
                    ] as const).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setMode(opt.value)}
                        className="py-1.5 rounded-lg font-medium cursor-pointer"
                        style={
                          mode === opt.value
                            ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Quick action buttons */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handlePasteFromClipboard}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      لصق من الحافظة
                    </button>

                    <button
                      type="button"
                      onClick={() => exportInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-medium border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <FileUp className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                      ملف تليجرام JSON
                    </button>
                    <input
                      ref={exportInputRef}
                      type="file"
                      accept=".json,.txt,application/json,text/plain"
                      onChange={handleExportFile}
                      className="hidden"
                    />
                  </div>

                  {/* Telegram Export Range Picker */}
                  {parsedExport.length > 0 && (
                    <div
                      className="rounded-xl p-3.5 border space-y-2 text-xs"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        borderColor: 'var(--accent)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                          {exportFileName} ({parsedExport.length} رسالة)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setParsedExport([]);
                            setExportFileName('');
                            if (exportInputRef.current) exportInputRef.current.value = '';
                          }}
                          className="p-1 cursor-pointer"
                          style={{ color: 'var(--text-secondary)' }}
                          aria-label="إزالة الملف"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {totalBatches > 1 && (
                        <select
                          value={exportBatchIndex}
                          onChange={(e) => setExportBatchIndex(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 rounded-lg border text-xs"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {Array.from({ length: totalBatches }).map((_, i) => {
                            const start = i * MAX_COLLECT_ITEMS + 1;
                            const end = Math.min(parsedExport.length, (i + 1) * MAX_COLLECT_ITEMS);
                            return (
                              <option key={i} value={i}>
                                الدفعة {i + 1}: الرسائل {start} إلى {end}
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </div>
                  )}

                  {/* Raw paste area */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium">
                      أو الصق رسائل القروب هنا مباشرة
                    </label>
                    <textarea
                      rows={7}
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      placeholder="انسخ أكثر من 150 رسالة من تليجرام والصقها هنا..."
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm border leading-relaxed"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  {/* Image drop/pick */}
                  <div>
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleImageFile}
                      className="hidden"
                    />
                    {imagePreview ? (
                      <div
                        className="rounded-xl p-2.5 border flex items-center justify-between gap-2"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <img
                          src={imagePreview}
                          alt="صورة مرفقة"
                          className="w-14 h-14 rounded-lg object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setImagePreview('')}
                          className="text-xs px-2.5 py-1.5 rounded-lg cursor-pointer"
                          style={{ color: 'var(--danger)' }}
                        >
                          إزالة
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="w-full py-3 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs cursor-pointer"
                        style={{
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <ImagePlus className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                        إرفاق لقطة شاشة
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={sourceGroup}
                    onChange={(e) => setSourceGroup(e.target.value)}
                    maxLength={120}
                    placeholder="اسم القروب (اختياري)"
                    className="w-full px-3.5 py-2 rounded-xl text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span style={{ color: 'var(--text-muted)' }}>
                      جاهز للحفظ: {reviewQ.length} سؤال · {reviewS.length} ملخص
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReviewQ([]);
                        setReviewS([]);
                      }}
                      className="hover:underline cursor-pointer"
                      style={{ color: 'var(--accent)' }}
                    >
                      تعديل الإدخال
                    </button>
                  </div>

                  {reviewQ.map((q) => (
                    <label
                      key={q.tempId}
                      className="block rounded-xl p-3 border space-y-1 cursor-pointer text-xs"
                      style={{
                        backgroundColor: q.possibleDuplicateOfId
                          ? 'var(--warning-soft)'
                          : 'var(--bg-canvas)',
                        borderColor: q.include ? 'var(--accent)' : 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={q.include}
                          onChange={(e) =>
                            setReviewQ((prev) =>
                              prev.map((item) =>
                                item.tempId === q.tempId
                                  ? { ...item, include: e.target.checked }
                                  : item
                              )
                            )
                          }
                          className="mt-0.5 accent-[#146c5b]"
                        />
                        <div className="space-y-1 min-w-0">
                          <div className="font-semibold leading-snug line-clamp-2">{q.prompt}</div>
                          {q.possibleDuplicateOfId && (
                            <div style={{ color: 'var(--warning)' }}>
                              مكرر مستبعد: {q.duplicateReason}
                            </div>
                          )}
                        </div>
                      </div>
                    </label>
                  ))}

                  {reviewS.map((s) => (
                    <label
                      key={s.tempId}
                      className="block rounded-xl p-3 border space-y-1 cursor-pointer text-xs"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: s.include ? 'var(--accent)' : 'var(--border-hairline)',
                      }}
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={s.include}
                          onChange={(e) =>
                            setReviewS((prev) =>
                              prev.map((item) =>
                                item.tempId === s.tempId
                                  ? { ...item, include: e.target.checked }
                                  : item
                              )
                            )
                          }
                          className="mt-0.5 accent-[#146c5b]"
                        />
                        <div className="space-y-1 min-w-0">
                          <div className="font-semibold">{s.title}</div>
                          <div className="line-clamp-2" style={{ color: 'var(--text-secondary)' }}>
                            {s.cleanText}
                          </div>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}

              {progressText && (
                <div
                  className="rounded-xl p-3 text-xs flex items-center gap-2"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{progressText}</span>
                </div>
              )}

              {error && (
                <p
                  className="text-xs px-3 py-2.5 rounded-xl"
                  style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  {error}
                </p>
              )}
            </div>

            {/* Footer */}
            <div
              className="px-5 py-4 border-t shrink-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {reviewQ.length === 0 && reviewS.length === 0 ? (
                <button
                  type="button"
                  onClick={handleCollect}
                  disabled={processing}
                  className="w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  {processing && <Loader2 className="w-4 h-4 animate-spin" />}
                  {processing ? 'جارٍ الجمع والتنظيم...' : 'جمع وترتيب (+150)'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || selectedCount === 0}
                  className="w-full py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {saving ? 'جارٍ الحفظ...' : `حفظ المحدد (${selectedCount})`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
