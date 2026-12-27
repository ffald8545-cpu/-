import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  clampArray,
  clampText,
  DEFAULT_ISLAMIC_CHAPTERS,
  DEFAULT_SOURCE_TASKS,
  FIELD_LIMITS,
  normalizeArabicText,
  sanitizeId,
} from './validation';
import type {
  AlertCategory,
  AlertNote,
  CaptureRecord,
  CaptureSourceType,
  Chapter,
  FontSizeScale,
  IngestedQuestionDraft,
  IngestedSummaryDraft,
  LineSpacingScale,
  MistakeRecord,
  Question,
  QuestionStatus,
  ReadingPreferences,
  ReadingTheme,
  SourceTask,
  SourceTaskScope,
  SourceTaskStatus,
  Summary,
  TutorMessage,
} from '../types';

function makeDocId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return sanitizeId(`${prefix}-${Date.now()}-${randomPart}`);
}

export async function ensureUserWorkspace(
  uid: string,
  displayName: string
): Promise<void> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const batch = writeBatch(db);
      batch.set(userRef, {
        ownerId: uid,
        displayName: clampText(displayName || '', FIELD_LIMITS.displayNameMax),
        seededDefaultChapters: true,
        seededSourceTasks: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const ch of DEFAULT_ISLAMIC_CHAPTERS) {
        const chRef = doc(db, 'users', uid, 'chapters', ch.id);
        batch.set(chRef, {
          ownerId: uid,
          name: clampText(ch.name, FIELD_LIMITS.chapterNameMax),
          description: clampText(ch.description, FIELD_LIMITS.chapterDescMax),
          subtopics: clampArray(ch.subtopics, FIELD_LIMITS.subtopicsMax, FIELD_LIMITS.subtopicMax),
          sortOrder: ch.sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const task of DEFAULT_SOURCE_TASKS) {
        const tRef = doc(db, 'users', uid, 'sourceTasks', task.id);
        batch.set(tRef, {
          ownerId: uid,
          title: clampText(task.title, FIELD_LIMITS.taskTitleMax),
          scope: task.scope,
          status: 'pending',
          progress: 0,
          notes: clampText(task.notes, FIELD_LIMITS.taskNotesMax),
          collectedCount: 0,
          sortOrder: task.sortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const prefRef = doc(db, 'users', uid, 'preferences', 'reading');
      batch.set(prefRef, {
        ownerId: uid,
        theme: 'light',
        fontSize: 'md',
        lineSpacing: 'relaxed',
        focusMode: false,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      return;
    }

    const data = snap.data();
    const needsChapters = !data?.seededDefaultChapters;
    const needsTasks = !data?.seededSourceTasks;
    if (needsChapters || needsTasks) {
      const batch = writeBatch(db);
      if (needsChapters) {
        for (const ch of DEFAULT_ISLAMIC_CHAPTERS) {
          const chRef = doc(db, 'users', uid, 'chapters', ch.id);
          batch.set(chRef, {
            ownerId: uid,
            name: clampText(ch.name, FIELD_LIMITS.chapterNameMax),
            description: clampText(ch.description, FIELD_LIMITS.chapterDescMax),
            subtopics: clampArray(ch.subtopics, FIELD_LIMITS.subtopicsMax, FIELD_LIMITS.subtopicMax),
            sortOrder: ch.sortOrder,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (needsTasks) {
        for (const task of DEFAULT_SOURCE_TASKS) {
          const tRef = doc(db, 'users', uid, 'sourceTasks', task.id);
          batch.set(tRef, {
            ownerId: uid,
            title: clampText(task.title, FIELD_LIMITS.taskTitleMax),
            scope: task.scope,
            status: 'pending',
            progress: 0,
            notes: clampText(task.notes, FIELD_LIMITS.taskNotesMax),
            collectedCount: 0,
            sortOrder: task.sortOrder,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (needsChapters) patch.seededDefaultChapters = true;
      if (needsTasks) patch.seededSourceTasks = true;
      batch.update(userRef, patch);
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export function subscribeChapters(
  uid: string,
  onData: (chapters: Chapter[]) => void
): Unsubscribe {
  const path = `users/${uid}/chapters`;
  const q = query(
    collection(db, 'users', uid, 'chapters'),
    where('ownerId', '==', uid),
    orderBy('sortOrder', 'asc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: Chapter[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Chapter, 'id'>),
      }));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeQuestions(
  uid: string,
  onData: (questions: Question[]) => void
): Unsubscribe {
  const path = `users/${uid}/questions`;
  const q = query(
    collection(db, 'users', uid, 'questions'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(300)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: Question[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Question, 'id'>),
      }));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeSummaries(
  uid: string,
  onData: (summaries: Summary[]) => void
): Unsubscribe {
  const path = `users/${uid}/summaries`;
  const q = query(
    collection(db, 'users', uid, 'summaries'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: Summary[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Summary, 'id'>),
      }));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeCaptures(
  uid: string,
  onData: (captures: CaptureRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/captures`;
  const q = query(
    collection(db, 'users', uid, 'captures'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: CaptureRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<CaptureRecord, 'id'>),
      }));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function deleteCapture(uid: string, captureId: string): Promise<void> {
  const path = `users/${uid}/captures/${captureId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'captures', captureId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribePreferences(
  uid: string,
  onData: (prefs: ReadingPreferences) => void
): Unsubscribe {
  const path = `users/${uid}/preferences/reading`;
  const ref = doc(db, 'users', uid, 'preferences', 'reading');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as ReadingPreferences);
      }
    },
    (err) => handleFirestoreError(err, OperationType.GET, path)
  );
}

export async function saveReadingPreferences(
  uid: string,
  prefs: {
    theme: ReadingTheme;
    fontSize: FontSizeScale;
    lineSpacing: LineSpacingScale;
    focusMode: boolean;
  }
): Promise<void> {
  const path = `users/${uid}/preferences/reading`;
  try {
    await setDoc(doc(db, 'users', uid, 'preferences', 'reading'), {
      ownerId: uid,
      theme: prefs.theme,
      fontSize: prefs.fontSize,
      lineSpacing: prefs.lineSpacing,
      focusMode: prefs.focusMode,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createChapter(
  uid: string,
  input: { name: string; description: string; subtopics: string[]; sortOrder: number }
): Promise<string> {
  const id = makeDocId('ch');
  const path = `users/${uid}/chapters/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'chapters', id), {
      ownerId: uid,
      name: clampText(input.name, FIELD_LIMITS.chapterNameMax),
      description: clampText(input.description, FIELD_LIMITS.chapterDescMax),
      subtopics: clampArray(input.subtopics, FIELD_LIMITS.subtopicsMax, FIELD_LIMITS.subtopicMax),
      sortOrder: Math.max(0, Math.min(10000, Math.round(input.sortOrder))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateChapter(
  uid: string,
  chapterId: string,
  input: { name: string; description: string; subtopics: string[]; sortOrder: number }
): Promise<void> {
  const path = `users/${uid}/chapters/${chapterId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'chapters', chapterId), {
      name: clampText(input.name, FIELD_LIMITS.chapterNameMax),
      description: clampText(input.description, FIELD_LIMITS.chapterDescMax),
      subtopics: clampArray(input.subtopics, FIELD_LIMITS.subtopicsMax, FIELD_LIMITS.subtopicMax),
      sortOrder: Math.max(0, Math.min(10000, Math.round(input.sortOrder))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteChapterAndReassign(
  uid: string,
  chapterId: string,
  targetChapterId: string,
  affectedQuestions: Question[],
  affectedSummaries: Summary[]
): Promise<void> {
  const path = `users/${uid}/chapters/${chapterId}`;
  try {
    const batch = writeBatch(db);
    for (const q of affectedQuestions) {
      batch.update(doc(db, 'users', uid, 'questions', q.id), {
        chapterId: targetChapterId,
        subtopic: q.subtopic,
        prompt: q.prompt,
        normalizedText: q.normalizedText,
        options: q.options,
        correctAnswer: q.correctAnswer,
        sourceGroup: q.sourceGroup,
        updatedAt: serverTimestamp(),
      });
    }
    for (const s of affectedSummaries) {
      batch.update(doc(db, 'users', uid, 'summaries', s.id), {
        chapterId: targetChapterId,
        subtopic: s.subtopic,
        title: s.title,
        cleanText: s.cleanText,
        keyPoints: s.keyPoints,
        sourceGroup: s.sourceGroup,
        updatedAt: serverTimestamp(),
      });
    }
    batch.delete(doc(db, 'users', uid, 'chapters', chapterId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveIngestedBatch(
  uid: string,
  questions: IngestedQuestionDraft[],
  summaries: IngestedSummaryDraft[],
  meta?: {
    title?: string;
    chapterId?: string;
    sourceType?: CaptureSourceType;
  }
): Promise<{ savedQuestions: number; savedSummaries: number; captureId: string }> {
  const selectedQuestions = questions.filter((q) => q.include && q.prompt.trim().length > 0);
  const selectedSummaries = summaries.filter((s) => s.include && s.cleanText.trim().length > 0);

  if (selectedQuestions.length === 0 && selectedSummaries.length === 0) {
    return { savedQuestions: 0, savedSummaries: 0, captureId: '' };
  }

  const captureId = makeDocId('cap');
  const firstSourceGroup =
    meta?.title?.trim() ||
    selectedQuestions.find((q) => q.sourceGroup.trim())?.sourceGroup.trim() ||
    selectedSummaries.find((s) => s.sourceGroup.trim())?.sourceGroup.trim() ||
    `دفعة مكتملة (${selectedQuestions.length + selectedSummaries.length})`;
  const safeChapterId = meta?.chapterId && meta.chapterId !== 'all' && meta.chapterId !== 'auto'
    ? sanitizeId(meta.chapterId)
    : '';
  const sourceType: CaptureSourceType = meta?.sourceType || 'paste';

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  ops.push((batch) =>
    batch.set(doc(db, 'users', uid, 'captures', captureId), {
      ownerId: uid,
      title: clampText(firstSourceGroup, FIELD_LIMITS.summaryTitleMax),
      chapterId: safeChapterId,
      questionCount: selectedQuestions.length,
      summaryCount: selectedSummaries.length,
      status: 'done',
      sourceType,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  for (const q of selectedQuestions) {
    const id = makeDocId('q');
    const prompt = clampText(q.prompt, FIELD_LIMITS.questionPromptMax);
    const explanation = q.aiExplanation
      ? clampText(q.aiExplanation, FIELD_LIMITS.aiExplanationMax)
      : '';
    ops.push((batch) =>
      batch.set(doc(db, 'users', uid, 'questions', id), {
        ownerId: uid,
        chapterId: sanitizeId(q.chapterId),
        subtopic: clampText(q.subtopic, FIELD_LIMITS.subtopicMax),
        prompt,
        normalizedText: normalizeArabicText(prompt) || prompt.slice(0, FIELD_LIMITS.questionPromptMax),
        options: clampArray(q.options, FIELD_LIMITS.optionsMax, FIELD_LIMITS.optionMax),
        correctAnswer: clampText(q.correctAnswer, FIELD_LIMITS.correctAnswerMax),
        sourceGroup: clampText(q.sourceGroup, FIELD_LIMITS.sourceGroupMax),
        aiExplanation: explanation,
        bookmarked: false,
        captureId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const s of selectedSummaries) {
    const id = makeDocId('s');
    ops.push((batch) =>
      batch.set(doc(db, 'users', uid, 'summaries', id), {
        ownerId: uid,
        chapterId: sanitizeId(s.chapterId),
        subtopic: clampText(s.subtopic, FIELD_LIMITS.subtopicMax),
        title: clampText(s.title, FIELD_LIMITS.summaryTitleMax) || 'ملخص منظم',
        cleanText: clampText(s.cleanText, FIELD_LIMITS.summaryTextMax),
        keyPoints: clampArray(s.keyPoints, FIELD_LIMITS.keyPointsMax, FIELD_LIMITS.keyPointMax),
        originalText: clampText(s.originalText, FIELD_LIMITS.summaryTextMax),
        sourceGroup: clampText(s.sourceGroup, FIELD_LIMITS.sourceGroupMax),
        bookmarked: false,
        captureId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
        apply(batch);
      }
      await batch.commit();
    }
    return {
      savedQuestions: selectedQuestions.length,
      savedSummaries: selectedSummaries.length,
      captureId,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function toggleQuestionBookmark(
  uid: string,
  questionId: string,
  bookmarked: boolean
): Promise<void> {
  const path = `users/${uid}/questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'questions', questionId), {
      bookmarked,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveQuestionExplanation(
  uid: string,
  questionId: string,
  aiExplanation: string
): Promise<void> {
  const path = `users/${uid}/questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'questions', questionId), {
      aiExplanation: clampText(aiExplanation, FIELD_LIMITS.aiExplanationMax),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateQuestionContent(
  uid: string,
  questionId: string,
  input: {
    chapterId: string;
    subtopic: string;
    prompt: string;
    options: string[];
    correctAnswer: string;
    sourceGroup: string;
  }
): Promise<void> {
  const path = `users/${uid}/questions/${questionId}`;
  const prompt = clampText(input.prompt, FIELD_LIMITS.questionPromptMax);
  try {
    await updateDoc(doc(db, 'users', uid, 'questions', questionId), {
      chapterId: sanitizeId(input.chapterId),
      subtopic: clampText(input.subtopic, FIELD_LIMITS.subtopicMax),
      prompt,
      normalizedText: normalizeArabicText(prompt) || prompt,
      options: clampArray(input.options, FIELD_LIMITS.optionsMax, FIELD_LIMITS.optionMax),
      correctAnswer: clampText(input.correctAnswer, FIELD_LIMITS.correctAnswerMax),
      sourceGroup: clampText(input.sourceGroup, FIELD_LIMITS.sourceGroupMax),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteQuestion(uid: string, questionId: string): Promise<void> {
  const path = `users/${uid}/questions/${questionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'questions', questionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteQuestionsBatch(uid: string, questionIds: string[]): Promise<void> {
  if (questionIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const id of questionIds) {
      batch.delete(doc(db, 'users', uid, 'questions', id));
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/questions`);
  }
}

export async function toggleSummaryBookmark(
  uid: string,
  summaryId: string,
  bookmarked: boolean
): Promise<void> {
  const path = `users/${uid}/summaries/${summaryId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'summaries', summaryId), {
      bookmarked,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSummaryContent(
  uid: string,
  summaryId: string,
  input: {
    chapterId: string;
    subtopic: string;
    title: string;
    cleanText: string;
    keyPoints: string[];
    sourceGroup: string;
  }
): Promise<void> {
  const path = `users/${uid}/summaries/${summaryId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'summaries', summaryId), {
      chapterId: sanitizeId(input.chapterId),
      subtopic: clampText(input.subtopic, FIELD_LIMITS.subtopicMax),
      title: clampText(input.title, FIELD_LIMITS.summaryTitleMax),
      cleanText: clampText(input.cleanText, FIELD_LIMITS.summaryTextMax),
      keyPoints: clampArray(input.keyPoints, FIELD_LIMITS.keyPointsMax, FIELD_LIMITS.keyPointMax),
      sourceGroup: clampText(input.sourceGroup, FIELD_LIMITS.sourceGroupMax),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSummary(uid: string, summaryId: string): Promise<void> {
  const path = `users/${uid}/summaries/${summaryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'summaries', summaryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function toggleQuestionImportant(
  uid: string,
  questionId: string,
  important: boolean
): Promise<void> {
  const path = `users/${uid}/questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'questions', questionId), {
      important,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateQuestionStatus(
  uid: string,
  questionId: string,
  status: QuestionStatus
): Promise<void> {
  const path = `users/${uid}/questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'questions', questionId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function applyVerifiedQuestionsBatch(
  uid: string,
  items: Array<{
    id: string;
    correctAnswer: string;
    professorNote: string;
    standardRef: string;
    aiExplanation?: string;
    important: boolean;
  }>
): Promise<void> {
  if (items.length === 0) return;
  try {
    const CHUNK = 350;
    for (let i = 0; i < items.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of items.slice(i, i + CHUNK)) {
        const patch: Record<string, unknown> = {
          status: 'verified',
          correctAnswer: clampText(item.correctAnswer, FIELD_LIMITS.correctAnswerMax),
          professorNote: clampText(item.professorNote, FIELD_LIMITS.professorNoteMax),
          standardRef: clampText(item.standardRef, FIELD_LIMITS.standardRefMax),
          important: Boolean(item.important),
          updatedAt: serverTimestamp(),
        };
        if (typeof item.aiExplanation === 'string') {
          patch.aiExplanation = clampText(item.aiExplanation, FIELD_LIMITS.aiExplanationMax);
        }
        batch.update(doc(db, 'users', uid, 'questions', item.id), patch);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/questions`);
  }
}

// ─── Source Tasks (المتصفح ومهام القروبات الـ13) ─────────────────────────────
export function subscribeSourceTasks(
  uid: string,
  onData: (tasks: SourceTask[]) => void
): Unsubscribe {
  const path = `users/${uid}/sourceTasks`;
  const q = query(
    collection(db, 'users', uid, 'sourceTasks'),
    where('ownerId', '==', uid),
    orderBy('sortOrder', 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SourceTask, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function createSourceTask(
  uid: string,
  input: { title: string; scope: SourceTaskScope; notes: string; sortOrder: number }
): Promise<string> {
  const id = makeDocId('src');
  const path = `users/${uid}/sourceTasks/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'sourceTasks', id), {
      ownerId: uid,
      title: clampText(input.title, FIELD_LIMITS.taskTitleMax),
      scope: input.scope,
      status: 'pending',
      progress: 0,
      notes: clampText(input.notes, FIELD_LIMITS.taskNotesMax),
      collectedCount: 0,
      sortOrder: Math.max(0, Math.min(1000, Math.round(input.sortOrder))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSourceTaskProgress(
  uid: string,
  taskId: string,
  status: SourceTaskStatus,
  progress: number,
  collectedCount?: number
): Promise<void> {
  const path = `users/${uid}/sourceTasks/${taskId}`;
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));
  const patch: Record<string, unknown> = {
    status,
    progress: clampedProgress,
    updatedAt: serverTimestamp(),
  };
  if (typeof collectedCount === 'number') {
    patch.collectedCount = Math.max(0, Math.min(10000, Math.round(collectedCount)));
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'sourceTasks', taskId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSourceTaskNotes(
  uid: string,
  taskId: string,
  notes: string
): Promise<void> {
  const path = `users/${uid}/sourceTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'sourceTasks', taskId), {
      notes: clampText(notes, FIELD_LIMITS.taskNotesMax),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSourceTask(uid: string, taskId: string): Promise<void> {
  const path = `users/${uid}/sourceTasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'sourceTasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ─── Alerts (نبّهني) ──────────────────────────────────────────────────────────
export function subscribeAlerts(
  uid: string,
  onData: (alerts: AlertNote[]) => void
): Unsubscribe {
  const path = `users/${uid}/alerts`;
  const q = query(
    collection(db, 'users', uid, 'alerts'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AlertNote, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function createAlertNote(
  uid: string,
  input: {
    chapterId: string;
    title: string;
    body: string;
    category: AlertCategory;
    standardRef: string;
    pinned?: boolean;
  }
): Promise<string> {
  const id = makeDocId('alt');
  const path = `users/${uid}/alerts/${id}`;
  const safeChapter = input.chapterId && input.chapterId !== 'all' ? sanitizeId(input.chapterId) : '';
  try {
    await setDoc(doc(db, 'users', uid, 'alerts', id), {
      ownerId: uid,
      chapterId: safeChapter,
      title: clampText(input.title, FIELD_LIMITS.alertTitleMax) || 'تنبيه مهم',
      body: clampText(input.body, FIELD_LIMITS.alertBodyMax),
      category: input.category,
      standardRef: clampText(input.standardRef, FIELD_LIMITS.standardRefMax),
      pinned: Boolean(input.pinned),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleAlertPinned(
  uid: string,
  alertId: string,
  pinned: boolean
): Promise<void> {
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'alerts', alertId), {
      pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAlertNote(uid: string, alertId: string): Promise<void> {
  const path = `users/${uid}/alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'alerts', alertId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ─── Mistakes (الموضَّحات) ────────────────────────────────────────────────────
export function subscribeMistakes(
  uid: string,
  onData: (mistakes: MistakeRecord[]) => void
): Unsubscribe {
  const path = `users/${uid}/mistakes`;
  const q = query(
    collection(db, 'users', uid, 'mistakes'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MistakeRecord, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function createMistakeRecord(
  uid: string,
  input: {
    questionId: string;
    chapterId: string;
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    explanation: string;
    standardRef: string;
  }
): Promise<string> {
  const id = makeDocId('mst');
  const path = `users/${uid}/mistakes/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'mistakes', id), {
      ownerId: uid,
      questionId: input.questionId ? sanitizeId(input.questionId) : '',
      chapterId: input.chapterId && input.chapterId !== 'all' ? sanitizeId(input.chapterId) : '',
      prompt: clampText(input.prompt, FIELD_LIMITS.questionPromptMax),
      userAnswer: clampText(input.userAnswer, FIELD_LIMITS.correctAnswerMax),
      correctAnswer: clampText(input.correctAnswer, FIELD_LIMITS.correctAnswerMax),
      explanation: clampText(input.explanation, FIELD_LIMITS.aiExplanationMax),
      standardRef: clampText(input.standardRef, FIELD_LIMITS.standardRefMax),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function setMistakeStatus(
  uid: string,
  mistakeId: string,
  status: 'open' | 'mastered'
): Promise<void> {
  const path = `users/${uid}/mistakes/${mistakeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'mistakes', mistakeId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteMistakeRecord(uid: string, mistakeId: string): Promise<void> {
  const path = `users/${uid}/mistakes/${mistakeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'mistakes', mistakeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ─── Tutor Messages (محادثة البروفيسور اسألني) ────────────────────────────────
export function subscribeTutorMessages(
  uid: string,
  onData: (messages: TutorMessage[]) => void
): Unsubscribe {
  const path = `users/${uid}/tutorMessages`;
  const q = query(
    collection(db, 'users', uid, 'tutorMessages'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'asc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TutorMessage, 'id'>),
        }))
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function saveTutorMessage(
  uid: string,
  role: 'user' | 'assistant',
  content: string
): Promise<string> {
  const id = makeDocId('msg');
  const path = `users/${uid}/tutorMessages/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'tutorMessages', id), {
      ownerId: uid,
      role,
      content: clampText(content, FIELD_LIMITS.tutorMessageMax),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearTutorMessages(uid: string, messageIds: string[]): Promise<void> {
  if (messageIds.length === 0) return;
  try {
    const CHUNK = 350;
    for (let i = 0; i < messageIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const id of messageIds.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'users', uid, 'tutorMessages', id));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/tutorMessages`);
  }
}
