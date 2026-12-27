import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  MessageSquare,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AlertCategory,
  AlertNote,
  AskSubTab,
  Chapter,
  FontSizeScale,
  LineSpacingScale,
  MistakeRecord,
  Question,
  Summary,
  TutorMessage,
} from '../types';
import {
  askProfessorChat,
  generateSmartAlerts,
  getQuizFeedback,
} from '../lib/ai';
import { FIELD_LIMITS } from '../lib/validation';

interface AskProfessorTabProps {
  chapters: Chapter[];
  questions: Question[];
  summaries: Summary[];
  importantQuestions: Question[];
  alerts: AlertNote[];
  mistakes: MistakeRecord[];
  messages: TutorMessage[];
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  initialSubTab?: AskSubTab;
  initialQuizScope?: string;
  initialChatPrompt?: string;
  onConsumeInitialState?: () => void;
  onSaveTutorMessage: (role: 'user' | 'assistant', content: string) => Promise<void>;
  onClearTutorMessages: (ids: string[]) => Promise<void>;
  onCreateAlert: (input: {
    chapterId: string;
    title: string;
    body: string;
    category: AlertCategory;
    standardRef: string;
    pinned?: boolean;
  }) => Promise<void>;
  onToggleAlertPinned: (id: string, pinned: boolean) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  onCreateMistake: (input: {
    questionId: string;
    chapterId: string;
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    explanation: string;
    standardRef: string;
  }) => Promise<void>;
  onSetMistakeStatus: (id: string, status: 'open' | 'mastered') => Promise<void>;
  onDeleteMistake: (id: string) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const ALERT_CATEGORY_LABELS: Record<AlertCategory, string> = {
  warning: 'تحذير',
  similar: 'متشابهات',
  qiyas_diff: 'فرق قياس',
  memory_link: 'ربط ذهني',
};

const QUICK_PROMPTS = [
  'من أين تنصحني نبدأ اليوم حسب «مهم لابد نراجعه»؟',
  'لخّص لي أهم الفروق بين المذهب الحنبلي وما قد يجيء في قياس',
  'راجع معي نقاط ضعفي من الأخطاء المفتوحة الآن',
  'اشرح لي قاعدة فقهية تتكرر في أسئلة الرخصة المهنية',
];

function shuffleIndices(length: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function AskProfessorTab({
  chapters,
  questions,
  summaries,
  importantQuestions,
  alerts,
  mistakes,
  messages,
  fontSize,
  lineSpacing,
  initialSubTab = 'chat',
  initialQuizScope = 'all',
  initialChatPrompt = '',
  onConsumeInitialState,
  onSaveTutorMessage,
  onClearTutorMessages,
  onCreateAlert,
  onToggleAlertPinned,
  onDeleteAlert,
  onCreateMistake,
  onSetMistakeStatus,
  onDeleteMistake,
  onNotify,
}: AskProfessorTabProps) {
  const [subTab, setSubTab] = useState<AskSubTab>(initialSubTab);

  // ── Chat state ──
  const [chatInput, setChatInput] = useState(initialChatPrompt);
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState('');
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // ── Alerts (نبّهني) state ──
  const [alertCategoryFilter, setAlertCategoryFilter] = useState<'all' | AlertCategory>('all');
  const [alertChapterFilter, setAlertChapterFilter] = useState('all');
  const [alertTopicHint, setAlertTopicHint] = useState('');
  const [generatingAlerts, setGeneratingAlerts] = useState(false);
  const [manualAlertOpen, setManualAlertOpen] = useState(false);
  const [newAlertTitle, setNewAlertTitle] = useState('');
  const [newAlertBody, setNewAlertBody] = useState('');
  const [newAlertCat, setNewAlertCat] = useState<AlertCategory>('warning');
  const [newAlertChapter, setNewAlertChapter] = useState('all');
  const [newAlertStd, setNewAlertStd] = useState('');
  const [savingAlert, setSavingAlert] = useState(false);
  const [confirmDeleteAlertId, setConfirmDeleteAlertId] = useState<string | null>(null);

  // ── Quiz (اختبرني) & Mistakes (الموضَّحات) state ──
  const [quizScope, setQuizScope] = useState(initialQuizScope);
  const [quizActive, setQuizActive] = useState(false);
  const [quizStopped, setQuizStopped] = useState(false);
  const [quizOrder, setQuizOrder] = useState<number[]>([]);
  const [quizPos, setQuizPos] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [quizResult, setQuizResult] = useState<{
    isCorrect: boolean;
    feedback: string;
    lessonSummary: string;
    standardRef: string;
  } | null>(null);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [sessionStats, setSessionStats] = useState({ answered: 0, correct: 0, wrong: 0 });
  const [mistakeFilter, setMistakeFilter] = useState<'open' | 'mastered' | 'all'>('open');
  const [confirmDeleteMistakeId, setConfirmDeleteMistakeId] = useState<string | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
    if (initialQuizScope) setQuizScope(initialQuizScope);
    if (initialChatPrompt) setChatInput(initialChatPrompt);
    if (onConsumeInitialState) onConsumeInitialState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSubTab, initialQuizScope, initialChatPrompt]);

  useEffect(() => {
    if (subTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, subTab]);

  const chapterMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of chapters) map.set(c.id, c.name);
    return map;
  }, [chapters]);

  const openMistakes = useMemo(
    () => mistakes.filter((m) => m.status === 'open'),
    [mistakes]
  );

  const visibleAlerts = useMemo(() => {
    return alerts
      .filter((a) => {
        if (alertCategoryFilter !== 'all' && a.category !== alertCategoryFilter) return false;
        if (alertChapterFilter !== 'all' && a.chapterId !== alertChapterFilter) return false;
        return true;
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [alerts, alertCategoryFilter, alertChapterFilter]);

  const visibleMistakes = useMemo(() => {
    if (mistakeFilter === 'all') return mistakes;
    return mistakes.filter((m) => m.status === mistakeFilter);
  }, [mistakes, mistakeFilter]);

  const quizPool = useMemo(() => {
    return questions.filter((q) => {
      if (q.options.length < 2) return false;
      if (quizScope === 'important') return Boolean(q.important);
      if (quizScope !== 'all') return q.chapterId === quizScope;
      return true;
    });
  }, [questions, quizScope]);

  const readingClass = `reading-${fontSize} leading-comfort-${lineSpacing}`;

  // ── Chat handlers ──
  const handleSendChat = async (textOverride?: string) => {
    const prompt = (textOverride ?? chatInput).trim();
    if (!prompt || sendingChat) return;
    setSendingChat(true);
    setChatError('');
    setChatInput('');
    try {
      await onSaveTutorMessage('user', prompt);
      const reply = await askProfessorChat({
        message: prompt,
        history: messages,
        importantItems: importantQuestions,
        openMistakes,
        alerts,
        chapters,
        questionCount: questions.length,
        summaryCount: summaries.length,
      });
      await onSaveTutorMessage('assistant', reply);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'تعذّر الاتصال بالأستاذ الآن.');
    } finally {
      setSendingChat(false);
    }
  };

  // ── Alert handlers ──
  const handleGenerateAlerts = async () => {
    setGeneratingAlerts(true);
    try {
      const chName =
        alertChapterFilter !== 'all'
          ? chapterMap.get(alertChapterFilter) || ''
          : 'جميع مجالات الرخصة المهنية للتربية الإسلامية';
      const scopedQ =
        alertChapterFilter !== 'all'
          ? questions.filter((q) => q.chapterId === alertChapterFilter)
          : questions;
      const drafts = await generateSmartAlerts({
        chapterId: alertChapterFilter !== 'all' ? alertChapterFilter : '',
        chapterName: chName,
        topicHint: alertTopicHint.trim(),
        questions: scopedQ,
        openMistakes,
        chapters,
      });
      for (const d of drafts) {
        await onCreateAlert({
          chapterId: d.chapterId || (alertChapterFilter !== 'all' ? alertChapterFilter : ''),
          title: d.title,
          body: d.body,
          category: d.category,
          standardRef: d.standardRef || '',
          pinned: false,
        });
      }
      setAlertTopicHint('');
      onNotify(`أضاف لك البروفيسور ${drafts.length} تنبيهات ذكية في «نبّهني».`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذّر توليد التنبيهات الآن.', 'error');
    } finally {
      setGeneratingAlerts(false);
    }
  };

  const handleSaveManualAlert = async () => {
    if (!newAlertTitle.trim() || !newAlertBody.trim()) return;
    setSavingAlert(true);
    try {
      await onCreateAlert({
        chapterId: newAlertChapter !== 'all' ? newAlertChapter : '',
        title: newAlertTitle.trim(),
        body: newAlertBody.trim(),
        category: newAlertCat,
        standardRef: newAlertStd.trim(),
        pinned: false,
      });
      setNewAlertTitle('');
      setNewAlertBody('');
      setNewAlertStd('');
      setManualAlertOpen(false);
      onNotify('تم حفظ التنبيه في «نبّهني».');
    } finally {
      setSavingAlert(false);
    }
  };

  // ── Quiz handlers ──
  const startQuiz = () => {
    if (quizPool.length === 0) {
      onNotify('لا توجد أسئلة اختيار من متعدد في هذا النطاق بعد.', 'error');
      return;
    }
    setQuizOrder(shuffleIndices(quizPool.length));
    setQuizPos(0);
    setSelectedOption(null);
    setQuizResult(null);
    setSessionStats({ answered: 0, correct: 0, wrong: 0 });
    setQuizStopped(false);
    setQuizActive(true);
  };

  const currentQuestion =
    quizActive && quizOrder.length > 0 ? quizPool[quizOrder[quizPos % quizOrder.length]] : null;

  const handleAnswerOption = async (opt: string) => {
    if (!currentQuestion || selectedOption !== null || loadingFeedback) return;
    setSelectedOption(opt);
    const correctTrim = currentQuestion.correctAnswer.trim();
    const isCorrect =
      correctTrim.length > 0 &&
      (opt.trim() === correctTrim ||
        correctTrim.includes(opt.trim()) ||
        opt.trim().includes(correctTrim));

    setSessionStats((prev) => ({
      answered: prev.answered + 1,
      correct: prev.correct + (isCorrect ? 1 : 0),
      wrong: prev.wrong + (isCorrect ? 0 : 1),
    }));

    setLoadingFeedback(true);
    try {
      const fb = await getQuizFeedback({
        prompt: currentQuestion.prompt,
        options: currentQuestion.options,
        correctAnswer: currentQuestion.correctAnswer || 'راجع الإجابة المعتمدة',
        userAnswer: opt,
        isCorrect,
        chapterName: chapterMap.get(currentQuestion.chapterId) || '',
      });
      setQuizResult({ isCorrect, ...fb });

      if (!isCorrect) {
        await onCreateMistake({
          questionId: currentQuestion.id,
          chapterId: currentQuestion.chapterId,
          prompt: currentQuestion.prompt,
          userAnswer: opt,
          correctAnswer: currentQuestion.correctAnswer || opt,
          explanation: `${fb.feedback}\n${fb.lessonSummary}`.trim(),
          standardRef: fb.standardRef || currentQuestion.standardRef || '',
        });
      }
    } catch {
      const fallback = isCorrect
        ? 'أحسنت! إجابتك صحيحة.'
        : `الإجابة الصحيحة هي: ${currentQuestion.correctAnswer || 'غير محددة بعد'}.`;
      setQuizResult({
        isCorrect,
        feedback: fallback,
        lessonSummary: currentQuestion.aiExplanation || '',
        standardRef: currentQuestion.standardRef || '',
      });
      if (!isCorrect) {
        await onCreateMistake({
          questionId: currentQuestion.id,
          chapterId: currentQuestion.chapterId,
          prompt: currentQuestion.prompt,
          userAnswer: opt,
          correctAnswer: currentQuestion.correctAnswer || '',
          explanation: fallback,
          standardRef: currentQuestion.standardRef || '',
        });
      }
    } finally {
      setLoadingFeedback(false);
    }
  };

  const handleNextQuestion = () => {
    setSelectedOption(null);
    setQuizResult(null);
    if (quizPos + 1 >= quizOrder.length) {
      setQuizOrder(shuffleIndices(quizPool.length));
      setQuizPos(0);
    } else {
      setQuizPos((p) => p + 1);
    }
  };

  const handleStopToday = () => {
    setQuizActive(false);
    setQuizStopped(true);
    setSelectedOption(null);
    setQuizResult(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold">البروفيسور «اسألني»</h1>
        <p className="text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
          مرجعك للعشوائيات والتجميعات في الدراسات الإسلامية على المذهب الحنبلي وما يراعي قياس ومعايير الرخصة المهنية.
        </p>
      </div>

      {/* Exact 3 sub-tabs: محادثة | نبّهني | اختبرني */}
      <div
        className="flex flex-wrap items-center gap-2 border-b pb-3"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        {([
          { id: 'chat', label: 'محادثة', icon: MessageSquare },
          { id: 'alerts', label: `نبّهني (${alerts.length})`, icon: BellRing },
          {
            id: 'quiz',
            label: openMistakes.length > 0 ? `اختبرني (${openMistakes.length} موضَّح)` : 'اختبرني',
            icon: ClipboardCheck,
          },
        ] as const).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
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
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ─── SUB-TAB 1: محادثة ───────────────────────────────────────────── */}
      {subTab === 'chat' && (
        <div className="space-y-4">
          {importantQuestions.length > 0 && (
            <div
              className="rounded-xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}
            >
              <span>
                لديك <strong>{importantQuestions.length}</strong> مسألة في «مهم لابد نراجعه»
                {openMistakes.length > 0 ? ` و ${openMistakes.length} خطأ مفتوح في الموضَّحات` : ''} — البروفيسور يراعيها تلقائياً في ردوده.
              </span>
              <button
                type="button"
                onClick={() => {
                  setQuizScope('important');
                  setSubTab('quiz');
                }}
                className="font-semibold underline cursor-pointer"
              >
                ابدأ بها في الاختبار
              </button>
            </div>
          )}

          <div
            className="surface-card rounded-2xl p-4 sm:p-6 flex flex-col gap-4"
            style={{ minHeight: '420px', maxHeight: '62vh' }}
          >
            <div className="flex-1 overflow-y-auto space-y-4 pl-1">
              {messages.length === 0 ? (
                <div className="py-8 space-y-5 text-center">
                  <p className="font-display text-2xl font-bold">
                    أهلاً بك، بماذا نبدأ المذاكرة اليوم؟
                  </p>
                  <p className="text-xs max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    اسألني في أي مسألة من العشوائيات أو التجميعات، أو اطلب التفريق بين المتشابهات والراجح الحنبلي مقارنة باختيارات قياس.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {QUICK_PROMPTS.map((qp) => (
                      <button
                        key={qp}
                        type="button"
                        onClick={() => void handleSendChat(qp)}
                        className="px-3.5 py-2 rounded-xl text-xs border cursor-pointer text-right"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {qp}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 whitespace-pre-line ${readingClass}`}
                      style={
                        m.role === 'user'
                          ? {
                              backgroundColor: 'var(--accent)',
                              color: 'var(--accent-text)',
                            }
                          : {
                              backgroundColor: 'var(--bg-subtle)',
                              color: 'var(--text-primary)',
                            }
                      }
                    >
                      {m.content}
                    </div>
                  </div>
                ))
              )}

              {sendingChat && (
                <div className="flex justify-end">
                  <div
                    className="rounded-2xl px-4 py-3 text-xs inline-flex items-center gap-2"
                    style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    يفكّر البروفيسور ويجيبك بدقة...
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {chatError && (
              <p
                className="text-xs px-3 py-2 rounded-lg"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {chatError}
              </p>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="flex items-end gap-2 pt-3 border-t"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendChat();
                  }
                }}
                maxLength={FIELD_LIMITS.tutorMessageMax}
                placeholder="اكتب سؤالك للبروفيسور «اسألني»..."
                className="flex-1 px-4 py-2.5 rounded-xl text-sm border resize-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={sendingChat || !chatInput.trim()}
                className="px-4 py-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer disabled:opacity-50 shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                aria-label="إرسال"
              >
                <Send className="w-4 h-4" />
                إرسال
              </button>
            </form>
          </div>

          {messages.length > 0 && (
            <div className="flex justify-end">
              {confirmClearChat ? (
                <div className="flex items-center gap-2 text-xs">
                  <span style={{ color: 'var(--text-muted)' }}>مسح كامل المحادثة؟</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearTutorMessages(messages.map((m) => m.id));
                      setConfirmClearChat(false);
                      onNotify('تم مسح المحادثة.');
                    }}
                    className="px-3 py-1.5 rounded-lg font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
                  >
                    نعم، امسح
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearChat(false)}
                    className="px-2 py-1.5 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearChat(true)}
                  className="text-xs hover:underline cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  بدء محادثة جديدة
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 2: نبّهني ────────────────────────────────────────────── */}
      {subTab === 'alerts' && (
        <div className="space-y-5">
          {/* AI Alert Generator bar */}
          <section className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="font-display text-xl font-bold">بحار «نبّهني» والمتشابهات</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  روابط ذهنية، تحذيرات من الفخاخ المتشابهة، وفروق المذهب الحنبلي مع قياس.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualAlertOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium border cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة تنبيه يدوي
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={alertTopicHint}
                onChange={(e) => setAlertTopicHint(e.target.value)}
                placeholder="موضوع اختياري (مثال: أحكام النون الساكنة، زكاة بهيمة الأنعام...)"
                className="flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl text-sm border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={handleGenerateAlerts}
                disabled={generatingAlerts}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {generatingAlerts ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {generatingAlerts ? 'جارٍ التوليد...' : 'ولّد تنبيهات ذكية'}
              </button>
            </div>
          </section>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {([
              { id: 'all', label: 'الكل' },
              { id: 'warning', label: 'تحذير' },
              { id: 'similar', label: 'متشابهات' },
              { id: 'qiyas_diff', label: 'فرق قياس' },
              { id: 'memory_link', label: 'ربط ذهني' },
            ] as const).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setAlertCategoryFilter(cat.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
                style={
                  alertCategoryFilter === cat.id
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
                {cat.label}
              </button>
            ))}

            <select
              value={alertChapterFilter}
              onChange={(e) => setAlertChapterFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="all">كل الأبواب</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {visibleAlerts.length === 0 ? (
            <div className="surface-card rounded-2xl py-14 px-6 text-center space-y-3">
              <p className="font-display text-2xl font-bold">لا توجد تنبيهات بعد</p>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
                اضغط «ولّد تنبيهات ذكية» ليستخرج لك البروفيسور أهم المتشابهات والروابط الذهنية وفروق قياس من تجميعاتك وأخطائك.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleAlerts.map((a) => {
                const confirming = confirmDeleteAlertId === a.id;
                return (
                  <article key={a.id} className="surface-card rounded-2xl p-5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div
                          className="flex flex-wrap items-center gap-2 text-xs"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <span className="font-semibold" style={{ color: 'var(--accent)' }}>
                            {ALERT_CATEGORY_LABELS[a.category] || 'تنبيه'}
                          </span>
                          {a.chapterId && chapterMap.get(a.chapterId) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{chapterMap.get(a.chapterId)}</span>
                            </>
                          )}
                          {a.standardRef && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{a.standardRef}</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-display text-xl font-bold">{a.title}</h3>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleAlertPinned(a.id, !a.pinned)}
                          className="p-2 rounded-lg cursor-pointer"
                          style={{ color: a.pinned ? 'var(--accent)' : 'var(--text-muted)' }}
                          aria-label={a.pinned ? 'إلغاء التثبيت' : 'تثبيت التنبيه'}
                        >
                          <Pin className="w-4 h-4" fill={a.pinned ? 'currentColor' : 'none'} />
                        </button>
                        {confirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteAlert(a.id);
                                setConfirmDeleteAlertId(null);
                                onNotify('تم حذف التنبيه.');
                              }}
                              className="px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
                              style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAlertId(null)}
                              className="px-2 py-1 rounded-md text-xs cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAlertId(a.id)}
                            className="p-2 rounded-lg cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                            aria-label="حذف التنبيه"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className={`whitespace-pre-line ${readingClass}`} style={{ color: 'var(--text-secondary)' }}>
                      {a.body}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ─── SUB-TAB 3: اختبرني + الموضَّحات ──────────────────────────────── */}
      {subTab === 'quiz' && (
        <div className="space-y-8">
          {/* Quiz Runner */}
          <section className="surface-card rounded-2xl p-6 space-y-5">
            {!quizActive ? (
              <div className="space-y-5">
                {quizStopped && sessionStats.answered > 0 && (
                  <div
                    className="rounded-xl p-5 space-y-2"
                    style={{ backgroundColor: 'var(--accent-soft)' }}
                  >
                    <h3 className="font-display text-2xl font-bold" style={{ color: 'var(--accent)' }}>
                      يعطيك العافية، أحسنت اليوم!
                    </h3>
                    <p className="text-sm tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      أجبت عن {sessionStats.answered} سؤالاً · {sessionStats.correct} صحيح ·{' '}
                      {sessionStats.wrong} خطأ (حُفظت في الموضَّحات بالأسفل).
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <h2 className="font-display text-2xl font-bold">
                    اختبار متواصل سؤالاً بعد سؤال
                  </h2>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    يستمر الاختبار حتى تقول «وقف اليوم». أي خطأ يُشرح لك ويُحفظ في «الموضَّحات» حتى تؤكد «أوكي خلاص ما راح أنساه»، وكل إجابة صحيحة تأتيك مع اختصار مركز للدرس.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <select
                    value={quizScope}
                    onChange={(e) => setQuizScope(e.target.value)}
                    className="px-4 py-2.5 rounded-xl text-sm border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="all">كل التجميعات ({questions.filter((q) => q.options.length >= 2).length})</option>
                    <option value="important">
                      مهم لابد نراجعه ({importantQuestions.filter((q) => q.options.length >= 2).length})
                    </option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={startQuiz}
                    disabled={quizPool.length === 0}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    ابدأ الاختبار الآن
                  </button>
                </div>
              </div>
            ) : currentQuestion ? (
              <div className="space-y-5">
                {/* Quiz header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <span>سؤال {sessionStats.answered + (selectedOption ? 0 : 1)}</span>
                    <span aria-hidden="true">·</span>
                    <span style={{ color: 'var(--success)' }}>{sessionStats.correct} صح</span>
                    <span aria-hidden="true">·</span>
                    <span style={{ color: 'var(--danger)' }}>{sessionStats.wrong} خطأ</span>
                    {chapterMap.get(currentQuestion.chapterId) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{chapterMap.get(currentQuestion.chapterId)}</span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleStopToday}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Square className="w-3.5 h-3.5" />
                    وقف اليوم
                  </button>
                </div>

                <h2 className={`font-semibold ${readingClass}`}>{currentQuestion.prompt}</h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {currentQuestion.options.map((opt, idx) => {
                    const correctTrim = currentQuestion.correctAnswer.trim();
                    const isCorrectOpt =
                      correctTrim.length > 0 &&
                      (opt.trim() === correctTrim ||
                        correctTrim.includes(opt.trim()) ||
                        opt.trim().includes(correctTrim));
                    const isChosen = selectedOption === opt;
                    const showOutcome = selectedOption !== null;

                    return (
                      <button
                        key={`${currentQuestion.id}-opt-${idx}`}
                        type="button"
                        disabled={selectedOption !== null}
                        onClick={() => void handleAnswerOption(opt)}
                        className={`text-right px-4 py-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer disabled:cursor-default ${readingClass}`}
                        style={
                          showOutcome && isCorrectOpt
                            ? {
                                backgroundColor: 'var(--success-soft)',
                                borderColor: 'var(--success)',
                                color: 'var(--text-primary)',
                              }
                            : showOutcome && isChosen && !isCorrectOpt
                            ? {
                                backgroundColor: 'var(--danger-soft)',
                                borderColor: 'var(--danger)',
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
                        {showOutcome && isCorrectOpt && (
                          <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--success)' }} />
                        )}
                      </button>
                    );
                  })}
                </div>

                {loadingFeedback && (
                  <div className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    البروفيسور يكتب لك التوضيح المختصر...
                  </div>
                )}

                {quizResult && (
                  <div
                    className="rounded-xl p-5 space-y-2.5"
                    style={{
                      backgroundColor: quizResult.isCorrect
                        ? 'var(--success-soft)'
                        : 'var(--danger-soft)',
                    }}
                  >
                    <div
                      className="flex items-center gap-2 text-sm font-bold"
                      style={{ color: quizResult.isCorrect ? 'var(--success)' : 'var(--danger)' }}
                    >
                      {quizResult.isCorrect ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <AlertTriangle className="w-4 h-4" />
                      )}
                      {quizResult.isCorrect
                        ? 'إجابة صحيحة — اختصار الدرس:'
                        : 'إجابة غير دقيقة — حُفظت في الموضَّحات بالأسفل'}
                    </div>
                    <p className={`whitespace-pre-line ${readingClass}`}>{quizResult.feedback}</p>
                    {quizResult.lessonSummary && (
                      <p className={`whitespace-pre-line ${readingClass}`} style={{ color: 'var(--text-secondary)' }}>
                        <strong>خلاصة سريعة: </strong>
                        {quizResult.lessonSummary}
                      </p>
                    )}
                    {quizResult.standardRef && (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        المعيار: {quizResult.standardRef}
                      </p>
                    )}
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleNextQuestion}
                        className="px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                      >
                        السؤال التالي
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </section>

          {/* ─── الموضَّحات (Wrong Answers Tracker) ─── */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-2xl font-bold">الموضَّحات</h2>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  تبقى الأخطاء هنا مع شرحها حتى تضغط «أوكي خلاص ما راح أنساه».
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {([
                  { id: 'open', label: `مفتوحة (${openMistakes.length})` },
                  { id: 'mastered', label: `متقنة (${mistakes.length - openMistakes.length})` },
                  { id: 'all', label: 'الكل' },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMistakeFilter(f.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
                    style={
                      mistakeFilter === f.id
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
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleMistakes.length === 0 ? (
              <div
                className="surface-card rounded-2xl py-10 px-6 text-center text-sm"
                style={{ color: 'var(--text-muted)' }}
              >
                {mistakeFilter === 'open'
                  ? 'ما شاء الله! لا توجد أخطاء مفتوحة للمراجعة حالياً.'
                  : 'لا توجد عناصر في هذه القائمة بعد.'}
              </div>
            ) : (
              <div className="space-y-3">
                {visibleMistakes.map((m) => {
                  const confirming = confirmDeleteMistakeId === m.id;
                  return (
                    <article key={m.id} className="surface-card rounded-2xl p-5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                            <span
                              className="font-semibold"
                              style={{ color: m.status === 'open' ? 'var(--danger)' : 'var(--success)' }}
                            >
                              {m.status === 'open' ? 'تحتاج مراجعة' : 'تم إتقانها'}
                            </span>
                            {m.chapterId && chapterMap.get(m.chapterId) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{chapterMap.get(m.chapterId)}</span>
                              </>
                            )}
                            {m.standardRef && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{m.standardRef}</span>
                              </>
                            )}
                          </div>
                          <h3 className={`font-semibold ${readingClass}`}>{m.prompt}</h3>
                        </div>

                        {confirming ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteMistake(m.id);
                                setConfirmDeleteMistakeId(null);
                              }}
                              className="px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
                              style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMistakeId(null)}
                              className="px-2 py-1 rounded-md text-xs cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMistakeId(m.id)}
                            className="p-1.5 rounded-lg cursor-pointer shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                            aria-label="حذف السجل"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div className="px-3 py-2 rounded-lg" style={{ backgroundColor: 'var(--danger-soft)' }}>
                          <strong style={{ color: 'var(--danger)' }}>إجابتك: </strong>
                          {m.userAnswer}
                        </div>
                        <div className="px-3 py-2 rounded-lg" style={{ backgroundColor: 'var(--success-soft)' }}>
                          <strong style={{ color: 'var(--success)' }}>الصحيح: </strong>
                          {m.correctAnswer}
                        </div>
                      </div>

                      {m.explanation && (
                        <p
                          className={`whitespace-pre-line ${readingClass}`}
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {m.explanation}
                        </p>
                      )}

                      <div className="pt-2 flex justify-end">
                        {m.status === 'open' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onSetMistakeStatus(m.id, 'mastered');
                              onNotify('ممتاز! نُقلت المسألة إلى المتقنة.');
                            }}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            أوكي خلاص ما راح أنساه
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSetMistakeStatus(m.id, 'open')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
                            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            إعادة للمراجعة
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Manual Alert Modal */}
      {manualAlertOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div className="surface-card rounded-2xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">إضافة تنبيه في «نبّهني»</h2>
              <button
                type="button"
                onClick={() => setManualAlertOpen(false)}
                className="p-2 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                type="text"
                value={newAlertTitle}
                onChange={(e) => setNewAlertTitle(e.target.value)}
                maxLength={FIELD_LIMITS.alertTitleMax}
                placeholder="عنوان التنبيه"
                className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={newAlertCat}
                  onChange={(e) => setNewAlertCat(e.target.value as AlertCategory)}
                  className="px-3 py-2.5 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="warning">تحذير</option>
                  <option value="similar">متشابهات</option>
                  <option value="qiyas_diff">فرق قياس</option>
                  <option value="memory_link">ربط ذهني</option>
                </select>
                <select
                  value={newAlertChapter}
                  onChange={(e) => setNewAlertChapter(e.target.value)}
                  className="px-3 py-2.5 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">باب عام</option>
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={4}
                value={newAlertBody}
                onChange={(e) => setNewAlertBody(e.target.value)}
                maxLength={FIELD_LIMITS.alertBodyMax}
                placeholder="اكتب التنبيه أو الرابط الذهني أو الفرق بين المذهب الحنبلي وقياس..."
                className="w-full px-3.5 py-2.5 rounded-xl text-sm border leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />

              <input
                type="text"
                value={newAlertStd}
                onChange={(e) => setNewAlertStd(e.target.value)}
                maxLength={FIELD_LIMITS.standardRefMax}
                placeholder="مرجع المعيار (اختياري)"
                className="w-full px-3.5 py-2 rounded-xl text-xs border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManualAlertOpen(false)}
                className="px-4 py-2 rounded-xl text-sm cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveManualAlert}
                disabled={savingAlert || !newAlertTitle.trim() || !newAlertBody.trim()}
                className="px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-55"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {savingAlert ? 'جارٍ الحفظ...' : 'حفظ التنبيه'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
