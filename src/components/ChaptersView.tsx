import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Chapter, Question, Summary } from '../types';
import { FIELD_LIMITS } from '../lib/validation';

interface ChaptersViewProps {
  chapters: Chapter[];
  questions: Question[];
  summaries: Summary[];
  onCreateChapter: (input: {
    name: string;
    description: string;
    subtopics: string[];
    sortOrder: number;
  }) => Promise<void>;
  onUpdateChapter: (
    chapterId: string,
    input: {
      name: string;
      description: string;
      subtopics: string[];
      sortOrder: number;
    }
  ) => Promise<void>;
  onDeleteChapter: (chapterId: string, targetChapterId: string) => Promise<void>;
  onJumpToChapter: (chapterId: string, target: 'verified' | 'random') => void;
}

export function ChaptersView({
  chapters,
  questions,
  summaries,
  onCreateChapter,
  onUpdateChapter,
  onDeleteChapter,
  onJumpToChapter,
}: ChaptersViewProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Chapter | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [subtopicsText, setSubtopicsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [deleting, setDeleting] = useState<Chapter | null>(null);
  const [reassignId, setReassignId] = useState('');
  const [busyDelete, setBusyDelete] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setSubtopicsText('');
    setError('');
    setEditorOpen(true);
  };

  const openEdit = (chapter: Chapter) => {
    setEditing(chapter);
    setName(chapter.name);
    setDescription(chapter.description);
    setSubtopicsText(chapter.subtopics.join('، '));
    setError('');
    setEditorOpen(true);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('يرجى كتابة اسم الباب.');
      return;
    }
    const subtopics = subtopicsText
      .split(/[،,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.subtopicsMax);

    setSaving(true);
    setError('');
    try {
      if (editing) {
        await onUpdateChapter(editing.id, {
          name: trimmed,
          description: description.trim(),
          subtopics,
          sortOrder: editing.sortOrder,
        });
      } else {
        const nextOrder =
          chapters.length > 0 ? Math.max(...chapters.map((c) => c.sortOrder)) + 1 : 1;
        await onCreateChapter({
          name: trimmed,
          description: description.trim(),
          subtopics,
          sortOrder: nextOrder,
        });
      }
      setEditorOpen(false);
    } catch {
      setError('تعذّر حفظ الباب. حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const openDelete = (chapter: Chapter) => {
    const fallback = chapters.find((c) => c.id !== chapter.id);
    if (!fallback) return;
    setDeleting(chapter);
    setReassignId(fallback.id);
  };

  const confirmDelete = async () => {
    if (!deleting || !reassignId) return;
    setBusyDelete(true);
    try {
      await onDeleteChapter(deleting.id, reassignId);
      setDeleting(null);
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-bold">أبواب الدين</h1>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            ينظّم التطبيق جميع التجميعات وملخصات القروبات المتبعثرة تلقائياً ضمن هذه الأبواب.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
        >
          <Plus className="w-4 h-4" />
          إضافة باب جديد
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {chapters.map((chapter) => {
          const qCount = questions.filter((q) => q.chapterId === chapter.id).length;
          const sCount = summaries.filter((s) => s.chapterId === chapter.id).length;

          return (
            <article
              key={chapter.id}
              className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-2xl font-bold leading-snug">
                    {chapter.name}
                  </h2>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(chapter)}
                      className="p-2 rounded-lg cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                      aria-label={`تعديل ${chapter.name}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {chapters.length > 1 && (
                      <button
                        type="button"
                        onClick={() => openDelete(chapter)}
                        className="p-2 rounded-lg cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                        aria-label={`حذف ${chapter.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {chapter.description && (
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {chapter.description}
                  </p>
                )}

                {chapter.subtopics.length > 0 && (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                    {chapter.subtopics.join(' · ')}
                  </p>
                )}
              </div>

              <div
                className="pt-4 border-t flex flex-wrap items-center justify-between gap-3 text-xs"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-center gap-2 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span>{qCount} سؤال</span>
                  <span aria-hidden="true">·</span>
                  <span>{sCount} ملخص</span>
                </div>

                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onJumpToChapter(chapter.id, 'verified')}
                    className="font-medium hover:underline whitespace-nowrap cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    عرض التجميعات
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToChapter(chapter.id, 'random')}
                    className="font-medium hover:underline whitespace-nowrap cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    عرض العشوائيات
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Add/Edit Chapter Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div className="surface-card rounded-2xl w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold">
                {editing ? 'تعديل الباب' : 'إضافة باب ديني جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-2 rounded-lg cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium">اسم الباب</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={FIELD_LIMITS.chapterNameMax}
                  placeholder="مثال: الفرائض والمواريث"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">وصف مختصر</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={FIELD_LIMITS.chapterDescMax}
                  placeholder="ما المسائل التي تندرج تحت هذا الباب؟"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm border resize-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium">الأبواب الفرعية (افصل بفاصلة)</label>
                <input
                  type="text"
                  value={subtopicsText}
                  onChange={(e) => setSubtopicsText(e.target.value)}
                  placeholder="الطهارة، الصلاة، الزكاة، الصيام"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm border"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
              </div>

              {error && (
                <p
                  className="text-xs px-3 py-2 rounded-lg"
                  style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
                >
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="px-5 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete & Reassign Modal */}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45">
          <div className="surface-card rounded-2xl w-full max-w-md p-6 space-y-5">
            <h2 className="font-display text-2xl font-bold">حذف باب «{deleting.name}»</h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              حتى لا تفقد أي سؤال أو ملخص، سيتم نقل محتوى هذا الباب تلقائياً إلى الباب البديل
              الذي تختاره:
            </p>
            <select
              value={reassignId}
              onChange={(e) => setReassignId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-sm border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              {chapters
                .filter((c) => c.id !== deleting.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleting(null)}
                className="px-4 py-2 rounded-lg text-sm font-medium cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={busyDelete}
                className="px-5 py-2 rounded-lg text-sm font-medium cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--danger)', color: '#fff' }}
              >
                {busyDelete ? 'جارٍ النقل والحذف...' : 'نقل المحتوى وحذف الباب'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
