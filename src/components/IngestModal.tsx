import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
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
import { computeTokenSimilarity, normalizeArabicText } from '../lib/validation';

interface IngestModalProps {
  initialMode: IngestMode;
  chapters: Chapter[];
  existingQuestions: Question[];
  onClose: () => void;
  onSaveBatch: (
    questions: IngestedQuestionDraft[],
    summaries: IngestedSummaryDraft[],
    meta?: { title?: string; chapterId?: string; sourceType?: CaptureSourceType }
  ) => Promise<{ savedQuestions: number; savedSummaries: number; captureId?: string }>;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّرت قراءة ملف الصورة.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('ملف الصورة غير صالح.'));
        return;
      }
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

export function IngestModal({
  initialMode,
  chapters,
  existingQuestions,
  onClose,
  onSaveBatch,
}: IngestModalProps) {
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [mode, setMode] = useState<IngestMode>(initialMode);
  const [rawText, setRawText] = useState('');
  const [sourceGroup, setSourceGroup] = useState('');
  const [imagePreview, setImagePreview] = useState<string>('');
  const [imageName, setImageName] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [questionDrafts, setQuestionDrafts] = useState<IngestedQuestionDraft[]>([]);
  const [summaryDrafts, setSummaryDrafts] = useState<IngestedSummaryDraft[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('يرجى اختيار صورة (PNG أو JPG أو WebP) مثل لقطات شاشة تليجرام.');
      return;
    }
    setError('');
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setImagePreview(dataUrl);
      setImageName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الصورة.');
    }
  };

  const handleAnalyze = async () => {
    if (!rawText.trim() && !imagePreview) {
      setError('الصق نصاً من تليجرام أو ارفع لقطة شاشة أولاً.');
      return;
    }
    setAnalyzing(true);
    setError('');
    try {
      const res = await ingestTelegramContent({
        rawText: rawText.trim(),
        imageDataUrl: imagePreview || undefined,
        mode,
        sourceGroup: sourceGroup.trim(),
        chapters,
        existingQuestions,
      });

      const qDrafts: IngestedQuestionDraft[] = res.questions.map((q, idx) => {
        const norm = normalizeArabicText(q.prompt);
        const exactMatch = existingQuestions.find(
          (ex) => ex.normalizedText === norm || computeTokenSimilarity(ex.normalizedText, norm) >= 0.85
        );
        const isDuplicate = Boolean(exactMatch || q.possibleDuplicateOfId);
        return {
          tempId: `qd-${Date.now()}-${idx}`,
          include: !isDuplicate,
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer,
          chapterId: q.chapterId,
          subtopic: q.subtopic,
          sourceGroup: q.sourceGroup || sourceGroup.trim(),
          possibleDuplicateOfId: exactMatch?.id || q.possibleDuplicateOfId,
          duplicateReason: exactMatch
            ? 'يشبه سؤالاً محفوظاً مسبقاً في مكتبتك.'
            : q.duplicateReason,
          exactDuplicate: Boolean(exactMatch),
        };
      });

      const sDrafts: IngestedSummaryDraft[] = res.summaries.map((s, idx) => ({
        tempId: `sd-${Date.now()}-${idx}`,
        include: true,
        title: s.title,
        cleanText: s.cleanText,
        keyPoints: s.keyPoints,
        originalText: s.originalText || rawText.trim(),
        chapterId: s.chapterId,
        subtopic: s.subtopic,
        sourceGroup: s.sourceGroup || sourceGroup.trim(),
      }));

      if (qDrafts.length === 0 && sDrafts.length === 0) {
        setError('لم يتم العثور على أسئلة أو ملخصات واضحة في المحتوى. جرّب توضيح النص أو اختيار وضع آخر.');
        return;
      }

      setQuestionDrafts(qDrafts);
      setSummaryDrafts(sDrafts);
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحليل المحتوى حالياً.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    setError('');
    try {
      const sourceType: CaptureSourceType =
        imagePreview && !rawText.trim() ? 'images' : 'paste';
      await onSaveBatch(questionDrafts, summaryDrafts, {
        title: sourceGroup.trim() || imageName || undefined,
        sourceType,
      });
      onClose();
    } catch {
      setError('تعذّر حفظ العناصر المختارة. حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const selectedQCount = questionDrafts.filter((q) => q.include).length;
  const selectedSCount = summaryDrafts.filter((s) => s.include).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50">
      <div className="surface-card rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-3">
            {step === 'review' && (
              <button
                type="button"
                onClick={() => setStep('input')}
                className="p-1.5 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="العودة للإدخال"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <h2 className="font-display text-2xl font-bold">
              {step === 'input' ? 'إضافة ذكية من تليجرام' : 'مراجعة قبل الحفظ'}
            </h2>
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
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {step === 'input' ? (
            <>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                الصق رسائل مبعثرة من قروباتك أو ارفع لقطة شاشة. سيفصل التطبيق الأسئلة عن الملخصات،
                يعيد صياغة الملخصات بنص عربي سلس وواضح، ويكتشف المكرر، ويصنّف كل شيء وفق أبواب الدين.
              </p>

              {/* Mode selector */}
              <div
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl"
                style={{ backgroundColor: 'var(--bg-subtle)' }}
              >
                {([
                  { value: 'all_as_questions', label: 'الكل كأسئلة ومراجعة' },
                  { value: 'auto', label: 'فرز تلقائي ذكي' },
                  { value: 'questions', label: 'تجميعات وأسئلة' },
                  { value: 'summary', label: 'ملخص قروبات متبعثرة' },
                ] as const).map((opt) => {
                  const active = mode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setMode(opt.value)}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer"
                      style={
                        active
                          ? { backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }
                          : { color: 'var(--text-secondary)' }
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium">اسم القروب أو المصدر (اختياري)</label>
                <input
                  type="text"
                  value={sourceGroup}
                  onChange={(e) => setSourceGroup(e.target.value)}
                  maxLength={120}
                  placeholder="مثال: قروب تجميعات الفقه — المستوى الثالث"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium">
                  النص المنسوخ من تليجرام
                </label>
                <textarea
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="الصق هنا رسائل تليجرام، أسئلة تجميعات، أو ملخصات مبعثرة كما هي..."
                  className="w-full px-4 py-3 rounded-xl text-sm border leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {/* Screenshot Upload */}
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {imagePreview ? (
                  <div
                    className="rounded-xl p-3 border flex items-center justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={imagePreview}
                        alt="معاينة لقطة الشاشة"
                        className="w-16 h-16 rounded-lg object-cover border shrink-0"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      />
                      <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                        {imageName || 'صورة مرفقة'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setImagePreview('');
                        setImageName('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: 'var(--danger)' }}
                      aria-label="إزالة الصورة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-4 px-4 rounded-xl border border-dashed flex items-center justify-center gap-2 text-sm cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-secondary)',
                      backgroundColor: 'var(--bg-canvas)',
                    }}
                  >
                    <ImagePlus className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                    أو ارفع لقطة شاشة / صورة من تليجرام
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-6">
              {/* Review Summary bar */}
              <div className="text-xs tabular-nums flex flex-wrap items-center gap-2" style={{ color: 'var(--text-muted)' }}>
                <span>تم استخراج {questionDrafts.length} سؤال</span>
                <span aria-hidden="true">·</span>
                <span>{summaryDrafts.length} ملخص منظم</span>
                <span aria-hidden="true">·</span>
                <span>المكررات مُستبعدة افتراضياً لتتأكد منها</span>
              </div>

              {/* Extracted Questions */}
              {questionDrafts.length > 0 && (
                <section className="space-y-3">
                  <h3 className="font-display text-xl font-bold">
                    التجميعات والأسئلة ({selectedQCount}/{questionDrafts.length})
                  </h3>

                  {questionDrafts.map((q) => (
                    <div
                      key={q.tempId}
                      className="rounded-xl p-4 border space-y-3"
                      style={{
                        backgroundColor: q.possibleDuplicateOfId
                          ? 'var(--warning-soft)'
                          : 'var(--bg-canvas)',
                        borderColor: q.include ? 'var(--accent)' : 'var(--border-hairline)',
                        opacity: q.include ? 1 : 0.72,
                      }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={q.include}
                            onChange={(e) =>
                              setQuestionDrafts((prev) =>
                                prev.map((item) =>
                                  item.tempId === q.tempId
                                    ? { ...item, include: e.target.checked }
                                    : item
                                )
                              )
                            }
                            className="w-4 h-4 accent-[#146c5b]"
                          />
                          حفظ في التجميعات
                        </label>

                        <select
                          value={q.chapterId}
                          onChange={(e) =>
                            setQuestionDrafts((prev) =>
                              prev.map((item) =>
                                item.tempId === q.tempId
                                  ? { ...item, chapterId: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="px-2.5 py-1 rounded-lg text-xs border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {chapters.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {q.possibleDuplicateOfId && (
                        <div
                          className="flex items-center gap-2 text-xs font-medium"
                          style={{ color: 'var(--warning)' }}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>مكرر محتمل: {q.duplicateReason}</span>
                        </div>
                      )}

                      <textarea
                        rows={2}
                        value={q.prompt}
                        onChange={(e) =>
                          setQuestionDrafts((prev) =>
                            prev.map((item) =>
                              item.tempId === q.tempId
                                ? { ...item, prompt: e.target.value }
                                : item
                            )
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg text-sm border"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />

                      {q.options.length > 0 && (
                        <div className="text-xs space-y-1" style={{ color: 'var(--text-secondary)' }}>
                          {q.options.map((opt, idx) => (
                            <div key={`${q.tempId}-o-${idx}`}>• {opt}</div>
                          ))}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={q.correctAnswer}
                          onChange={(e) =>
                            setQuestionDrafts((prev) =>
                              prev.map((item) =>
                                item.tempId === q.tempId
                                  ? { ...item, correctAnswer: e.target.value }
                                  : item
                              )
                            )
                          }
                          placeholder="الإجابة الصحيحة"
                          className="px-3 py-1.5 rounded-lg text-xs border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        />
                        <input
                          type="text"
                          value={q.subtopic}
                          onChange={(e) =>
                            setQuestionDrafts((prev) =>
                              prev.map((item) =>
                                item.tempId === q.tempId
                                  ? { ...item, subtopic: e.target.value }
                                  : item
                              )
                            )
                          }
                          placeholder="الفرع (مثال: الصلاة)"
                          className="px-3 py-1.5 rounded-lg text-xs border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </section>
              )}

              {/* Extracted Summaries */}
              {summaryDrafts.length > 0 && (
                <section className="space-y-3">
                  <h3 className="font-display text-xl font-bold">
                    ملخصات القروبات المتبعثرة ({selectedSCount}/{summaryDrafts.length})
                  </h3>

                  {summaryDrafts.map((s) => (
                    <div
                      key={s.tempId}
                      className="rounded-xl p-4 border space-y-3"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: s.include ? 'var(--accent)' : 'var(--border-hairline)',
                        opacity: s.include ? 1 : 0.72,
                      }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={s.include}
                            onChange={(e) =>
                              setSummaryDrafts((prev) =>
                                prev.map((item) =>
                                  item.tempId === s.tempId
                                    ? { ...item, include: e.target.checked }
                                    : item
                                )
                              )
                            }
                            className="w-4 h-4 accent-[#146c5b]"
                          />
                          حفظ في القروبات المتبعثرة
                        </label>

                        <select
                          value={s.chapterId}
                          onChange={(e) =>
                            setSummaryDrafts((prev) =>
                              prev.map((item) =>
                                item.tempId === s.tempId
                                  ? { ...item, chapterId: e.target.value }
                                  : item
                              )
                            )
                          }
                          className="px-2.5 py-1 rounded-lg text-xs border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {chapters.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <input
                        type="text"
                        value={s.title}
                        onChange={(e) =>
                          setSummaryDrafts((prev) =>
                            prev.map((item) =>
                              item.tempId === s.tempId
                                ? { ...item, title: e.target.value }
                                : item
                            )
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg text-sm font-semibold border"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />

                      <textarea
                        rows={4}
                        value={s.cleanText}
                        onChange={(e) =>
                          setSummaryDrafts((prev) =>
                            prev.map((item) =>
                              item.tempId === s.tempId
                                ? { ...item, cleanText: e.target.value }
                                : item
                            )
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg text-sm border leading-relaxed"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />

                      {s.keyPoints.length > 0 && (
                        <ul
                          className="text-xs space-y-1 list-disc pr-5"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {s.keyPoints.map((pt, idx) => (
                            <li key={`${s.tempId}-kp-${idx}`}>{pt}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}

          {error && (
            <p
              className="text-sm px-4 py-3 rounded-xl"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              {error}
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-6 py-4 border-t flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            إلغاء
          </button>

          {step === 'input' ? (
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
              {analyzing ? 'جارٍ الفرز وإعادة الصياغة...' : 'تحليل وتنظيم ذكي'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConfirmSave}
              disabled={saving || (selectedQCount === 0 && selectedSCount === 0)}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              {saving
                ? 'جارٍ الحفظ...'
                : `حفظ المحدد (${selectedQCount + selectedSCount})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
