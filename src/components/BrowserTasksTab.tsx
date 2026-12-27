import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Globe,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CaptureRecord,
  CaptureSourceType,
  Chapter,
  FontSizeScale,
  IngestedQuestionDraft,
  IngestedSummaryDraft,
  LineSpacingScale,
  Question,
  SourceTask,
  SourceTaskScope,
  SourceTaskStatus,
  Summary,
} from '../types';
import { FIELD_LIMITS } from '../lib/validation';
import { SafariToolTab } from './SafariToolTab';
import { CompletedTab } from './CompletedTab';

type BrowserSubView = 'tasks' | 'capture' | 'done';

interface BrowserTasksTabProps {
  tasks: SourceTask[];
  chapters: Chapter[];
  activeChapterId: string;
  existingQuestions: Question[];
  captures: CaptureRecord[];
  summaries: Summary[];
  activeCaptureId: string | null;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  onSelectCapture: (captureId: string | null) => void;
  onDeleteCapture: (captureId: string) => Promise<void>;
  onCreateTask: (input: {
    title: string;
    scope: SourceTaskScope;
    notes: string;
    sortOrder: number;
  }) => Promise<void>;
  onUpdateTaskProgress: (
    taskId: string,
    status: SourceTaskStatus,
    progress: number
  ) => Promise<void>;
  onUpdateTaskNotes: (taskId: string, notes: string) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onSaveAndOpenDone: (
    questions: IngestedQuestionDraft[],
    summaries: IngestedSummaryDraft[],
    meta: { title: string; chapterId: string; sourceType: CaptureSourceType }
  ) => Promise<void>;
  onPreparePrint: (title: string, text: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
  initialSubView?: BrowserSubView;
}

const STATUS_LABELS: Record<SourceTaskStatus, string> = {
  pending: 'لم يبدأ',
  in_progress: 'جارٍ العمل',
  done: 'مكتمل',
};

export function BrowserTasksTab({
  tasks,
  chapters,
  activeChapterId,
  existingQuestions,
  captures,
  summaries,
  activeCaptureId,
  fontSize,
  lineSpacing,
  onSelectCapture,
  onDeleteCapture,
  onCreateTask,
  onUpdateTaskProgress,
  onUpdateTaskNotes,
  onDeleteTask,
  onSaveAndOpenDone,
  onPreparePrint,
  onNotify,
  initialSubView = 'tasks',
}: BrowserTasksTabProps) {
  const [subView, setSubView] = useState<BrowserSubView>(initialSubView);
  const [statusFilter, setStatusFilter] = useState<'all' | SourceTaskStatus>('all');
  const [prefillTitle, setPrefillTitle] = useState('');
  const [prefillQuestionsOnly, setPrefillQuestionsOnly] = useState(false);

  // Per-task local note drafts (saved on blur or explicit button, never per keystroke)
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add new custom task modal
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newScope, setNewScope] = useState<SourceTaskScope>('all');
  const [newNotes, setNewNotes] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  const stats = useMemo(() => {
    const total = tasks.length;
    const done = tasks.filter((t) => t.status === 'done' || t.progress >= 100).length;
    const inProgress = tasks.filter(
      (t) => t.status === 'in_progress' && t.progress < 100
    ).length;
    const avg =
      total === 0
        ? 0
        : Math.round(tasks.reduce((sum, t) => sum + (t.progress || 0), 0) / total);
    return { total, done, inProgress, avg };
  }, [tasks]);

  const visibleTasks = useMemo(() => {
    if (statusFilter === 'all') return tasks;
    return tasks.filter((t) => t.status === statusFilter);
  }, [tasks, statusFilter]);

  const handleStartTask = (task: SourceTask) => {
    setPrefillTitle(task.title);
    setPrefillQuestionsOnly(task.scope === 'questions_only');
    setSubView('capture');
    if (task.status === 'pending') {
      void onUpdateTaskProgress(task.id, 'in_progress', Math.max(task.progress, 5));
    }
    onNotify(`جاهز لالتقاط دفعة من «${task.title}».`);
  };

  const handleProgressCommit = async (task: SourceTask, nextProgress: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextProgress)));
    const nextStatus: SourceTaskStatus =
      clamped >= 100 ? 'done' : clamped > 0 ? 'in_progress' : 'pending';
    await onUpdateTaskProgress(task.id, nextStatus, clamped);
  };

  const handleStatusChange = async (task: SourceTask, nextStatus: SourceTaskStatus) => {
    const nextProgress =
      nextStatus === 'done'
        ? 100
        : nextStatus === 'pending'
        ? 0
        : Math.max(10, Math.min(95, task.progress || 25));
    await onUpdateTaskProgress(task.id, nextStatus, nextProgress);
  };

  const handleSaveNote = async (task: SourceTask) => {
    const draft = noteDrafts[task.id];
    if (draft === undefined || draft === task.notes) return;
    await onUpdateTaskNotes(task.id, draft);
    onNotify('تم حفظ الملاحظة.');
  };

  const handleAddCustomTask = async () => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    setSavingNew(true);
    try {
      const nextOrder =
        tasks.length > 0 ? Math.max(...tasks.map((t) => t.sortOrder)) + 1 : 1;
      await onCreateTask({
        title: trimmed,
        scope: newScope,
        notes: newNotes.trim(),
        sortOrder: nextOrder,
      });
      setNewTitle('');
      setNewScope('all');
      setNewNotes('');
      setAddOpen(false);
      onNotify('تمت إضافة القناة إلى قائمة المهام.');
    } finally {
      setSavingNew(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-3" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-center gap-2 overflow-x-auto">
          {([
            { id: 'tasks', label: `مهام القروبات (${tasks.length})`, icon: ClipboardList },
            { id: 'capture', label: 'الاختصارات والرفع', icon: Globe },
            { id: 'done', label: `تمت (${captures.length})`, icon: CheckCircle2 },
          ] as const).map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'done') onSelectCapture(null);
                  setSubView(tab.id);
                }}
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
                {tab.label}
              </button>
            );
          })}
        </div>

        {subView === 'tasks' && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Plus className="w-4 h-4" />
            إضافة مصدر
          </button>
        )}
      </div>

      {/* View 1: 13 Source Tasks Tracker */}
      {subView === 'tasks' && (
        <div className="space-y-6">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-bold">المتصفح ومهام القروبات</h1>
            <p className="text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
              تابع إنجازك في القروبات والقنوات الـ 13 وحدّد نسبة ما بقي من كل قروب. اضغط «ابدأ» لأي قروب لفتح أداة الاختصارات والرفع مهيّأة باسمه فوراً.
            </p>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              تنويه عملي: يمنع تليجرام التصفح المضمّن أو السحب الآلي في الخلفية للقروبات الخاصة؛ لذا يتم الجمع عبر اختصار سفاري أو دفعة صور أو ملف تصدير من حسابك مباشرة.
            </p>
          </div>

          {/* Overall Summary Strip */}
          <div className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                <span className="font-semibold">
                  متوسط الإنجاز: <span style={{ color: 'var(--accent)' }}>{stats.avg}%</span>
                </span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span style={{ color: 'var(--success)' }}>{stats.done} مكتمل</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span style={{ color: 'var(--warning)' }}>{stats.inProgress} جارٍ</span>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {Math.max(0, stats.total - stats.done - stats.inProgress)} لم يبدأ
                </span>
              </div>
              <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {stats.done} من {stats.total} قروب
              </span>
            </div>
            <div
              className="w-full h-2 rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${stats.avg}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>
          </div>

          {/* Status Filters */}
          <div className="flex flex-wrap items-center gap-2">
            {([
              { id: 'all', label: 'الكل' },
              { id: 'pending', label: 'لم يبدأ' },
              { id: 'in_progress', label: 'جارٍ العمل' },
              { id: 'done', label: 'مكتمل' },
            ] as const).map((f) => {
              const active = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 cursor-pointer"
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
                  {f.label}
                </button>
              );
            })}
          </div>

          {/* Tasks list */}
          <div className="space-y-3">
            {visibleTasks.map((task) => {
              const remaining = Math.max(0, 100 - (task.progress || 0));
              const noteVal = noteDrafts[task.id] ?? task.notes ?? '';
              const confirming = confirmDeleteId === task.id;
              const statusColor =
                task.status === 'done'
                  ? 'var(--success)'
                  : task.status === 'in_progress'
                  ? 'var(--warning)'
                  : 'var(--text-muted)';

              return (
                <article
                  key={task.id}
                  className="surface-card rounded-2xl p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold" style={{ color: statusColor }}>
                          {STATUS_LABELS[task.status]}
                        </span>
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                        <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                          {task.progress >= 100 ? 'منجز بالكامل' : `المنجز ${task.progress}% · الباقي ${remaining}%`}
                        </span>
                        {task.scope === 'questions_only' && (
                          <>
                            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                            <span className="font-medium" style={{ color: 'var(--accent)' }}>
                              أسئلة وتجميعات فقط
                            </span>
                          </>
                        )}
                      </div>
                      <h2 className="font-display text-xl font-bold leading-snug">
                        {task.title}
                      </h2>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={task.status}
                        onChange={(e) =>
                          handleStatusChange(task, e.target.value as SourceTaskStatus)
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                        aria-label={`حالة ${task.title}`}
                      >
                        <option value="pending">لم يبدأ</option>
                        <option value="in_progress">جارٍ</option>
                        <option value="done">مكتمل</option>
                      </select>

                      <button
                        type="button"
                        onClick={() => handleStartTask(task)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                      >
                        <Play className="w-3.5 h-3.5" />
                        ابدأ
                      </button>

                      {confirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteTask(task.id);
                              setConfirmDeleteId(null);
                              onNotify('تم حذف المهمة.');
                            }}
                            className="px-2 py-1 rounded-md text-xs font-medium cursor-pointer"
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
                          onClick={() => setConfirmDeleteId(task.id)}
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{ color: 'var(--text-muted)' }}
                          aria-label={`حذف ${task.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress slider + quick percentages */}
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={task.progress}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        void handleProgressCommit(task, val);
                      }}
                      className="flex-1 min-w-[160px] accent-[#146c5b] cursor-pointer"
                      aria-label={`نسبة إنجاز ${task.title}`}
                    />
                    <span className="text-xs font-semibold tabular-nums w-10 text-left">
                      {task.progress}%
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {[0, 30, 60, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handleProgressCommit(task, pct)}
                          className="px-2 py-1 rounded-md border cursor-pointer tabular-nums"
                          style={{
                            backgroundColor:
                              task.progress === pct ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                            borderColor:
                              task.progress === pct ? 'var(--accent)' : 'var(--border-hairline)',
                            color:
                              task.progress === pct ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Notes input saved on blur */}
                  <input
                    type="text"
                    value={noteVal}
                    maxLength={FIELD_LIMITS.taskNotesMax}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                    }
                    onBlur={() => void handleSaveNote(task)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    placeholder="ملاحظة (مثال: وصلت لتاريخ 15 رجب، باقي 40%...)"
                    className="w-full px-3.5 py-2 rounded-xl text-xs border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* View 2: Apple Shortcuts + Multi-image + Structured JSON Import */}
      {subView === 'capture' && (
        <SafariToolTab
          chapters={chapters}
          activeChapterId={activeChapterId}
          existingQuestions={existingQuestions}
          prefillTitle={prefillTitle}
          prefillQuestionsOnly={prefillQuestionsOnly}
          onSaveAndOpenDone={async (q, s, meta) => {
            await onSaveAndOpenDone(q, s, meta);
            setSubView('done');
          }}
          onNotify={onNotify}
        />
      )}

      {/* View 3: Completed Batches */}
      {subView === 'done' && (
        <CompletedTab
          captures={captures}
          questions={existingQuestions}
          summaries={summaries}
          chapters={chapters}
          activeCaptureId={activeCaptureId}
          onSelectCapture={onSelectCapture}
          onDeleteCapture={onDeleteCapture}
          onOpenSafariTool={() => setSubView('capture')}
          onPreparePrint={onPreparePrint}
          onNotify={onNotify}
          fontSize={fontSize}
          lineSpacing={lineSpacing}
        />
      )}

      {/* Add Custom Source Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div className="surface-card rounded-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">إضافة قروب أو قناة</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-2 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium">اسم القروب أو القناة</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  maxLength={FIELD_LIMITS.taskTitleMax}
                  placeholder="مثال: تجميعات الفقه 1447"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">نطاق الجمع</label>
                <select
                  value={newScope}
                  onChange={(e) => setNewScope(e.target.value as SourceTaskScope)}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <option value="all">الكل (أسئلة وفوائد)</option>
                  <option value="questions_only">أسئلة وتجميعات فقط</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">ملاحظة (اختياري)</label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  maxLength={FIELD_LIMITS.taskNotesMax}
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2 rounded-xl text-sm cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleAddCustomTask}
                disabled={savingNew || !newTitle.trim()}
                className="px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-55"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {savingNew ? 'جارٍ الإضافة...' : 'إضافة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
