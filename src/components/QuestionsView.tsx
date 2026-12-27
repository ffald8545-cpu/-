import { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  CopyCheck,
  Eye,
  EyeOff,
  Loader2,
  MessageSquareText,
  Pencil,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Chapter,
  DuplicateGroup,
  FontSizeScale,
  LineSpacingScale,
  Question,
} from '../types';
import { computeTokenSimilarity, FIELD_LIMITS } from '../lib/validation';
import { explainQuestion, findSemanticDuplicates } from '../lib/ai';

interface QuestionsViewProps {
  questions: Question[];
  chapters: Chapter[];
  selectedChapterId: string;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  onOpenIngest: (mode: 'questions' | 'auto') => void;
  onOpenVerifyBatch?: () => void;
  onToggleImportant?: (questionId: string, important: boolean) => Promise<void>;
  onToggleBookmark: (questionId: string, bookmarked: boolean) => Promise<void>;
  onSaveExplanation: (questionId: string, explanation: string) => Promise<void>;
  onUpdateQuestion: (
    questionId: string,
    input: {
      chapterId: string;
      subtopic: string;
      prompt: string;
      options: string[];
      correctAnswer: string;
      sourceGroup: string;
    }
  ) => Promise<void>;
  onDeleteQuestion: (questionId: string) => Promise<void>;
  onDeleteDuplicates: (questionIds: string[]) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function QuestionsView({
  questions,
  chapters,
  selectedChapterId,
  fontSize,
  lineSpacing,
  onOpenIngest,
  onOpenVerifyBatch,
  onToggleImportant,
  onToggleBookmark,
  onSaveExplanation,
  onUpdateQuestion,
  onDeleteQuestion,
  onDeleteDuplicates,
  onNotify,
}: QuestionsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [subtopicFilter, setSubtopicFilter] = useState('all');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [quizMode, setQuizMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Duplicate cleanup state
  const [scanningDupes, setScanningDupes] = useState(false);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[] | null>(null);
  const [cleaningDupes, setCleaningDupes] = useState(false);

  // Edit modal state
  const [editing, setEditing] = useState<Question | null>(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [editOptions, setEditOptions] = useState('');
  const [editCorrect, setEditCorrect] = useState('');
  const [editChapterId, setEditChapterId] = useState('');
  const [editSubtopic, setEditSubtopic] = useState('');
  const [editSource, setEditSource] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const chapterMap = useMemo(() => {
    const map = new Map<string, Chapter>();
    for (const c of chapters) map.set(c.id, c);
    return map;
  }, [chapters]);

  const availableSubtopics = useMemo(() => {
    const set = new Set<string>();
    const scoped =
      selectedChapterId === 'all'
        ? questions
        : questions.filter((q) => q.chapterId === selectedChapterId);
    for (const q of scoped) {
      if (q.subtopic) set.add(q.subtopic);
    }
    return Array.from(set);
  }, [questions, selectedChapterId]);

  const filteredQuestions = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return questions.filter((q) => {
      if (selectedChapterId !== 'all' && q.chapterId !== selectedChapterId) return false;
      if (onlyBookmarked && !q.bookmarked) return false;
      if (subtopicFilter !== 'all' && q.subtopic !== subtopicFilter) return false;
      if (needle) {
        const hay = `${q.prompt} ${q.correctAnswer} ${q.subtopic} ${q.sourceGroup} ${q.options.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [questions, selectedChapterId, onlyBookmarked, subtopicFilter, searchQuery]);

  const activeChapterName =
    selectedChapterId === 'all'
      ? 'جميع الأبواب'
      : chapterMap.get(selectedChapterId)?.name || 'التجميعات';

  const readingClass = `reading-${fontSize} leading-comfort-${lineSpacing}`;

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExplain = async (q: Question) => {
    setExplainingId(q.id);
    setExplainErrors((prev) => ({ ...prev, [q.id]: '' }));
    try {
      const ch = chapterMap.get(q.chapterId);
      const text = await explainQuestion({
        prompt: q.prompt,
        options: q.options,
        correctAnswer: q.correctAnswer,
        chapterName: ch?.name || '',
        subtopic: q.subtopic,
      });
      await onSaveExplanation(q.id, text);
      onNotify('تم حفظ الشرح المبسط داخل السؤال.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر توليد الشرح حالياً.';
      setExplainErrors((prev) => ({ ...prev, [q.id]: msg }));
    } finally {
      setExplainingId(null);
    }
  };

  const handleScanDuplicates = async () => {
    const scope =
      selectedChapterId === 'all'
        ? questions
        : questions.filter((q) => q.chapterId === selectedChapterId);

    if (scope.length < 2) {
      onNotify('يلزم وجود سؤالين على الأقل لفحص المكررات.');
      return;
    }

    setScanningDupes(true);
    try {
      // Layer 1: fast local normalized / token similarity detection
      const visited = new Set<string>();
      const localGroups: DuplicateGroup[] = [];

      for (let i = 0; i < scope.length; i++) {
        const base = scope[i];
        if (visited.has(base.id)) continue;
        const dupIds: string[] = [];
        for (let j = i + 1; j < scope.length; j++) {
          const cand = scope[j];
          if (visited.has(cand.id)) continue;
          const exact = base.normalizedText === cand.normalizedText;
          const sim = exact ? 1 : computeTokenSimilarity(base.normalizedText, cand.normalizedText);
          if (exact || sim >= 0.8) {
            dupIds.push(cand.id);
            visited.add(cand.id);
          }
        }
        if (dupIds.length > 0) {
          visited.add(base.id);
          localGroups.push({
            keepId: base.id,
            duplicateIds: dupIds,
            reason: 'تطابق أو تشابه لفظي مرتفع في نص السؤال.',
          });
        }
      }

      // Layer 2: smart semantic detection via AI for non-obvious paraphrases
      let aiGroups: DuplicateGroup[] = [];
      try {
        aiGroups = await findSemanticDuplicates(scope);
      } catch {
        // Keep local results if AI service is temporarily unavailable
      }

      const merged = [...localGroups];
      const alreadyFlagged = new Set<string>();
      for (const g of localGroups) {
        alreadyFlagged.add(g.keepId);
        for (const id of g.duplicateIds) alreadyFlagged.add(id);
      }
      for (const g of aiGroups) {
        const cleanDups = g.duplicateIds.filter((id) => !alreadyFlagged.has(id));
        if (cleanDups.length > 0 && !alreadyFlagged.has(g.keepId)) {
          merged.push({ ...g, duplicateIds: cleanDups });
          alreadyFlagged.add(g.keepId);
          for (const id of cleanDups) alreadyFlagged.add(id);
        }
      }

      setDuplicateGroups(merged);
      if (merged.length === 0) {
        onNotify('ممتاز! لا توجد أسئلة مكررة في هذا القسم.');
      }
    } finally {
      setScanningDupes(false);
    }
  };

  const handleRemoveGroupDuplicates = async (group: DuplicateGroup) => {
    setCleaningDupes(true);
    try {
      await onDeleteDuplicates(group.duplicateIds);
      setDuplicateGroups((prev) =>
        prev ? prev.filter((g) => g.keepId !== group.keepId) : null
      );
      onNotify(`تم حذف ${group.duplicateIds.length} سؤال مكرر.`);
    } finally {
      setCleaningDupes(false);
    }
  };

  const handleRemoveAllDuplicates = async () => {
    if (!duplicateGroups || duplicateGroups.length === 0) return;
    const allIds = duplicateGroups.flatMap((g) => g.duplicateIds);
    setCleaningDupes(true);
    try {
      await onDeleteDuplicates(allIds);
      setDuplicateGroups([]);
      onNotify(`تم تنظيف ${allIds.length} سؤال مكرر بنجاح.`);
    } finally {
      setCleaningDupes(false);
    }
  };

  const openEdit = (q: Question) => {
    setEditing(q);
    setEditPrompt(q.prompt);
    setEditOptions(q.options.join('\n'));
    setEditCorrect(q.correctAnswer);
    setEditChapterId(q.chapterId);
    setEditSubtopic(q.subtopic);
    setEditSource(q.sourceGroup);
  };

  const handleSaveEdit = async () => {
    if (!editing || !editPrompt.trim()) return;
    setSavingEdit(true);
    try {
      await onUpdateQuestion(editing.id, {
        chapterId: editChapterId,
        subtopic: editSubtopic,
        prompt: editPrompt,
        options: editOptions
          .split('\n')
          .map((o) => o.trim())
          .filter(Boolean),
        correctAnswer: editCorrect,
        sourceGroup: editSource,
      });
      setEditing(null);
      onNotify('تم تحديث السؤال.');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold">{activeChapterName}</h1>
          <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
            <span>التجميعات والأسئلة</span>
            <span aria-hidden="true">·</span>
            <span>{filteredQuestions.length} سؤال معروض</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenVerifyBatch && questions.length > 0 && (
            <button
              type="button"
              onClick={onOpenVerifyBatch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              تدقيق مع «اسألني»
            </button>
          )}
          <button
            type="button"
            onClick={handleScanDuplicates}
            disabled={scanningDupes || questions.length < 2}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {scanningDupes ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CopyCheck className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            )}
            فحص المكررات
          </button>
        </div>
      </div>

      {/* Filter & search toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث داخل الأسئلة أو الإجابات أو المصدر..."
            className="w-full pr-10 pl-4 py-2.5 rounded-xl text-sm border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {availableSubtopics.length > 0 && (
          <select
            value={subtopicFilter}
            onChange={(e) => setSubtopicFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl text-xs font-medium border cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
            aria-label="تصفية حسب الفرع"
          >
            <option value="all">كل الفروع</option>
            {availableSubtopics.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => setOnlyBookmarked((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
          style={
            onlyBookmarked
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
          aria-pressed={onlyBookmarked}
        >
          <Bookmark className="w-3.5 h-3.5" fill={onlyBookmarked ? 'currentColor' : 'none'} />
          المحفوظة
        </button>

        <button
          type="button"
          onClick={() => {
            setQuizMode((v) => !v);
            setRevealedIds(new Set());
            setSelectedOptions({});
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
          style={
            quizMode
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
          aria-pressed={quizMode}
        >
          {quizMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          {quizMode ? 'إظهار الإجابات' : 'وضع المراجعة'}
        </button>
      </div>

      {/* Duplicate Cleanup Panel */}
      {duplicateGroups && duplicateGroups.length > 0 && (
        <section
          className="surface-card rounded-2xl p-5 space-y-4"
          style={{ backgroundColor: 'var(--warning-soft)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold" style={{ color: 'var(--warning)' }}>
                تم العثور على {duplicateGroups.length} مجموعة أسئلة متكررة
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                سيبقى السؤال الأوضح وتُحذف النسخ المكررة فقط بعد تأكيدك.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRemoveAllDuplicates}
                disabled={cleaningDupes}
                className="px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
              >
                حذف كل المكررات
              </button>
              <button
                type="button"
                onClick={() => setDuplicateGroups(null)}
                className="p-2 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {duplicateGroups.map((group) => {
              const keepQ = questions.find((q) => q.id === group.keepId);
              if (!keepQ) return null;
              return (
                <div
                  key={group.keepId}
                  className="surface-card rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium line-clamp-2">{keepQ.prompt}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {group.duplicateIds.length} نسخة مكررة · {group.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveGroupDuplicates(group)}
                    disabled={cleaningDupes}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      borderColor: 'var(--danger)',
                      color: 'var(--danger)',
                    }}
                  >
                    حذف المكرر
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Empty state */}
      {filteredQuestions.length === 0 ? (
        <div className="surface-card rounded-2xl py-16 px-6 text-center space-y-4">
          <h2 className="font-display text-2xl font-bold">
            {questions.length === 0
              ? 'لا توجد تجميعات مضافة بعد'
              : 'لا توجد أسئلة مطابقة لخيارات البحث'}
          </h2>
          <p className="text-sm max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {questions.length === 0
              ? 'الصق رسائل التجميعات أو ارفع لقطة شاشة من تليجرام، وسيتولى التطبيق فرزها وحذف المكرر وتصنيفها حسب أبواب الدين.'
              : 'جرّب مسح البحث أو اختيار باب آخر للاطلاع على بقية الأسئلة.'}
          </p>
          {questions.length === 0 && (
            <button
              type="button"
              onClick={() => onOpenIngest('questions')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              إضافة أول تجميع
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredQuestions.map((q, idx) => {
            const chapter = chapterMap.get(q.chapterId);
            const showAnswer = !quizMode || revealedIds.has(q.id);
            const chosenOption = selectedOptions[q.id];
            const isExplaining = explainingId === q.id;
            const explainError = explainErrors[q.id];
            const isConfirmingDelete = confirmDeleteId === q.id;

            return (
              <article key={q.id} className="surface-card rounded-2xl p-6 space-y-4">
                {/* Quiet unboxed metadata line */}
                <div className="flex items-start justify-between gap-4">
                  <div
                    className="flex flex-wrap items-center gap-2 text-xs tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>{idx + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span>{chapter?.name || 'باب عام'}</span>
                    {q.subtopic && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.subtopic}</span>
                      </>
                    )}
                    {q.sourceGroup && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{q.sourceGroup}</span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {onToggleImportant && (
                      <button
                        type="button"
                        onClick={() => onToggleImportant(q.id, !q.important)}
                        className="p-2 rounded-lg cursor-pointer"
                        style={{ color: q.important ? 'var(--warning)' : 'var(--text-muted)' }}
                        aria-label={q.important ? 'إزالة من مهم لابد نراجعه' : 'إضافة إلى مهم لابد نراجعه'}
                        title="مهم لابد نراجعه"
                      >
                        <Star className="w-4 h-4" fill={q.important ? 'currentColor' : 'none'} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(q.id, !q.bookmarked)}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: q.bookmarked ? 'var(--accent)' : 'var(--text-muted)' }}
                      aria-label={q.bookmarked ? 'إزالة من المحفوظة' : 'حفظ للمراجعة'}
                    >
                      <Bookmark className="w-4 h-4" fill={q.bookmarked ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(q)}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      aria-label="تعديل السؤال"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteQuestion(q.id);
                            setConfirmDeleteId(null);
                            onNotify('تم حذف السؤال.');
                          }}
                          className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
                          style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
                        >
                          تأكيد
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded-md text-xs cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(q.id)}
                        className="p-2 rounded-lg cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                        aria-label="حذف السؤال"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Question prompt */}
                <h2 className={`font-semibold ${readingClass}`}>{q.prompt}</h2>

                {/* Options */}
                {q.options.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt, oIdx) => {
                      const isCorrectOpt =
                        q.correctAnswer.trim().length > 0 &&
                        (opt.trim() === q.correctAnswer.trim() ||
                          q.correctAnswer.trim().includes(opt.trim()));
                      const isSelected = chosenOption === opt;
                      const highlightCorrect = showAnswer && isCorrectOpt;
                      const highlightWrong = showAnswer && isSelected && !isCorrectOpt && q.correctAnswer;

                      return (
                        <button
                          key={`${q.id}-opt-${oIdx}`}
                          type="button"
                          onClick={() => {
                            setSelectedOptions((prev) => ({ ...prev, [q.id]: opt }));
                            if (quizMode && !revealedIds.has(q.id)) {
                              toggleReveal(q.id);
                            }
                          }}
                          className={`text-right px-4 py-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer ${readingClass}`}
                          style={
                            highlightCorrect
                              ? {
                                  backgroundColor: 'var(--success-soft)',
                                  borderColor: 'var(--success)',
                                  color: 'var(--text-primary)',
                                }
                              : highlightWrong
                              ? {
                                  backgroundColor: 'var(--danger-soft)',
                                  borderColor: 'var(--danger)',
                                  color: 'var(--text-primary)',
                                }
                              : isSelected
                              ? {
                                  backgroundColor: 'var(--accent-soft)',
                                  borderColor: 'var(--accent)',
                                  color: 'var(--text-primary)',
                                }
                              : {
                                  backgroundColor: 'var(--bg-canvas)',
                                  borderColor: 'var(--border-hairline)',
                                  color: 'var(--text-primary)',
                                }
                          }
                        >
                          <span>{opt}</span>
                          {highlightCorrect && (
                            <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--success)' }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Correct answer line when no options or revealed */}
                {q.correctAnswer && (
                  <div className="pt-1">
                    {showAnswer ? (
                      <div
                        className={`px-4 py-2.5 rounded-xl flex items-start gap-2 text-sm ${readingClass}`}
                        style={{
                          backgroundColor: 'var(--success-soft)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <Check
                          className="w-4 h-4 mt-1 shrink-0"
                          style={{ color: 'var(--success)' }}
                        />
                        <span>
                          <strong style={{ color: 'var(--success)' }}>الإجابة الصحيحة: </strong>
                          {q.correctAnswer}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleReveal(q.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        إظهار الإجابة الصحيحة
                      </button>
                    )}
                  </div>
                )}

                {/* AI Explanation block */}
                {q.aiExplanation && (
                  <div
                    className={`rounded-xl p-4 space-y-1.5 whitespace-pre-line ${readingClass}`}
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <div
                      className="text-xs font-semibold flex items-center gap-1.5"
                      style={{ color: 'var(--accent)' }}
                    >
                      <MessageSquareText className="w-3.5 h-3.5" />
                      الشرح المبسط
                    </div>
                    <p>{q.aiExplanation}</p>
                  </div>
                )}

                {explainError && (
                  <p
                    className="text-xs px-3 py-2 rounded-lg"
                    style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                  >
                    {explainError}
                  </p>
                )}

                {/* Action footer */}
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <button
                    type="button"
                    onClick={() => handleExplain(q)}
                    disabled={isExplaining}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                    style={{ color: 'var(--accent)' }}
                  >
                    {isExplaining ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MessageSquareText className="w-3.5 h-3.5" />
                    )}
                    {isExplaining
                      ? 'جارٍ إعداد الشرح...'
                      : q.aiExplanation
                      ? 'إعادة توليد الشرح'
                      : 'اشرح لي ببساطة'}
                  </button>

                  {quizMode && (
                    <button
                      type="button"
                      onClick={() => toggleReveal(q.id)}
                      className="text-xs font-medium cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {revealedIds.has(q.id) ? 'إخفاء الإجابة' : 'كشف الإجابة'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Edit Question Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div className="surface-card rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">تعديل السؤال</h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-2 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">الباب الديني</label>
                  <select
                    value={editChapterId}
                    onChange={(e) => setEditChapterId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg text-sm border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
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
                <div className="space-y-1">
                  <label className="block text-xs font-medium">الفرع</label>
                  <input
                    type="text"
                    value={editSubtopic}
                    onChange={(e) => setEditSubtopic(e.target.value)}
                    maxLength={FIELD_LIMITS.subtopicMax}
                    className="w-full px-3 py-2 rounded-lg text-sm border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">نص السؤال</label>
                <textarea
                  rows={3}
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  maxLength={FIELD_LIMITS.questionPromptMax}
                  className="w-full px-3 py-2 rounded-lg text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">الخيارات (كل خيار في سطر)</label>
                <textarea
                  rows={4}
                  value={editOptions}
                  onChange={(e) => setEditOptions(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium">الإجابة الصحيحة</label>
                  <input
                    type="text"
                    value={editCorrect}
                    onChange={(e) => setEditCorrect(e.target.value)}
                    maxLength={FIELD_LIMITS.correctAnswerMax}
                    className="w-full px-3 py-2 rounded-lg text-sm border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">اسم القروب / المصدر</label>
                  <input
                    type="text"
                    value={editSource}
                    onChange={(e) => setEditSource(e.target.value)}
                    maxLength={FIELD_LIMITS.sourceGroupMax}
                    className="w-full px-3 py-2 rounded-lg text-sm border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={savingEdit}
                className="px-5 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {savingEdit ? 'جارٍ الحفظ...' : 'حفظ التعديل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
