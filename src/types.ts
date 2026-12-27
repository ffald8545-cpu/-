export type ReadingTheme = 'light' | 'sepia' | 'dark';
export type FontSizeScale = 'sm' | 'md' | 'lg' | 'xl';
export type LineSpacingScale = 'normal' | 'relaxed' | 'loose';
export type ActiveTab = 'random' | 'verified' | 'browser' | 'ask' | 'settings';
export type AskSubTab = 'chat' | 'alerts' | 'quiz';
export type QuestionStatus = 'raw' | 'verified';
export type IngestMode = 'all_as_questions' | 'auto' | 'questions' | 'summary';
export type CaptureSourceType = 'shortcut' | 'paste' | 'images' | 'export';
export type SourceTaskScope = 'all' | 'questions_only';
export type SourceTaskStatus = 'pending' | 'in_progress' | 'done';
export type AlertCategory = 'warning' | 'similar' | 'qiyas_diff' | 'memory_link';

export interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
  blocksEmbed?: boolean;
}

export interface CaptureRecord {
  id: string;
  ownerId: string;
  title: string;
  chapterId: string;
  questionCount: number;
  summaryCount: number;
  status: 'done';
  sourceType: CaptureSourceType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SourceTask {
  id: string;
  ownerId: string;
  title: string;
  scope: SourceTaskScope;
  status: SourceTaskStatus;
  progress: number;
  notes: string;
  collectedCount: number;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlertNote {
  id: string;
  ownerId: string;
  chapterId: string;
  title: string;
  body: string;
  category: AlertCategory;
  standardRef: string;
  pinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MistakeRecord {
  id: string;
  ownerId: string;
  questionId: string;
  chapterId: string;
  prompt: string;
  userAnswer: string;
  correctAnswer: string;
  explanation: string;
  standardRef: string;
  status: 'open' | 'mastered';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TutorMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: unknown;
}

export interface Chapter {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  subtopics: string[];
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Question {
  id: string;
  ownerId: string;
  chapterId: string;
  subtopic: string;
  prompt: string;
  normalizedText: string;
  options: string[];
  correctAnswer: string;
  sourceGroup: string;
  aiExplanation: string;
  bookmarked: boolean;
  captureId?: string;
  status?: QuestionStatus;
  important?: boolean;
  standardRef?: string;
  professorNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Summary {
  id: string;
  ownerId: string;
  chapterId: string;
  subtopic: string;
  title: string;
  cleanText: string;
  keyPoints: string[];
  originalText: string;
  sourceGroup: string;
  bookmarked: boolean;
  captureId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReadingPreferences {
  ownerId: string;
  theme: ReadingTheme;
  fontSize: FontSizeScale;
  lineSpacing: LineSpacingScale;
  focusMode: boolean;
  updatedAt?: unknown;
}

export interface IngestedQuestionDraft {
  tempId: string;
  include: boolean;
  prompt: string;
  options: string[];
  correctAnswer: string;
  aiExplanation?: string;
  chapterId: string;
  subtopic: string;
  sourceGroup: string;
  possibleDuplicateOfId: string;
  duplicateReason: string;
  exactDuplicate: boolean;
}

export interface IngestedSummaryDraft {
  tempId: string;
  include: boolean;
  title: string;
  cleanText: string;
  keyPoints: string[];
  originalText: string;
  chapterId: string;
  subtopic: string;
  sourceGroup: string;
}

export interface DuplicateGroup {
  keepId: string;
  duplicateIds: string[];
  reason: string;
}

export interface VerifiedQuestionSuggestion {
  id: string;
  approved: boolean;
  suggestedAnswer: string;
  standardRef: string;
  professorNote: string;
  qiyasCaveat: string;
  isImportant: boolean;
}

export interface GeneratedAlertDraft {
  title: string;
  body: string;
  category: AlertCategory;
  chapterId: string;
  standardRef: string;
}
