export interface TelegramMessageChunk {
  index: number;
  text: string;
  date?: string;
}

interface TelegramTextPart {
  type?: string;
  text?: string;
}

interface TelegramExportMessage {
  type?: string;
  date?: string;
  text?: string | Array<string | TelegramTextPart>;
  text_entities?: TelegramTextPart[];
}

function flattenTelegramText(msg: TelegramExportMessage): string {
  if (typeof msg.text === 'string') {
    return msg.text.trim();
  }
  if (Array.isArray(msg.text)) {
    return msg.text
      .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
      .join('')
      .trim();
  }
  if (Array.isArray(msg.text_entities)) {
    return msg.text_entities.map((part) => part?.text ?? '').join('').trim();
  }
  return '';
}

/**
 * يستخرج الرسائل النصية من ملف تصدير تليجرام (JSON) أو ملف نصي عادي (.txt)
 * مع دعم تجميع حتى 125 رسالة في كل دفعة.
 */
export function parseTelegramExportContent(
  fileName: string,
  content: string
): TelegramMessageChunk[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  if (fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as { messages?: TelegramExportMessage[] } | TelegramExportMessage[];
      const rawMessages = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.messages)
        ? parsed.messages
        : [];

      const extracted: TelegramMessageChunk[] = [];
      for (const msg of rawMessages) {
        if (!msg || (msg.type && msg.type !== 'message')) continue;
        const text = flattenTelegramText(msg);
        if (text.length >= 6) {
          extracted.push({
            index: extracted.length + 1,
            text,
            date: typeof msg.date === 'string' ? msg.date : undefined,
          });
        }
      }
      if (extracted.length > 0) return extracted;
    } catch {
      // Fall back to plain text splitting if JSON is malformed
    }
  }

  // Plain text: split by double newlines or Telegram-like separators
  const blocks = trimmed
    .split(/\n\s*\n+|(?:\r?\n){2,}|(?:^|\n)[-─=]{4,}\s*(?:\n|$)/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 6);

  if (blocks.length > 1) {
    return blocks.map((text, idx) => ({ index: idx + 1, text }));
  }

  // Single block split by lines if very long
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6);

  return lines.map((text, idx) => ({ index: idx + 1, text }));
}

export interface StructuredQuestionImport {
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  subtopic: string;
  sourceGroup: string;
}

export interface StructuredTajmiatBundle {
  title: string;
  items: StructuredQuestionImport[];
}

interface RawTajmiatItem {
  question?: unknown;
  prompt?: unknown;
  options?: unknown;
  correctIndex?: unknown;
  correctAnswer?: unknown;
  explanation?: unknown;
  trapNote?: unknown;
  sourceTopic?: unknown;
  subtopic?: unknown;
}

/**
 * يقرأ ملفات JSON الجاهزة للأسئلة (مثل صيغة tajmiat.items في ملزمة رفيق)
 * مباشرة دون الحاجة لإعادة صياغتها بالذكاء الاصطناعي.
 */
export function parseStructuredTajmiatJson(content: string): StructuredTajmiatBundle | null {
  const trimmed = content.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;

  try {
    const parsed = JSON.parse(trimmed) as {
      app?: unknown;
      title?: unknown;
      chatName?: unknown;
      exportedDate?: unknown;
      tajmiat?: { items?: RawTajmiatItem[] };
      items?: RawTajmiatItem[];
    } | RawTajmiatItem[];

    const rawItems: RawTajmiatItem[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.tajmiat?.items)
      ? parsed.tajmiat.items
      : Array.isArray(parsed?.items)
      ? parsed.items
      : [];

    if (rawItems.length === 0) return null;

    const items: StructuredQuestionImport[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const prompt = String(raw.question ?? raw.prompt ?? '').trim();
      if (prompt.length < 4) continue;

      const options = Array.isArray(raw.options)
        ? raw.options.map((o) => String(o ?? '').trim()).filter(Boolean)
        : [];

      let correctAnswer = '';
      if (
        typeof raw.correctIndex === 'number' &&
        Number.isInteger(raw.correctIndex) &&
        raw.correctIndex >= 0 &&
        raw.correctIndex < options.length
      ) {
        correctAnswer = options[raw.correctIndex];
      } else if (typeof raw.correctAnswer === 'string') {
        correctAnswer = raw.correctAnswer.trim();
      }

      const expParts: string[] = [];
      if (typeof raw.explanation === 'string' && raw.explanation.trim()) {
        expParts.push(raw.explanation.trim());
      }
      if (typeof raw.trapNote === 'string' && raw.trapNote.trim()) {
        expParts.push(`تنبيه وملاحظة فخ: ${raw.trapNote.trim()}`);
      }

      const subtopic = String(raw.sourceTopic ?? raw.subtopic ?? '').trim();
      items.push({
        prompt,
        options,
        correctAnswer,
        explanation: expParts.join('\n\n'),
        subtopic,
        sourceGroup: subtopic,
      });
    }

    if (items.length === 0) return null;

    const meta = Array.isArray(parsed) ? null : parsed;
    const rawTitle =
      (meta && typeof meta.chatName === 'string' && meta.chatName.trim()) ||
      (meta && typeof meta.title === 'string' && meta.title.trim()) ||
      (meta && typeof meta.exportedDate === 'string' && meta.exportedDate.trim()
        ? `تجميعات مستوردة (${meta.exportedDate.trim()})`
        : 'ملف تجميعات مستورد (JSON)');

    return { title: rawTitle, items };
  } catch {
    return null;
  }
}

export function chunkTextForAi(
  messages: TelegramMessageChunk[],
  maxBatchCount = 300,
  maxCharsPerCall = 9000
): string[] {
  const limited = messages.slice(0, maxBatchCount);
  const chunks: string[] = [];
  let current = '';

  for (const m of limited) {
    const piece = `[${m.index}] ${m.text}`;
    if (current.length > 0 && current.length + piece.length + 2 > maxCharsPerCall) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
