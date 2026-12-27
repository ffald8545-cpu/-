import type {
  AlertNote,
  Chapter,
  DuplicateGroup,
  GeneratedAlertDraft,
  IngestMode,
  MistakeRecord,
  Question,
  TutorMessage,
  VerifiedQuestionSuggestion,
} from '../types';

export interface IngestResponse {
  questions: Array<{
    prompt: string;
    options: string[];
    correctAnswer: string;
    chapterId: string;
    subtopic: string;
    sourceGroup: string;
    possibleDuplicateOfId: string;
    duplicateReason: string;
  }>;
  summaries: Array<{
    title: string;
    cleanText: string;
    keyPoints: string[];
    originalText: string;
    chapterId: string;
    subtopic: string;
    sourceGroup: string;
  }>;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) {
    throw new Error(data.error || 'تعذّر إتمام الطلب الآن. حاول مرة أخرى.');
  }
  return data;
}

export async function ingestTelegramContent(payload: {
  rawText: string;
  imageDataUrl?: string;
  mode: IngestMode;
  sourceGroup: string;
  preferredChapterId?: string;
  chapters: Chapter[];
  existingQuestions: Question[];
}): Promise<IngestResponse> {
  return postJson<IngestResponse>('/api/ai/ingest', {
    rawText: payload.rawText,
    imageDataUrl: payload.imageDataUrl,
    mode: payload.mode,
    sourceGroup: payload.sourceGroup,
    preferredChapterId: payload.preferredChapterId,
    chapters: payload.chapters.map((c) => ({
      id: c.id,
      name: c.name,
      subtopics: c.subtopics,
    })),
    existingQuestions: payload.existingQuestions.slice(0, 180).map((q) => ({
      id: q.id,
      prompt: q.prompt.slice(0, 400),
    })),
  });
}

export async function explainQuestion(payload: {
  prompt: string;
  options: string[];
  correctAnswer: string;
  chapterName: string;
  subtopic: string;
}): Promise<string> {
  const res = await postJson<{ explanation: string }>('/api/ai/explain', payload);
  return res.explanation;
}

export async function polishSummaryText(payload: {
  title: string;
  text: string;
  style: 'simpler' | 'concise' | 'structured';
  chapterName: string;
}): Promise<{ title: string; cleanText: string; keyPoints: string[] }> {
  return postJson<{ title: string; cleanText: string; keyPoints: string[] }>(
    '/api/ai/polish',
    payload
  );
}

export async function findSemanticDuplicates(
  questions: Question[]
): Promise<DuplicateGroup[]> {
  const res = await postJson<{ groups: DuplicateGroup[] }>('/api/ai/check-duplicates', {
    questions: questions.slice(0, 120).map((q) => ({
      id: q.id,
      prompt: q.prompt.slice(0, 400),
    })),
  });
  return res.groups;
}

export async function verifyQuestionsBatch(payload: {
  questions: Question[];
  chapters: Chapter[];
}): Promise<VerifiedQuestionSuggestion[]> {
  const chapterMap = new Map(payload.chapters.map((c) => [c.id, c.name]));
  const res = await postJson<{ results: VerifiedQuestionSuggestion[] }>('/api/ai/verify-batch', {
    questions: payload.questions.slice(0, 25).map((q) => ({
      id: q.id,
      prompt: q.prompt.slice(0, 600),
      options: q.options.slice(0, 8),
      correctAnswer: q.correctAnswer.slice(0, 300),
      chapterName: chapterMap.get(q.chapterId) || '',
    })),
  });
  return res.results;
}

export async function askProfessorChat(payload: {
  message: string;
  history: TutorMessage[];
  importantItems: Question[];
  openMistakes: MistakeRecord[];
  alerts: AlertNote[];
  chapters: Chapter[];
  questionCount: number;
  summaryCount: number;
}): Promise<string> {
  const chapterMap = new Map(payload.chapters.map((c) => [c.id, c.name]));
  const res = await postJson<{ reply: string }>('/api/ai/tutor-chat', {
    message: payload.message,
    history: payload.history.slice(-10).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 1500),
    })),
    context: {
      questionCount: payload.questionCount,
      summaryCount: payload.summaryCount,
      importantItems: payload.importantItems.slice(0, 10).map((q) => ({
        prompt: q.prompt.slice(0, 220),
        chapterName: chapterMap.get(q.chapterId) || '',
      })),
      openMistakes: payload.openMistakes.slice(0, 8).map((m) => ({
        prompt: m.prompt.slice(0, 220),
        correctAnswer: m.correctAnswer.slice(0, 120),
      })),
      recentAlerts: payload.alerts.slice(0, 6).map((a) => a.title.slice(0, 120)),
    },
  });
  return res.reply;
}

export async function generateSmartAlerts(payload: {
  chapterId?: string;
  chapterName: string;
  topicHint?: string;
  questions: Question[];
  openMistakes: MistakeRecord[];
  chapters: Chapter[];
}): Promise<GeneratedAlertDraft[]> {
  const res = await postJson<{ alerts: GeneratedAlertDraft[] }>('/api/ai/generate-alerts', {
    chapterId: payload.chapterId || '',
    chapterName: payload.chapterName,
    topicHint: payload.topicHint || '',
    chapters: payload.chapters.map((c) => ({ id: c.id, name: c.name })),
    sampleQuestions: payload.questions.slice(0, 18).map((q) => ({
      prompt: q.prompt.slice(0, 240),
      correctAnswer: q.correctAnswer.slice(0, 120),
    })),
    openMistakes: payload.openMistakes.slice(0, 10).map((m) => ({
      prompt: m.prompt.slice(0, 240),
      userAnswer: m.userAnswer.slice(0, 120),
      correctAnswer: m.correctAnswer.slice(0, 120),
    })),
  });
  return res.alerts;
}

export async function getQuizFeedback(payload: {
  prompt: string;
  options: string[];
  correctAnswer: string;
  userAnswer: string;
  isCorrect: boolean;
  chapterName: string;
}): Promise<{ feedback: string; lessonSummary: string; standardRef: string }> {
  return postJson<{ feedback: string; lessonSummary: string; standardRef: string }>(
    '/api/ai/quiz-feedback',
    payload
  );
}
