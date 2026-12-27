import { useMemo, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Chapter, FontSizeScale, LineSpacingScale, Summary } from '../types';
import { FIELD_LIMITS } from '../lib/validation';
import { polishSummaryText } from '../lib/ai';

interface SummariesViewProps {
  summaries: Summary[];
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
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function SummariesView({
  summaries,
  chapters,
  selectedChapterId,
  fontSize,
  lineSpacing,
  onOpenIngest,
  onToggleBookmark,
  onUpdateSummary,
  onDeleteSummary,
  onNotify,
}: SummariesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [subtopicFilter, setSubtopicFilter] = useState('all');
  const [onlyBookmarked, setOnlyBookmarked] = useState(false);
  const [expandedOriginals, setExpandedOriginals] = useState<Set<string>>(new Set());
  const [polishingKey, setPolishingKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Edit modal
  const [editing, setEditing] = useState<Summary | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editText, setEditText] = useState('');
  const [editPoints, setEditPoints] = useState('');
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
        ? summaries
        : summaries.filter((s) => s.chapterId === selectedChapterId);
    for (const s of scoped) {
      if (s.subtopic) set.add(s.subtopic);
    }
    return Array.from(set);
  }, [summaries, selectedChapterId]);

  const filteredSummaries = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return summaries.filter((s) => {
      if (selectedChapterId !== 'all' && s.chapterId !== selectedChapterId) return false;
      if (onlyBookmarked && !s.bookmarked) return false;
      if (subtopicFilter !== 'all' && s.subtopic !== subtopicFilter) return false;
      if (needle) {
        const hay = `${s.title} ${s.cleanText} ${s.subtopic} ${s.sourceGroup} ${s.keyPoints.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [summaries, selectedChapterId, onlyBookmarked, subtopicFilter, searchQuery]);

  const activeChapterName =
    selectedChapterId === 'all'
      ? 'جميع الأبواب'
      : chapterMap.get(selectedChapterId)?.name || 'القروبات المتبعثرة';

  const readingClass = `reading-${fontSize} leading-comfort-${lineSpacing}`;

  const toggleOriginal = (id: string) => {
    setExpandedOriginals((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handlePolish = async (
    s: Summary,
    style: 'simpler' | 'concise' | 'structured'
  ) => {
    const key = `${s.id}:${style}`;
    setPolishingKey(key);
    try {
      const ch = chapterMap.get(s.chapterId);
      const polished = await polishSummaryText({
        title: s.title,
        text: s.originalText || s.cleanText,
        style,
        chapterName: ch?.name || '',
      });
      await onUpdateSummary(s.id, {
        chapterId: s.chapterId,
        subtopic: s.subtopic,
        title: polished.title,
        cleanText: polished.cleanText,
        keyPoints: polished.keyPoints,
        sourceGroup: s.sourceGroup,
      });
      onNotify('تم تحسين صياغة الملخص وترتيبه.');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذّرت إعادة الصياغة حالياً.',
        'error'
      );
    } finally {
      setPolishingKey(null);
    }
  };

  const openEdit = (s: Summary) => {
    setEditing(s);
    setEditTitle(s.title);
    setEditText(s.cleanText);
    setEditPoints(s.keyPoints.join('\n'));
    setEditChapterId(s.chapterId);
    setEditSubtopic(s.subtopic);
    setEditSource(s.sourceGroup);
  };

  const handleSaveEdit = async () => {
    if (!editing || !editText.trim()) return;
    setSavingEdit(true);
    try {
      await onUpdateSummary(editing.id, {
        chapterId: editChapterId,
        subtopic: editSubtopic,
        title: editTitle || editing.title,
        cleanText: editText,
        keyPoints: editPoints
          .split('\n')
          .map((p) => p.trim())
          .filter(Boolean),
        sourceGroup: editSource,
      });
      setEditing(null);
      onNotify('تم حفظ تعديلات الملخص.');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold">{activeChapterName}</h1>
          <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
            <span>عشوائيات · دروس وفوائد وشروح صور مرتبة</span>
            <span aria-hidden="true">·</span>
            <span>{filteredSummaries.length} مادة</span>
          </div>
        </div>
      </div>

      {/* Filter bar */}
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
            placeholder="ابحث في الملخصات والفوائد والنقاط..."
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
            {availableSubtopics.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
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
      </div>

      {/* Empty state */}
      {filteredSummaries.length === 0 ? (
        <div className="surface-card rounded-2xl py-16 px-6 text-center space-y-4">
          <h2 className="font-display text-2xl font-bold">
            {summaries.length === 0
              ? 'لا توجد ملخصات منظمة بعد'
              : 'لا توجد ملخصات مطابقة لبحثك'}
          </h2>
          <p className="text-sm max-w-md mx-auto leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {summaries.length === 0
              ? 'انسخ أي ملخص أو رسالة مبعثرة من قروبات تليجرام، وسنعيد صياغتها لتصبح سلسة ومرتبة تحت الباب الديني المناسب دون أي فوضى.'
              : 'جرّب تغيير الباب أو مسح عبارة البحث.'}
          </p>
          {summaries.length === 0 && (
            <button
              type="button"
              onClick={() => onOpenIngest('summary')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
            >
              ترتيب أول ملخص
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {filteredSummaries.map((s) => {
            const chapter = chapterMap.get(s.chapterId);
            const showOriginal = expandedOriginals.has(s.id);
            const isConfirmingDelete = confirmDeleteId === s.id;
            const busyAny = polishingKey?.startsWith(`${s.id}:`) ?? false;

            return (
              <article key={s.id} className="surface-card rounded-2xl p-6 sm:p-7 space-y-5">
                {/* Quiet unboxed metadata + actions */}
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div
                      className="flex flex-wrap items-center gap-2 text-xs"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>{chapter?.name || 'باب عام'}</span>
                      {s.subtopic && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{s.subtopic}</span>
                        </>
                      )}
                      {s.sourceGroup && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{s.sourceGroup}</span>
                        </>
                      )}
                    </div>
                    <h2 className="font-display text-2xl font-bold leading-snug">{s.title}</h2>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleBookmark(s.id, !s.bookmarked)}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: s.bookmarked ? 'var(--accent)' : 'var(--text-muted)' }}
                      aria-label={s.bookmarked ? 'إزالة من المحفوظة' : 'حفظ للمراجعة'}
                    >
                      <Bookmark className="w-4 h-4" fill={s.bookmarked ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      aria-label="تعديل الملخص"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteSummary(s.id);
                            setConfirmDeleteId(null);
                            onNotify('تم حذف الملخص.');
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
                        onClick={() => setConfirmDeleteId(s.id)}
                        className="p-2 rounded-lg cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                        aria-label="حذف الملخص"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Polished smooth prose */}
                <p className={`max-w-[72ch] whitespace-pre-line ${readingClass}`}>
                  {s.cleanText}
                </p>

                {/* Structured key takeaways */}
                {s.keyPoints.length > 0 && (
                  <div
                    className="rounded-xl p-5 space-y-2.5"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    <h3 className="text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                      أبرز الفوائد والنقاط
                    </h3>
                    <ul className={`space-y-1.5 list-disc pr-5 ${readingClass}`}>
                      {s.keyPoints.map((pt, i) => (
                        <li key={`${s.id}-pt-${i}`}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Original text toggle */}
                {showOriginal && s.originalText && (
                  <div
                    className="rounded-xl p-4 border text-sm whitespace-pre-line leading-relaxed"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-muted)' }}>
                      النص الأصلي قبل التنظيم
                    </div>
                    {s.originalText}
                  </div>
                )}

                {/* Polish & compare footer */}
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      إعادة الصياغة:
                    </span>
                    {([
                      { key: 'simpler', label: 'أبسط' },
                      { key: 'concise', label: 'أكثر اختصاراً' },
                      { key: 'structured', label: 'أكثر ترتيباً' },
                    ] as const).map((opt) => {
                      const active = polishingKey === `${s.id}:${opt.key}`;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => handlePolish(s, opt.key)}
                          disabled={busyAny}
                          className="inline-flex items-center gap-1 text-xs font-medium hover:underline whitespace-nowrap cursor-pointer disabled:opacity-50"
                          style={{ color: 'var(--accent)' }}
                        >
                          {active ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {s.originalText && (
                    <button
                      type="button"
                      onClick={() => toggleOriginal(s.id)}
                      className="inline-flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {showOriginal ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      {showOriginal ? 'إخفاء النص الأصلي' : 'عرض النص الأصلي'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Edit Summary Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div className="surface-card rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">تعديل الملخص</h2>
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
                <label className="block text-xs font-medium">عنوان الملخص</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  maxLength={FIELD_LIMITS.summaryTitleMax}
                  className="w-full px-3 py-2 rounded-lg text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">النص المنظم السلس</label>
                <textarea
                  rows={6}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  maxLength={FIELD_LIMITS.summaryTextMax}
                  className="w-full px-3 py-2 rounded-lg text-sm border leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-medium">النقاط الرئيسية (كل نقطة في سطر)</label>
                <textarea
                  rows={4}
                  value={editPoints}
                  onChange={(e) => setEditPoints(e.target.value)}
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
