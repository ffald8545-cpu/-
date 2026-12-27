import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  BookOpen,
  Globe,
  Layers,
  Loader2,
  Plus,
  Settings,
  Share,
  Sparkles,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  applyVerifiedQuestionsBatch,
  clearTutorMessages,
  createAlertNote,
  createChapter,
  createMistakeRecord,
  createSourceTask,
  deleteAlertNote,
  deleteCapture,
  deleteChapterAndReassign,
  deleteMistakeRecord,
  deleteQuestion,
  deleteQuestionsBatch,
  deleteSourceTask,
  deleteSummary,
  ensureUserWorkspace,
  saveIngestedBatch,
  saveQuestionExplanation,
  saveReadingPreferences,
  saveTutorMessage,
  setMistakeStatus,
  subscribeAlerts,
  subscribeCaptures,
  subscribeChapters,
  subscribeMistakes,
  subscribePreferences,
  subscribeQuestions,
  subscribeSourceTasks,
  subscribeSummaries,
  subscribeTutorMessages,
  toggleAlertPinned,
  toggleQuestionBookmark,
  toggleQuestionImportant,
  toggleSummaryBookmark,
  updateChapter,
  updateQuestionContent,
  updateSourceTaskNotes,
  updateSourceTaskProgress,
  updateSummaryContent,
} from './lib/db';
import { ArrowCollector } from './components/ArrowCollector';
import { AskProfessorTab } from './components/AskProfessorTab';
import { AuthGate } from './components/AuthGate';
import { BrowserTasksTab } from './components/BrowserTasksTab';
import { ComfortBar } from './components/ComfortBar';
import { IngestModal } from './components/IngestModal';
import { QuestionsView } from './components/QuestionsView';
import { RandomTab } from './components/RandomTab';
import { SettingsTab } from './components/SettingsTab';
import { ShareExportModal } from './components/ShareExportModal';
import { VerifyBatchModal } from './components/VerifyBatchModal';
import type {
  ActiveTab,
  AlertNote,
  AskSubTab,
  CaptureRecord,
  CaptureSourceType,
  Chapter,
  FontSizeScale,
  IngestedQuestionDraft,
  IngestedSummaryDraft,
  IngestMode,
  LineSpacingScale,
  MistakeRecord,
  Question,
  ReadingTheme,
  SourceTask,
  Summary,
  TutorMessage,
} from './types';

const PREFS_STORAGE_KEY = 'murattab_reading_prefs_v1';

interface LocalPrefs {
  theme: ReadingTheme;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  focusMode: boolean;
}

function loadLocalPrefs(): LocalPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { theme: 'light', fontSize: 'md', lineSpacing: 'relaxed', focusMode: false };
    const parsed = JSON.parse(raw) as Partial<LocalPrefs>;
    const theme: ReadingTheme =
      parsed.theme === 'dark' || parsed.theme === 'sepia' ? parsed.theme : 'light';
    const fontSize: FontSizeScale =
      parsed.fontSize === 'sm' || parsed.fontSize === 'lg' || parsed.fontSize === 'xl'
        ? parsed.fontSize
        : 'md';
    const lineSpacing: LineSpacingScale =
      parsed.lineSpacing === 'normal' || parsed.lineSpacing === 'loose'
        ? parsed.lineSpacing
        : 'relaxed';
    return { theme, fontSize, lineSpacing, focusMode: Boolean(parsed.focusMode) };
  } catch {
    return { theme: 'light', fontSize: 'md', lineSpacing: 'relaxed', focusMode: false };
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [workspaceReady, setWorkspaceReady] = useState(false);

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [summaries, setSummaries] = useState<Summary[]>([]);
  const [captures, setCaptures] = useState<CaptureRecord[]>([]);
  const [sourceTasks, setSourceTasks] = useState<SourceTask[]>([]);
  const [alerts, setAlerts] = useState<AlertNote[]>([]);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [tutorMessages, setTutorMessages] = useState<TutorMessage[]>([]);
  const [activeCaptureId, setActiveCaptureId] = useState<string | null>(null);

  // Exact 5 tabs: عشوائيات | التجميعات | المتصفح | اسألني | الضبط
  const [activeTab, setActiveTab] = useState<ActiveTab>('random');
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');
  const [browserInitialSubView, setBrowserInitialSubView] = useState<'tasks' | 'capture' | 'done'>('tasks');
  const [askInitialState, setAskInitialState] = useState<{
    subTab: AskSubTab;
    quizScope?: string;
    chatPrompt?: string;
  }>({ subTab: 'chat' });

  const [ingestOpen, setIngestOpen] = useState<{
    open: boolean;
    mode: IngestMode;
  }>({ open: false, mode: 'auto' });
  const [verifyBatchOpen, setVerifyBatchOpen] = useState(false);
  const [collectorOpen, setCollectorOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [printSheet, setPrintSheet] = useState<{ title: string; text: string } | null>(null);

  const initialPrefs = useMemo(() => loadLocalPrefs(), []);
  const [theme, setTheme] = useState<ReadingTheme>(initialPrefs.theme);
  const [fontSize, setFontSize] = useState<FontSizeScale>(initialPrefs.fontSize);
  const [lineSpacing, setLineSpacing] = useState<LineSpacingScale>(initialPrefs.lineSpacing);
  const [focusMode, setFocusMode] = useState<boolean>(initialPrefs.focusMode);

  const [toast, setToast] = useState<{ message: string; tone: 'info' | 'error' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  // Apply reading theme to root document immediately
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(
        PREFS_STORAGE_KEY,
        JSON.stringify({ theme, fontSize, lineSpacing, focusMode })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [theme, fontSize, lineSpacing, focusMode]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setWorkspaceReady(false);
        try {
          await ensureUserWorkspace(nextUser.uid, nextUser.displayName || '');
          setWorkspaceReady(true);
        } catch {
          notify('تعذّر تجهيز مساحتك السحابية. يرجى إعادة المحاولة.', 'error');
        }
      } else {
        setChapters([]);
        setQuestions([]);
        setSummaries([]);
        setCaptures([]);
        setSourceTasks([]);
        setAlerts([]);
        setMistakes([]);
        setTutorMessages([]);
        setActiveCaptureId(null);
        setWorkspaceReady(false);
      }
    });
    return unsub;
  }, [notify]);

  // Subscribe to user-scoped Firestore collections once workspace is ready
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || !workspaceReady) return;
    const unsubChapters = subscribeChapters(uid, setChapters);
    const unsubQuestions = subscribeQuestions(uid, setQuestions);
    const unsubSummaries = subscribeSummaries(uid, setSummaries);
    const unsubCaptures = subscribeCaptures(uid, setCaptures);
    const unsubTasks = subscribeSourceTasks(uid, setSourceTasks);
    const unsubAlerts = subscribeAlerts(uid, setAlerts);
    const unsubMistakes = subscribeMistakes(uid, setMistakes);
    const unsubMessages = subscribeTutorMessages(uid, setTutorMessages);
    const unsubPrefs = subscribePreferences(uid, (p) => {
      setTheme(p.theme);
      setFontSize(p.fontSize);
      setLineSpacing(p.lineSpacing);
      setFocusMode(Boolean(p.focusMode));
    });

    return () => {
      unsubChapters();
      unsubQuestions();
      unsubSummaries();
      unsubCaptures();
      unsubTasks();
      unsubAlerts();
      unsubMistakes();
      unsubMessages();
      unsubPrefs();
    };
  }, [authReady, uid, workspaceReady]);

  const updatePrefs = useCallback(
    (patch: Partial<LocalPrefs>) => {
      const next: LocalPrefs = {
        theme: patch.theme ?? theme,
        fontSize: patch.fontSize ?? fontSize,
        lineSpacing: patch.lineSpacing ?? lineSpacing,
        focusMode: patch.focusMode ?? focusMode,
      };
      setTheme(next.theme);
      setFontSize(next.fontSize);
      setLineSpacing(next.lineSpacing);
      setFocusMode(next.focusMode);
      if (uid && workspaceReady) {
        void saveReadingPreferences(uid, next).catch(() => {
          // Keep local preference active silently
        });
      }
    },
    [theme, fontSize, lineSpacing, focusMode, uid, workspaceReady]
  );

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user') {
        setAuthError('تعذّر تسجيل الدخول بحساب Google. تأكد من السماح بالنوافذ المنبثقة ثم حاول مجدداً.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  // Strict separation:
  // التجميعات = pure MCQs (أ / ب / ج / د) used by قياس
  // عشوائيات = independent lessons, scattered info, screenshot explanations
  const mcqQuestions = useMemo(
    () => questions.filter((q) => q.options.length >= 2 || q.status === 'verified'),
    [questions]
  );
  const noteOnlyQuestions = useMemo(
    () => questions.filter((q) => q.options.length < 2 && q.status !== 'verified'),
    [questions]
  );
  const importantQuestions = useMemo(
    () => questions.filter((q) => Boolean(q.important)),
    [questions]
  );
  const openMistakesCount = useMemo(
    () => mistakes.filter((m) => m.status === 'open').length,
    [mistakes]
  );

  const countsByChapter = useMemo(() => {
    const map = new Map<string, { q: number; r: number }>();
    for (const c of chapters) map.set(c.id, { q: 0, r: 0 });
    for (const q of mcqQuestions) {
      const cur = map.get(q.chapterId);
      if (cur) cur.q += 1;
    }
    for (const s of summaries) {
      const cur = map.get(s.chapterId);
      if (cur) cur.r += 1;
    }
    for (const n of noteOnlyQuestions) {
      const cur = map.get(n.chapterId);
      if (cur) cur.r += 1;
    }
    return map;
  }, [chapters, mcqQuestions, summaries, noteOnlyQuestions]);

  const handleSaveIngestedBatch = async (
    qDrafts: IngestedQuestionDraft[],
    sDrafts: IngestedSummaryDraft[],
    meta?: { title?: string; chapterId?: string; sourceType?: CaptureSourceType }
  ) => {
    if (!uid) return { savedQuestions: 0, savedSummaries: 0, captureId: '' };
    const result = await saveIngestedBatch(uid, qDrafts, sDrafts, meta);
    const parts: string[] = [];
    if (result.savedQuestions > 0) parts.push(`${result.savedQuestions} سؤال`);
    if (result.savedSummaries > 0) parts.push(`${result.savedSummaries} مادة`);
    if (parts.length > 0) {
      notify(`تم حفظ ${parts.join(' و ')} وإضافتها إلى سجل «تمت».`);
    }
    if (result.captureId) {
      setActiveCaptureId(result.captureId);
      setBrowserInitialSubView('done');
      setActiveTab('browser');
    } else if (result.savedQuestions > 0 && result.savedSummaries === 0) {
      setActiveTab('verified');
    } else if (result.savedSummaries > 0 && result.savedQuestions === 0) {
      setActiveTab('random');
    }
    return result;
  };

  const handleSaveAndOpenDone = async (
    qDrafts: IngestedQuestionDraft[],
    sDrafts: IngestedSummaryDraft[],
    meta: { title: string; chapterId: string; sourceType: CaptureSourceType }
  ) => {
    await handleSaveIngestedBatch(qDrafts, sDrafts, meta);
  };

  const handlePreparePrint = (title: string, text: string) => {
    setPrintSheet({ title, text });
    window.setTimeout(() => {
      window.print();
    }, 120);
  };

  // Loading auth gate
  if (!authReady) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
      >
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} />
      </div>
    );
  }

  // Signed-out gate
  if (!user) {
    return (
      <AuthGate
        theme={theme}
        onChangeTheme={(nextTheme) => updatePrefs({ theme: nextTheme })}
        onSignIn={handleSignIn}
        loading={authLoading}
        error={authError}
      />
    );
  }

  // Preparing user workspace
  if (!workspaceReady) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3 p-6"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-secondary)' }}
      >
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} />
        <p className="text-sm">جارٍ تجهيز مكتبتك السحابية ومهام القروبات...</p>
      </div>
    );
  }

  const showSidebar = !focusMode && (activeTab === 'random' || activeTab === 'verified');
  const totalRandomCount = summaries.length + noteOnlyQuestions.length;

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof BookOpen;
    count?: number;
  }> = [
    { id: 'random', label: 'عشوائيات', icon: BookOpen },
    { id: 'verified', label: 'التجميعات', icon: Layers },
    { id: 'browser', label: 'المتصفح', icon: Globe },
    {
      id: 'ask',
      label: 'اسألني',
      icon: Sparkles,
      count: openMistakesCount > 0 ? openMistakesCount : undefined,
    },
    { id: 'settings', label: 'الضبط', icon: Settings },
  ];

  return (
    <>
      <div
        className="no-print min-h-screen flex flex-col pb-20 md:pb-0"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        {/* Top Bar Contract: Brand — 5 Exact Tabs — Share & Smart Add */}
        <header
          className="sticky top-0 z-30 border-b"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab('random');
                setSelectedChapterId('all');
              }}
              className="font-display text-2xl font-bold tracking-tight whitespace-nowrap shrink-0 cursor-pointer"
            >
              مُرتَّب
            </button>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'browser') setBrowserInitialSubView('tasks');
                      setActiveTab(item.id);
                    }}
                    className="py-5 border-b-2 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
                    style={
                      active
                        ? { borderColor: 'var(--accent)', color: 'var(--text-primary)' }
                        : { borderColor: 'transparent', color: 'var(--text-secondary)' }
                    }
                  >
                    <span>{item.label}</span>
                    {item.count !== undefined && (
                      <span className="text-xs tabular-nums font-semibold" style={{ color: 'var(--danger)' }}>
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                aria-label="مشاركة ونسخ حتى 150 سؤالاً للطباعة"
                title="مشاركة · نسخ للحافظة · طباعة"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-medium border whitespace-nowrap shrink-0 cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <Share className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span className="hidden sm:inline">مشاركة</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setIngestOpen({
                    open: true,
                    mode: activeTab === 'random' ? 'summary' : 'all_as_questions',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Plus className="w-4 h-4" />
                إضافة ذكية
              </button>
            </div>
          </div>
        </header>

        {/* Main workspace */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6">
          {/* Desktop Comfort Bar (compact, calm) */}
          {activeTab !== 'settings' && (
            <div className="hidden md:block">
              <ComfortBar
                theme={theme}
                fontSize={fontSize}
                lineSpacing={lineSpacing}
                focusMode={focusMode}
                onChangeTheme={(t) => updatePrefs({ theme: t })}
                onChangeFontSize={(s) => updatePrefs({ fontSize: s })}
                onChangeLineSpacing={(l) => updatePrefs({ lineSpacing: l })}
                onToggleFocus={() => updatePrefs({ focusMode: !focusMode })}
                onSignOut={handleSignOut}
                userDisplayName={user.displayName || ''}
              />
            </div>
          )}

          {/* Mobile Chapter Selector for عشوائيات & التجميعات */}
          {(activeTab === 'random' || activeTab === 'verified') && (
            <div className="md:hidden pt-4 flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedChapterId('all')}
                className="px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border"
                style={
                  selectedChapterId === 'all'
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
                كل الأبواب
              </button>
              {chapters.map((ch) => {
                const active = selectedChapterId === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setSelectedChapterId(ch.id)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border"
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
                    {ch.name}
                  </button>
                );
              })}
            </div>
          )}

          <div
            className={
              showSidebar
                ? 'py-6 md:py-8 grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] gap-8 items-start'
                : 'py-6 md:py-8 max-w-4xl mx-auto'
            }
          >
            {/* Desktop Chapters Sidebar */}
            {showSidebar && (
              <aside className="hidden md:block sticky top-24 space-y-2">
                <div className="px-3 pb-2 flex items-center justify-between">
                  <h2 className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                    أبواب الدين
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="text-xs hover:underline cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    إدارة
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedChapterId('all')}
                  className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-sm font-medium cursor-pointer"
                  style={
                    selectedChapterId === 'all'
                      ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  <span className="truncate">جميع الأبواب</span>
                  <span className="text-xs tabular-nums opacity-80">
                    {activeTab === 'verified' ? mcqQuestions.length : totalRandomCount}
                  </span>
                </button>

                <div className="space-y-0.5 pt-1">
                  {chapters.map((ch) => {
                    const active = selectedChapterId === ch.id;
                    const count =
                      activeTab === 'verified'
                        ? countsByChapter.get(ch.id)?.q ?? 0
                        : countsByChapter.get(ch.id)?.r ?? 0;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setSelectedChapterId(ch.id)}
                        className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm cursor-pointer"
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--accent)',
                                fontWeight: 600,
                              }
                            : { color: 'var(--text-secondary)' }
                        }
                      >
                        <span className="truncate">{ch.name}</span>
                        <span className="text-xs tabular-nums opacity-75 shrink-0">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </aside>
            )}

            {/* Active Stage */}
            <section className="min-w-0">
              {activeTab === 'random' && (
                <RandomTab
                  summaries={summaries}
                  noteOnlyQuestions={noteOnlyQuestions}
                  chapters={chapters}
                  selectedChapterId={selectedChapterId}
                  fontSize={fontSize}
                  lineSpacing={lineSpacing}
                  onOpenIngest={(mode) => setIngestOpen({ open: true, mode })}
                  onToggleBookmark={(id, val) => toggleSummaryBookmark(uid!, id, val)}
                  onUpdateSummary={(id, input) => updateSummaryContent(uid!, id, input)}
                  onDeleteSummary={(id) => deleteSummary(uid!, id)}
                  onDeleteNoteOnly={(id) => deleteQuestion(uid!, id)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'verified' && (
                <QuestionsView
                  questions={mcqQuestions}
                  chapters={chapters}
                  selectedChapterId={selectedChapterId}
                  fontSize={fontSize}
                  lineSpacing={lineSpacing}
                  onOpenIngest={(mode) => setIngestOpen({ open: true, mode })}
                  onOpenVerifyBatch={() => setVerifyBatchOpen(true)}
                  onToggleImportant={async (id, val) => {
                    await toggleQuestionImportant(uid!, id, val);
                    notify(
                      val
                        ? 'أُضيف السؤال إلى «مهم لابد نراجعه».'
                        : 'أُزيل من «مهم لابد نراجعه».'
                    );
                  }}
                  onToggleBookmark={(id, val) => toggleQuestionBookmark(uid!, id, val)}
                  onSaveExplanation={(id, text) => saveQuestionExplanation(uid!, id, text)}
                  onUpdateQuestion={(id, input) => updateQuestionContent(uid!, id, input)}
                  onDeleteQuestion={(id) => deleteQuestion(uid!, id)}
                  onDeleteDuplicates={(ids) => deleteQuestionsBatch(uid!, ids)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'browser' && (
                <BrowserTasksTab
                  key={browserInitialSubView}
                  tasks={sourceTasks}
                  chapters={chapters}
                  activeChapterId={selectedChapterId}
                  existingQuestions={questions}
                  captures={captures}
                  summaries={summaries}
                  activeCaptureId={activeCaptureId}
                  fontSize={fontSize}
                  lineSpacing={lineSpacing}
                  initialSubView={browserInitialSubView}
                  onSelectCapture={setActiveCaptureId}
                  onDeleteCapture={(captureId) => deleteCapture(uid!, captureId)}
                  onCreateTask={(input) => createSourceTask(uid!, input).then(() => undefined)}
                  onUpdateTaskProgress={(taskId, status, progress) =>
                    updateSourceTaskProgress(uid!, taskId, status, progress)
                  }
                  onUpdateTaskNotes={(taskId, notes) => updateSourceTaskNotes(uid!, taskId, notes)}
                  onDeleteTask={(taskId) => deleteSourceTask(uid!, taskId)}
                  onSaveAndOpenDone={handleSaveAndOpenDone}
                  onPreparePrint={handlePreparePrint}
                  onNotify={notify}
                />
              )}

              {activeTab === 'ask' && (
                <AskProfessorTab
                  chapters={chapters}
                  questions={mcqQuestions}
                  summaries={summaries}
                  importantQuestions={importantQuestions}
                  alerts={alerts}
                  mistakes={mistakes}
                  messages={tutorMessages}
                  fontSize={fontSize}
                  lineSpacing={lineSpacing}
                  initialSubTab={askInitialState.subTab}
                  initialQuizScope={askInitialState.quizScope}
                  initialChatPrompt={askInitialState.chatPrompt}
                  onConsumeInitialState={() => setAskInitialState({ subTab: 'chat' })}
                  onSaveTutorMessage={(role, content) =>
                    saveTutorMessage(uid!, role, content).then(() => undefined)
                  }
                  onClearTutorMessages={(ids) => clearTutorMessages(uid!, ids)}
                  onCreateAlert={(input) => createAlertNote(uid!, input).then(() => undefined)}
                  onToggleAlertPinned={(id, pinned) => toggleAlertPinned(uid!, id, pinned)}
                  onDeleteAlert={(id) => deleteAlertNote(uid!, id)}
                  onCreateMistake={(input) =>
                    createMistakeRecord(uid!, input).then(() => undefined)
                  }
                  onSetMistakeStatus={(id, status) => setMistakeStatus(uid!, id, status)}
                  onDeleteMistake={(id) => deleteMistakeRecord(uid!, id)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsTab
                  chapters={chapters}
                  questions={mcqQuestions}
                  summaries={summaries}
                  importantQuestions={importantQuestions}
                  theme={theme}
                  fontSize={fontSize}
                  lineSpacing={lineSpacing}
                  focusMode={focusMode}
                  userDisplayName={user.displayName || ''}
                  onChangeTheme={(t) => updatePrefs({ theme: t })}
                  onChangeFontSize={(s) => updatePrefs({ fontSize: s })}
                  onChangeLineSpacing={(l) => updatePrefs({ lineSpacing: l })}
                  onToggleFocus={() => updatePrefs({ focusMode: !focusMode })}
                  onSignOut={handleSignOut}
                  onToggleImportant={(id, val) => toggleQuestionImportant(uid!, id, val)}
                  onCreateChapter={async (input) => {
                    await createChapter(uid!, input);
                    notify('تمت إضافة الباب الجديد.');
                  }}
                  onUpdateChapter={async (id, input) => {
                    await updateChapter(uid!, id, input);
                    notify('تم تحديث الباب.');
                  }}
                  onDeleteChapter={async (chapterId, targetId) => {
                    const affectedQ = questions.filter((q) => q.chapterId === chapterId);
                    const affectedS = summaries.filter((s) => s.chapterId === chapterId);
                    await deleteChapterAndReassign(uid!, chapterId, targetId, affectedQ, affectedS);
                    if (selectedChapterId === chapterId) setSelectedChapterId('all');
                    notify('تم نقل المحتوى وحذف الباب.');
                  }}
                  onJumpToChapter={(chapterId, target) => {
                    setSelectedChapterId(chapterId);
                    setActiveTab(target);
                  }}
                  onOpenIngest={() => setIngestOpen({ open: true, mode: 'auto' })}
                  onOpenBrowserCapture={() => {
                    setBrowserInitialSubView('capture');
                    setActiveTab('browser');
                  }}
                  onOpenShareExport={() => setShareOpen(true)}
                  onAskProfessorAboutImportant={(prompt) => {
                    setAskInitialState({ subTab: 'chat', chatPrompt: prompt });
                    setActiveTab('ask');
                  }}
                  onQuizImportant={() => {
                    setAskInitialState({ subTab: 'quiz', quizScope: 'important' });
                    setActiveTab('ask');
                  }}
                  onNotify={notify}
                />
              )}
            </section>
          </div>
        </main>

        {/* Persistent pullable Arrow Collector */}
        <ArrowCollector
          open={collectorOpen}
          onToggleOpen={setCollectorOpen}
          chapters={chapters}
          activeChapterId={selectedChapterId}
          existingQuestions={questions}
          onSaveBatch={handleSaveIngestedBatch}
          onNotify={notify}
        />

        {/* Mobile bottom navigation bar — exact 5 tabs */}
        <nav
          className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t grid grid-cols-5 h-16"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'browser') setBrowserInitialSubView('tasks');
                  setActiveTab(item.id);
                }}
                className="relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium whitespace-nowrap cursor-pointer"
                style={{ color: active ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Smart Telegram Ingest Modal */}
        {ingestOpen.open && (
          <IngestModal
            initialMode={ingestOpen.mode}
            chapters={chapters}
            existingQuestions={questions}
            onClose={() => setIngestOpen({ open: false, mode: 'auto' })}
            onSaveBatch={handleSaveIngestedBatch}
          />
        )}

        {/* Batch Verify Modal (vet MCQs with الأستاذ «اسألني» without cluttering التجميعات) */}
        {verifyBatchOpen && (
          <VerifyBatchModal
            open={verifyBatchOpen}
            questions={mcqQuestions}
            chapters={chapters}
            onClose={() => setVerifyBatchOpen(false)}
            onApplyBatch={(items) => applyVerifiedQuestionsBatch(uid!, items)}
            onNotify={notify}
          />
        )}

        {/* Safari-style Share / Copy to Clipboard / Print Modal */}
        {shareOpen && (
          <ShareExportModal
            open={shareOpen}
            onClose={() => setShareOpen(false)}
            activeTab={activeTab}
            chapters={chapters}
            selectedChapterId={selectedChapterId}
            questions={mcqQuestions}
            summaries={summaries}
            onPreparePrint={handlePreparePrint}
            onNotify={notify}
          />
        )}

        {/* Quiet Toast */}
        {toast && (
          <div className="no-print fixed bottom-20 md:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 pointer-events-none flex justify-center sm:justify-start">
            <div
              className="px-4 py-3 rounded-xl text-sm font-medium border max-w-sm"
              style={
                toast.tone === 'error'
                  ? {
                      backgroundColor: 'var(--danger-soft)',
                      borderColor: 'var(--danger)',
                      color: 'var(--danger)',
                    }
                  : {
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }
              }
            >
              {toast.message}
            </div>
          </div>
        )}
      </div>

      {/* Dedicated plain-text print sheet (visible only when printing) */}
      <div id="murattab-print-sheet" aria-hidden="true">
        {printSheet ? printSheet.text : ''}
      </div>
    </>
  );
}
