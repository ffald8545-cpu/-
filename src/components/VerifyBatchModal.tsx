import { useState } from 'react';
import { Check, Loader2, ShieldCheck, Star, X } from 'lucide-react';
import type { Chapter, Question, VerifiedQuestionSuggestion } from '../types';
import { verifyQuestionsBatch } from '../lib/ai';

interface VerifyBatchModalProps {
  open: boolean;
  questions: Question[];
  chapters: Chapter[];
  onClose: () => void;
  onApplyBatch: (
    items: Array<{
      id: string;
      correctAnswer: string;
      professorNote: string;
      standardRef: string;
      aiExplanation?: string;
      important: boolean;
    }>
  ) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

interface EditableSuggestion extends VerifiedQuestionSuggestion {
  include: boolean;
  prompt: string;
  originalAnswer: string;
}

export function VerifyBatchModal({
  open,
  questions,
  chapters,
  onClose,
  onApplyBatch,
  onNotify,
}: VerifyBatchModalProps) {
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');
  const [onlyUnverified, setOnlyUnverified] = useState(true);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState<EditableSuggestion[] | null>(null);

  if (!open) return null;

  const candidates = questions
    .filter((q) => {
      if (selectedChapterId !== 'all' && q.chapterId !== selectedChapterId) return false;
      if (onlyUnverified && q.status === 'verified') return false;
      return q.options.length >= 2 || q.prompt.trim().length > 0;
    })
    .slice(0, 25);

  const handleRunVerify = async () => {
    if (candidates.length === 0) {
      setError('لا توجد أسئلة مطابقة للتدقيق في هذا النطاق.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const results = await verifyQuestionsBatch({
        questions: candidates,
        chapters,
      });
      const qMap = new Map(candidates.map((q) => [q.id, q]));
      const merged: EditableSuggestion[] = results
        .filter((r) => qMap.has(r.id))
        .map((r) => {
          const orig = qMap.get(r.id)!;
          return {
            ...r,
            include: true,
            prompt: orig.prompt,
            originalAnswer: orig.correctAnswer,
            suggestedAnswer: r.suggestedAnswer || orig.correctAnswer,
          };
        });
      setSuggestions(merged);
      if (merged.length === 0) {
        setError('لم ترجع نتائج تدقيق للدفعة الحالية. حاول مرة أخرى.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إتمام التدقيق الآن.');
    } finally {
      setLoading(false);
    }
  };

  const updateItem = (id: string, patch: Partial<EditableSuggestion>) => {
    setSuggestions((prev) =>
      prev ? prev.map((item) => (item.id === id ? { ...item, ...patch } : item)) : prev
    );
  };

  const handleApply = async () => {
    if (!suggestions) return;
    const picked = suggestions.filter((s) => s.include);
    if (picked.length === 0) {
      onNotify('اختر سؤالاً واحداً على الأقل لاعتماده.');
      return;
    }
    setApplying(true);
    try {
      await onApplyBatch(
        picked.map((s) => {
          const noteParts: string[] = [];
          if (s.professorNote.trim()) noteParts.push(s.professorNote.trim());
          if (s.qiyasCaveat.trim()) noteParts.push(`تنبيه قياس: ${s.qiyasCaveat.trim()}`);
          return {
            id: s.id,
            correctAnswer: s.suggestedAnswer.trim() || s.originalAnswer,
            professorNote: noteParts.join('\n'),
            standardRef: s.standardRef.trim(),
            important: Boolean(s.isImportant),
          };
        })
      );
      onNotify(`تم اعتماد ${picked.length} سؤالاً وتحديث التجميعات بنظافة.`);
      setSuggestions(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر حفظ الاعتماد.');
    } finally {
      setApplying(false);
    }
  };

  const includedCount = suggestions ? suggestions.filter((s) => s.include).length : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/50 no-print">
      <div className="surface-card rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        <div
          className="px-6 py-4 border-b flex items-center justify-between gap-4 shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="font-display text-2xl font-bold leading-none">
                تدقيق الدفعة بإشراف «اسألني»
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                يراجع الإجابات والمعايير في الخلفية ثم تعود التجميعات صافية تماماً بدون تشويش
              </p>
            </div>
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

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {!suggestions ? (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                يختار البروفيسور حتى 25 سؤالاً في كل دفعة، يتأكد من الإجابة الصحيحة وفق المعتمد في قياس والمذهب الحنبلي، ويقترح ما يستحق التمييز بـ «مهم لابد نراجعه».
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">نطاق الباب الديني</label>
                  <select
                    value={selectedChapterId}
                    onChange={(e) => setSelectedChapterId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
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

                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyUnverified}
                      onChange={(e) => setOnlyUnverified(e.target.checked)}
                      className="w-4 h-4 accent-[#146c5b]"
                    />
                    <span>الأسئلة غير المدققة فقط</span>
                  </label>
                </div>
              </div>

              <div
                className="rounded-xl p-4 flex items-center justify-between text-xs tabular-nums"
                style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
              >
                <span>عدد الأسئلة الجاهزة للتدقيق في هذه الدفعة</span>
                <strong style={{ color: 'var(--text-primary)' }}>{candidates.length} سؤالاً</strong>
              </div>

              {error && (
                <p
                  className="text-xs px-4 py-3 rounded-xl"
                  style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={handleRunVerify}
                disabled={loading || candidates.length === 0}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-55"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                {loading ? 'جارٍ تدقيق الإجابات والمعايير...' : 'ابدأ تدقيق الدفعة'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  تمت مراجعة {suggestions.length} سؤالاً · المختار للاعتماد: {includedCount}
                </span>
                <button
                  type="button"
                  onClick={() => setSuggestions(null)}
                  className="hover:underline cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  تغيير النطاق
                </button>
              </div>

              {error && (
                <p
                  className="text-xs px-4 py-3 rounded-xl"
                  style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  {error}
                </p>
              )}

              <div className="space-y-3">
                {suggestions.map((s) => (
                  <article
                    key={s.id}
                    className="rounded-xl p-4 border space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: s.include ? 'var(--border-strong)' : 'var(--border-hairline)',
                      opacity: s.include ? 1 : 0.6,
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={s.include}
                          onChange={(e) => updateItem(s.id, { include: e.target.checked })}
                          className="w-4 h-4 mt-1 accent-[#146c5b] shrink-0"
                        />
                        <span className="text-sm font-semibold leading-relaxed">{s.prompt}</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => updateItem(s.id, { isImportant: !s.isImportant })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
                        style={
                          s.isImportant
                            ? {
                                backgroundColor: 'var(--warning-soft)',
                                borderColor: 'var(--warning)',
                                color: 'var(--warning)',
                              }
                            : {
                                backgroundColor: 'var(--bg-surface)',
                                borderColor: 'var(--border-hairline)',
                                color: 'var(--text-muted)',
                              }
                        }
                      >
                        <Star className="w-3.5 h-3.5" fill={s.isImportant ? 'currentColor' : 'none'} />
                        مهم
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <label className="block" style={{ color: 'var(--text-muted)' }}>
                          الإجابة المعتمدة
                        </label>
                        <input
                          type="text"
                          value={s.suggestedAnswer}
                          onChange={(e) => updateItem(s.id, { suggestedAnswer: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg text-xs border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block" style={{ color: 'var(--text-muted)' }}>
                          المعيار التخصصي
                        </label>
                        <input
                          type="text"
                          value={s.standardRef}
                          onChange={(e) => updateItem(s.id, { standardRef: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg text-xs border"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>

                    {(s.professorNote || s.qiyasCaveat) && (
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {s.professorNote}
                        {s.qiyasCaveat ? ` — تنبيه قياس: ${s.qiyasCaveat}` : ''}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>

        {suggestions && (
          <div
            className="px-6 py-4 border-t flex items-center justify-end gap-3 shrink-0"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={applying || includedCount === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-55"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              اعتماد وحفظ ({includedCount})
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
