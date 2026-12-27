import type { Chapter, Question, Summary } from '../types';

export const EXPORT_BATCH_SIZE = 150;

const ARABIC_OPTION_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];

export interface QuestionExportOptions {
  includeAnswers: boolean;
  includeExplanations: boolean;
  includeChapterHeaders: boolean;
  includeSource: boolean;
  startNumber?: number;
}

function cleanInlineText(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/__+/g, '')
    .replace(/\|/g, ' - ')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanParagraphText(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/__+/g, '')
    .replace(/^\s*#+\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * ينسّق الأسئلة كأنها مكتوبة نصاً بيد مرتّبة (بدون جداول أو رموز ماركداون)
 * مناسبة للنسخ إلى الحافظة أو Word أو الملاحظات أو الطباعة المباشرة.
 */
export function formatQuestionsAsPlainText(
  questions: Question[],
  chapters: Chapter[],
  title: string,
  options: QuestionExportOptions
): string {
  if (questions.length === 0) return '';

  const chapterMap = new Map<string, Chapter>();
  for (const ch of chapters) chapterMap.set(ch.id, ch);

  const lines: string[] = [];
  lines.push(title.trim());
  lines.push(`عدد الأسئلة: ${questions.length}`);
  lines.push('');

  const startNum = options.startNumber ?? 1;

  if (options.includeChapterHeaders) {
    const grouped = new Map<string, Question[]>();
    for (const q of questions) {
      const chName = chapterMap.get(q.chapterId)?.name || 'باب عام';
      const arr = grouped.get(chName) || [];
      arr.push(q);
      grouped.set(chName, arr);
    }

    let counter = startNum;
    for (const [chapterName, items] of grouped.entries()) {
      lines.push(`أولاً — ${chapterName}`);
      lines.push('────────────────────');
      lines.push('');

      for (const q of items) {
        appendSingleQuestion(lines, q, counter++, chapterMap, options, false);
      }
      lines.push('');
    }
  } else {
    let counter = startNum;
    for (const q of questions) {
      appendSingleQuestion(lines, q, counter++, chapterMap, options, true);
    }
  }

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function appendSingleQuestion(
  lines: string[],
  q: Question,
  num: number,
  chapterMap: Map<string, Chapter>,
  options: QuestionExportOptions,
  showChapterInline: boolean
) {
  const prompt = cleanInlineText(q.prompt);
  lines.push(`${num}. ${prompt}`);

  if (showChapterInline) {
    const meta: string[] = [];
    const chName = chapterMap.get(q.chapterId)?.name;
    if (chName) meta.push(chName);
    if (q.subtopic) meta.push(q.subtopic);
    if (options.includeSource && q.sourceGroup) meta.push(q.sourceGroup);
    if (meta.length > 0) {
      lines.push(`(${meta.join(' — ')})`);
    }
  } else if (q.subtopic || (options.includeSource && q.sourceGroup)) {
    const meta: string[] = [];
    if (q.subtopic) meta.push(q.subtopic);
    if (options.includeSource && q.sourceGroup) meta.push(q.sourceGroup);
    lines.push(`(${meta.join(' — ')})`);
  }

  if (q.options.length > 0) {
    q.options.forEach((opt, idx) => {
      const letter = ARABIC_OPTION_LETTERS[idx] || String(idx + 1);
      lines.push(`${letter}) ${cleanInlineText(opt)}`);
    });
  }

  if (options.includeAnswers && q.correctAnswer.trim()) {
    lines.push(`الإجابة الصحيحة: ${cleanInlineText(q.correctAnswer)}`);
  }

  if (options.includeExplanations && q.aiExplanation.trim()) {
    lines.push(`الشرح: ${cleanParagraphText(q.aiExplanation)}`);
  }

  lines.push('');
}

/**
 * ينسّق ملخصات القروبات المتبعثرة كنص عربي سلس ومرتب وجاهز للطباعة أو المشاركة.
 */
export function formatSummariesAsPlainText(
  summaries: Summary[],
  chapters: Chapter[],
  title: string,
  includeSource: boolean
): string {
  if (summaries.length === 0) return '';

  const chapterMap = new Map<string, Chapter>();
  for (const ch of chapters) chapterMap.set(ch.id, ch);

  const lines: string[] = [];
  lines.push(title.trim());
  lines.push(`عدد الملخصات: ${summaries.length}`);
  lines.push('');

  summaries.forEach((s, idx) => {
    const chName = chapterMap.get(s.chapterId)?.name || 'باب عام';
    lines.push(`${idx + 1}. ${cleanInlineText(s.title)}`);
    const meta: string[] = [chName];
    if (s.subtopic) meta.push(s.subtopic);
    if (includeSource && s.sourceGroup) meta.push(s.sourceGroup);
    lines.push(`(${meta.join(' — ')})`);
    lines.push('');
    lines.push(cleanParagraphText(s.cleanText));

    if (s.keyPoints.length > 0) {
      lines.push('');
      lines.push('أبرز النقاط:');
      s.keyPoints.forEach((pt) => {
        lines.push(`- ${cleanInlineText(pt)}`);
      });
    }
    lines.push('');
    lines.push('────────────────────');
    lines.push('');
  });

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function downloadPlainTextFile(fileName: string, content: string): void {
  const safeName = fileName.replace(/[\\/:*?"<>|]/g, '-').trim() || 'murattab-export.txt';
  const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName.endsWith('.txt') ? safeName : `${safeName}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
