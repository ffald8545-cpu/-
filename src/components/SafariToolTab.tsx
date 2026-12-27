import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FileUp,
  Globe,
  Images,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  CaptureSourceType,
  Chapter,
  IngestedQuestionDraft,
  IngestedSummaryDraft,
  Question,
} from '../types';
import { ingestTelegramContent } from '../lib/ai';
import {
  chunkTextForAi,
  parseStructuredTajmiatJson,
  parseTelegramExportContent,
} from '../lib/telegramExport';
import { computeTokenSimilarity, normalizeArabicText } from '../lib/validation';

/**
 * كود جاهز لإجراء «تشغيل JavaScript على إدخال الاختصار» في تطبيق الاختصارات (Apple Shortcuts)
 * يعمل مباشرة من سهم المشاركة في سفاري (↑)، يلتقط حتى 300 رسالة ظاهرة دون تكرار،
 * وينهي بـ completion(...) كما يشترط نظام iOS تماماً.
 */
const APPLE_SHORTCUT_JS = `(async function () {
  var MAX_ITEMS = 300;
  var MAX_SCROLLS = 22;
  var seen = Object.create(null);
  var items = [];

  function cleanText(s) {
    return String(s || '')
      .replace(/\\u00a0/g, ' ')
      .replace(/[ \\t]+/g, ' ')
      .replace(/\\n{3,}/g, '\\n\\n')
      .trim();
  }

  function getTitle() {
    var el = document.querySelector('.chat-info .peer-title, .ChatInfo .fullName, .top .peer-title, header h3, h3');
    var t = el ? cleanText(el.innerText || el.textContent) : '';
    return t || 'قناة تليجرام';
  }

  function getScroller() {
    return document.querySelector('.bubbles .scrollable-y, .bubbles-inner, .MessageList, .messages-layout .scrollable, .scrollable-y')
      || document.scrollingElement
      || document.documentElement;
  }

  function collect() {
    var added = 0;
    var nodes = document.querySelectorAll('.message .text-content, .bubble-content .message, .text-content, .message-content .text, .translatable-message, .poll-question, .poll-answer-text');
    for (var i = 0; i < nodes.length; i++) {
      if (items.length >= MAX_ITEMS) break;
      var t = cleanText(nodes[i].innerText || nodes[i].textContent);
      if (t.length < 8) continue;
      if (seen[t]) continue;
      seen[t] = true;
      items.push(t);
      added++;
    }
    return added;
  }

  function finish(text) {
    if (typeof completion === 'function') {
      completion(text);
    }
  }

  try {
    var scroller = getScroller();
    var idleRounds = 0;
    for (var r = 0; r < MAX_SCROLLS; r++) {
      var added = collect();
      if (items.length >= MAX_ITEMS) break;
      if (added === 0) {
        idleRounds++;
        if (idleRounds >= 4) break;
      } else {
        idleRounds = 0;
      }
      if (scroller && typeof scroller.scrollTop === 'number') {
        var step = Math.max(400, (scroller.clientHeight || 700) * 0.9);
        scroller.scrollTop = Math.max(0, scroller.scrollTop - step);
      }
      await new Promise(function (res) { setTimeout(res, 450); });
    }
    collect();
    var title = getTitle();
    if (items.length === 0) {
      finish('لم يتم العثور على رسائل نصية ظاهرة في هذه الصفحة.');
      return;
    }
    var lines = [title, 'عدد العناصر الملتقطة: ' + items.length, ''];
    for (var k = 0; k < items.length; k++) {
      lines.push((k + 1) + '. ' + items[k]);
      lines.push('');
    }
    finish(lines.join('\\n').trim());
  } catch (err) {
    finish('حدث خطأ أثناء الالتقاط: ' + String(err && err.message ? err.message : err));
  }
})();`;

interface SafariToolTabProps {
  chapters: Chapter[];
  activeChapterId: string;
  existingQuestions: Question[];
  prefillTitle?: string;
  prefillQuestionsOnly?: boolean;
  onSaveAndOpenDone: (
    questions: IngestedQuestionDraft[],
    summaries: IngestedSummaryDraft[],
    meta: { title: string; chapterId: string; sourceType: CaptureSourceType }
  ) => Promise<void>;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

interface ImageQueueItem {
  id: string;
  name: string;
  dataUrl: string;
}

async function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّرت قراءة الصورة.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const img = new Image();
      img.onerror = () => resolve(result);
      img.onload = () => {
        const maxSide = 1600;
        let { width, height } = img;
        if (width <= maxSide && height <= maxSide && file.size <= 1_800_000) {
          resolve(result);
          return;
        }
        const scale = Math.min(1, maxSide / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export function SafariToolTab({
  chapters,
  activeChapterId,
  existingQuestions,
  prefillTitle = '',
  prefillQuestionsOnly = false,
  onSaveAndOpenDone,
  onNotify,
}: SafariToolTabProps) {
  const [targetChapterId, setTargetChapterId] = useState<string>(
    activeChapterId !== 'all' ? activeChapterId : 'auto'
  );
  const [treatTextsAsQuestions, setTreatTextsAsQuestions] = useState(
    prefillQuestionsOnly ? true : true
  );
  const [batchTitle, setBatchTitle] = useState(prefillTitle);
  const [rawText, setRawText] = useState('');
  const [images, setImages] = useState<ImageQueueItem[]>([]);
  const [loadedFromExport, setLoadedFromExport] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (prefillTitle) setBatchTitle(prefillTitle);
    if (prefillQuestionsOnly) setTreatTextsAsQuestions(true);
  }, [prefillTitle, prefillQuestionsOnly]);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  // Optional simple embeddable study links
  const [studyUrl, setStudyUrl] = useState('https://dorar.net/');
  const [showStudyFrame, setShowStudyFrame] = useState(false);

  const imagesInputRef = useRef<HTMLInputElement | null>(null);
  const exportInputRef = useRef<HTMLInputElement | null>(null);

  const handleCopyShortcut = async () => {
    try {
      await navigator.clipboard.writeText(APPLE_SHORTCUT_JS);
      setCopiedCode(true);
      onNotify('تم نسخ كود تطبيق الاختصارات — الصقه في إجراء «تشغيل JavaScript».');
      window.setTimeout(() => setCopiedCode(false), 2800);
    } catch {
      onNotify('تعذّر النسخ التلقائي. انسخ الكود يدوياً من المربع.', 'error');
    }
  };

  const handlePickImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    setError('');
    setProgress(`جارٍ تجهيز ${files.length} صورة...`);
    try {
      const next: ImageQueueItem[] = [];
      for (const file of files.slice(0, 60)) {
        const dataUrl = await compressImage(file);
        next.push({ id: `img-${Date.now()}-${Math.random()}`, name: file.name, dataUrl });
      }
      setImages((prev) => [...prev, ...next].slice(0, 60));
      onNotify(`تمت إضافة ${next.length} صورة وجاهزة للتحليل.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تجهيز الصور.');
    } finally {
      setProgress('');
      if (imagesInputRef.current) imagesInputRef.current.value = '';
    }
  };

  const handleExportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const structured = parseStructuredTajmiatJson(text);
      if (structured) {
        setRawText(text);
        setLoadedFromExport(true);
        if (!batchTitle.trim()) {
          setBatchTitle(file.name.replace(/\.json$/i, '') || structured.title);
        }
        onNotify(
          `تم التعرف على ملف تجميعات جاهز (${structured.items.length} سؤالاً بشروحها) — اضغط «ابدأ الجمع والحفظ في تمت» للاستيراد الفوري.`
        );
        return;
      }

      const msgs = parseTelegramExportContent(file.name, text);
      if (msgs.length === 0) {
        setError('لم يتم العثور على رسائل داخل الملف.');
        return;
      }
      setRawText(msgs.map((m) => `${m.index}. ${m.text}`).join('\n\n'));
      setLoadedFromExport(true);
      if (!batchTitle.trim()) {
        setBatchTitle(file.name.replace(/\.(json|txt)$/i, ''));
      }
      onNotify(`تمت قراءة ${msgs.length} رسالة من الملف.`);
    } catch {
      setError('تعذّرت قراءة الملف.');
    } finally {
      if (exportInputRef.current) exportInputRef.current.value = '';
    }
  };

  const runOrganization = async (
    textInput: string,
    imageQueue: ImageQueueItem[],
    sourceType: CaptureSourceType
  ) => {
    const trimmedText = textInput.trim();
    if (!trimmedText && imageQueue.length === 0) {
      setError('الصق ما التقطه الاختصار أو اختر دفعة صور أو ملف تصدير أولاً.');
      return;
    }

    setBusy(true);
    setError('');

    const preferredChapterId = targetChapterId !== 'auto' ? targetChapterId : undefined;
    const mode = treatTextsAsQuestions ? 'all_as_questions' : 'auto';
    const inferredTitle =
      batchTitle.trim() ||
      (trimmedText.split('\n')[0] || '').trim().slice(0, 80) ||
      (imageQueue.length > 0 ? `دفعة صور (${imageQueue.length} لقطة)` : 'التقاط من تليجرام');

    const collectedQ: IngestedQuestionDraft[] = [];
    const collectedS: IngestedSummaryDraft[] = [];
    const knownNorms = new Set(existingQuestions.map((q) => q.normalizedText));

    const pushResponse = (
      res: Awaited<ReturnType<typeof ingestTelegramContent>>,
      fallbackOriginal: string
    ) => {
      for (const q of res.questions) {
        const norm = normalizeArabicText(q.prompt);
        const dupInBatch = collectedQ.some(
          (x) =>
            normalizeArabicText(x.prompt) === norm ||
            computeTokenSimilarity(normalizeArabicText(x.prompt), norm) >= 0.88
        );
        const dupInDb =
          knownNorms.has(norm) ||
          existingQuestions.some(
            (ex) => computeTokenSimilarity(ex.normalizedText, norm) >= 0.88
          );

        collectedQ.push({
          tempId: `sq-${Date.now()}-${collectedQ.length}`,
          include: !dupInBatch && !dupInDb,
          prompt: q.prompt,
          options: q.options,
          correctAnswer: q.correctAnswer,
          chapterId: preferredChapterId || q.chapterId,
          subtopic: q.subtopic,
          sourceGroup: inferredTitle.slice(0, 120),
          possibleDuplicateOfId: dupInBatch || dupInDb ? 'dup' : q.possibleDuplicateOfId,
          duplicateReason: dupInBatch || dupInDb ? 'مكرر' : q.duplicateReason,
          exactDuplicate: dupInBatch || dupInDb,
        });
      }
      for (const s of res.summaries) {
        collectedS.push({
          tempId: `ss-${Date.now()}-${collectedS.length}`,
          include: true,
          title: s.title,
          cleanText: s.cleanText,
          keyPoints: s.keyPoints,
          originalText: s.originalText || fallbackOriginal.slice(0, 6000),
          chapterId: preferredChapterId || s.chapterId,
          subtopic: s.subtopic,
          sourceGroup: inferredTitle.slice(0, 120),
        });
      }
    };

    try {
      // 0) Direct fast-path import for structured JSON files (e.g. tajmiat.items / ملزمة رفيق)
      const structured = trimmedText ? parseStructuredTajmiatJson(trimmedText) : null;
      if (structured && imageQueue.length === 0) {
        const defaultChapterId =
          preferredChapterId || chapters[0]?.id || 'quran';
        let skippedDuplicates = 0;

        for (const item of structured.items) {
          const norm = normalizeArabicText(item.prompt);
          const dupInBatch = collectedQ.some(
            (x) =>
              normalizeArabicText(x.prompt) === norm ||
              computeTokenSimilarity(normalizeArabicText(x.prompt), norm) >= 0.88
          );
          const dupInDb =
            knownNorms.has(norm) ||
            existingQuestions.some(
              (ex) => computeTokenSimilarity(ex.normalizedText, norm) >= 0.88
            );
          if (dupInBatch || dupInDb) {
            skippedDuplicates += 1;
            continue;
          }
          collectedQ.push({
            tempId: `jq-${Date.now()}-${collectedQ.length}`,
            include: true,
            prompt: item.prompt,
            options: item.options,
            correctAnswer: item.correctAnswer,
            aiExplanation: item.explanation,
            chapterId: defaultChapterId,
            subtopic: item.subtopic,
            sourceGroup: (batchTitle.trim() || item.sourceGroup || structured.title).slice(0, 120),
            possibleDuplicateOfId: '',
            duplicateReason: '',
            exactDuplicate: false,
          });
        }

        if (collectedQ.length === 0) {
          setError('جميع الأسئلة داخل هذا الملف موجودة مسبقاً في مكتبتك.');
          return;
        }

        setProgress(
          `جارٍ حفظ ${collectedQ.length} سؤالاً مباشرة في «تمت»${skippedDuplicates > 0 ? ` (مع تخطي ${skippedDuplicates} مكرر)` : ''}...`
        );
        await onSaveAndOpenDone(collectedQ, [], {
          title: batchTitle.trim() || structured.title,
          chapterId: preferredChapterId || '',
          sourceType: 'export',
        });

        setRawText('');
        setImages([]);
        setLoadedFromExport(false);
        setBatchTitle('');
        return;
      }

      const textChunks = trimmedText
        ? chunkTextForAi(parseTelegramExportContent('shortcut.txt', trimmedText), 300, 9000)
        : [];
      const totalCalls = textChunks.length + imageQueue.length;
      let doneCalls = 0;

      for (const chunk of textChunks) {
        doneCalls += 1;
        setProgress(`جارٍ فرز وتحويل النصوص (الدفعة ${doneCalls} من ${totalCalls})...`);
        const res = await ingestTelegramContent({
          rawText: chunk,
          mode,
          sourceGroup: inferredTitle.slice(0, 120),
          preferredChapterId,
          chapters,
          existingQuestions,
        });
        pushResponse(res, chunk);
      }

      for (const img of imageQueue) {
        doneCalls += 1;
        setProgress(`جارٍ قراءة وتحليل الصورة ${doneCalls - textChunks.length} من ${imageQueue.length}...`);
        const res = await ingestTelegramContent({
          rawText: 'اقرأ كل ما في هذه الصورة من أسئلة أو نصوص أو شروح أو درجات أو معلومات وحوّلها لعناصر مرتبة للمذاكرة.',
          imageDataUrl: img.dataUrl,
          mode,
          sourceGroup: inferredTitle.slice(0, 120),
          preferredChapterId,
          chapters,
          existingQuestions,
        });
        pushResponse(res, img.name);
      }

      if (collectedQ.filter((q) => q.include).length === 0 && collectedS.length === 0) {
        setError('جميع العناصر إما فارغة أو مكررة وموجودة مسبقاً في مكتبتك.');
        return;
      }

      setProgress('جارٍ الحفظ في خانة «تمت»...');
      await onSaveAndOpenDone(collectedQ, collectedS, {
        title: inferredTitle,
        chapterId: preferredChapterId || '',
        sourceType,
      });

      setRawText('');
      setImages([]);
      setLoadedFromExport(false);
      setBatchTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إتمام الجمع والحفظ.');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  const handleReceiveFromClipboard = async () => {
    setError('');
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setError('الحافظة فارغة. شغّل اختصار سفاري داخل تليجرام ويب أولاً.');
        return;
      }
      setRawText(clip);
      await runOrganization(clip, [], 'shortcut');
    } catch {
      setError('لم يسمح المتصفح بقراءة الحافظة تلقائياً. الصق النص داخل المربع بالأسفل واضغط «ابدأ الجمع والحفظ في تمت».');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="font-display text-3xl font-bold">أداة سفاري والالتقاط من تليجرام</h1>
        <p className="text-sm leading-relaxed max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
          مخصصة للعمل مع تليجرام ويب داخل سفاري آيفون (مثل قنوات الرخصة المهنية والتجميعات): التقط أكثر من 150 سؤالاً ونصاً وشرحاً أو ارفع دفعة لقطات شاشة، وستجدها محفوظة فوراً في خانة «تمت».
        </p>
      </div>

      {/* Section 1: Real Safari Bookmarklet Shortcut */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-bold">
              1. كود تطبيق الاختصارات (من سهم المشاركة في سفاري ↑)
            </h2>
            <p className="text-xs leading-relaxed max-w-xl" style={{ color: 'var(--text-secondary)' }}>
              مُعدّ ومفحوص خالٍ من الأخطاء ليحل محل الخطأ السابق (<span dir="ltr">hashText SyntaxError</span>) ويعمل داخل إجراء «تشغيل JavaScript على إدخال الاختصار» في آيفون: يجمع حتى 300 رسالة نصية ظاهرة بدون تكرار ويعيدها لك جاهزة للحافظة أو لملف.
            </p>
          </div>
          <a
            href="https://web.telegram.org/k/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Send className="w-3.5 h-3.5" />
            فتح تليجرام ويب
          </a>
        </div>

        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs leading-relaxed">
          <li className="rounded-xl p-4" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <strong className="block mb-1">1 · استلام من صفحة المشاركة</strong>
            في تطبيق «الاختصارات» فعّل استقبال «صفحات ويب سفاري» من صفحة المشاركة.
          </li>
          <li className="rounded-xl p-4" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <strong className="block mb-1">2 · تشغيل JavaScript</strong>
            أضف إجراء «تشغيل JavaScript على إدخال الاختصار» وامسح القديم ثم الصق الكود الجديد بالأسفل.
          </li>
          <li className="rounded-xl p-4" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            <strong className="block mb-1">3 · نسخ النتيجة إلى الحافظة</strong>
            أضف «نسخ نتيجة JavaScript إلى الحافظة»، ثم بعد تشغيله من سهم ↑ اضغط «استلام من الحافظة» هنا.
          </li>
        </ol>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopyShortcut}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copiedCode ? 'تم نسخ كود الاختصار' : 'نسخ كود الاختصارات الجاهز'}
          </button>

          <button
            type="button"
            onClick={handleReceiveFromClipboard}
            disabled={busy}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold border cursor-pointer disabled:opacity-60"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
            }}
          >
            <ClipboardPaste className="w-4 h-4" />
            استلام من الحافظة وتنظيمها في «تمت»
          </button>
        </div>

        <details className="text-xs">
          <summary className="cursor-pointer select-none" style={{ color: 'var(--text-muted)' }}>
            عرض كود الاختصار للنسخ اليدوي
          </summary>
          <textarea
            readOnly
            rows={7}
            dir="ltr"
            value={APPLE_SHORTCUT_JS}
            className="mt-2 w-full px-3 py-2 rounded-xl border text-[11px] font-mono select-all"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          />
        </details>
      </section>

      {/* Section 2: Multi-Image Screenshot OCR + Paste / Export -> Saves straight to تمت */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold">
            2. رفع دفعة لقطات شاشة أو لصق رسائل القناة
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            ممتازة للقنوات التي تنشر صوراً وشروحاً (مثل «طريقة التصحيح» ولقطات الأسئلة). تُحفظ كل الدفعة تلقائياً في خانة «تمت».
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium">اسم الدفعة / القناة (اختياري)</label>
            <input
              type="text"
              value={batchTitle}
              onChange={(e) => setBatchTitle(e.target.value)}
              maxLength={120}
              placeholder="مثال: الغد || للتربية الإسلامية ٢"
              className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-medium">الباب الديني</label>
            <select
              value={targetChapterId}
              onChange={(e) => setTargetChapterId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl text-sm border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="auto">تصنيف تلقائي بين أبواب الدين</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  تثبيت في: {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={treatTextsAsQuestions}
            onChange={(e) => setTreatTextsAsQuestions(e.target.checked)}
            className="w-4 h-4 accent-[#146c5b]"
          />
          <span>اعتبار النصوص والشروح والمعلومات المصوّرة كأسئلة مراجعة أيضاً</span>
        </label>

        {/* Action pickers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => imagesInputRef.current?.click()}
            className="py-4 px-4 rounded-xl border border-dashed flex items-center justify-center gap-2 text-sm font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Images className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            اختيار دفعة صور من الألبوم ({images.length})
          </button>
          <input
            ref={imagesInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handlePickImages}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => exportInputRef.current?.click()}
            className="py-4 px-4 rounded-xl border border-dashed flex items-center justify-center gap-2 text-sm font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <FileUp className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            رفع ملف تصدير تليجرام (JSON / TXT)
          </button>
          <input
            ref={exportInputRef}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            onChange={handleExportFile}
            className="hidden"
          />
        </div>

        {/* Thumbnails queue */}
        {images.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {images.length} صورة جاهزة للاستخراج والتحويل
              </span>
              <button
                type="button"
                onClick={() => setImages([])}
                className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                style={{ color: 'var(--danger)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                مسح الصور
              </button>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
              {images.map((img) => (
                <div key={img.id} className="relative group aspect-square rounded-lg overflow-hidden border" style={{ borderColor: 'var(--border-hairline)' }}>
                  <img src={img.dataUrl} alt={img.name} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((item) => item.id !== img.id))}
                    className="absolute top-1 left-1 p-1 rounded-md bg-black/65 text-white cursor-pointer"
                    aria-label="إزالة الصورة"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <textarea
          rows={6}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder="أو الصق هنا نص الرسائل والأسئلة والشروح (يدعم أكثر من 150 رسالة)..."
          className="w-full px-4 py-3 rounded-xl text-sm border leading-relaxed"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        />

        {progress && (
          <div
            className="rounded-xl p-3.5 text-xs flex items-center gap-2 font-medium"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{progress}</span>
          </div>
        )}

        {error && (
          <p
            className="text-xs px-4 py-3 rounded-xl"
            style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
          >
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={() =>
            runOrganization(
              rawText,
              images,
              loadedFromExport
                ? 'export'
                : images.length > 0 && !rawText.trim()
                ? 'images'
                : 'paste'
            )
          }
          disabled={busy || (!rawText.trim() && images.length === 0)}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-55"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {busy ? 'جارٍ الجمع والحفظ...' : 'ابدأ الجمع والحفظ في «تمت»'}
        </button>
      </section>

      {/* Optional study site quick viewer */}
      <section className="surface-card rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Globe className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            فتح مرجع أو موقع دراسي
          </div>
          <button
            type="button"
            onClick={() => setShowStudyFrame((v) => !v)}
            className="text-xs font-medium cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            {showStudyFrame ? 'إخفاء العرض' : 'إظهار العرض'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            dir="ltr"
            value={studyUrl}
            onChange={(e) => setStudyUrl(e.target.value)}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg text-xs border text-left"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            onClick={() => setShowStudyFrame(true)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium border cursor-pointer"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
          >
            عرض هنا
          </button>
          <a
            href={/^https?:\/\//i.test(studyUrl) ? studyUrl : `https://${studyUrl}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            تبويب خارجي
          </a>
        </div>

        {showStudyFrame && (
          <iframe
            src={/^https?:\/\//i.test(studyUrl) ? studyUrl : `https://${studyUrl}`}
            title="مرجع دراسي"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            className="w-full rounded-xl border bg-white"
            style={{ height: '52vh', borderColor: 'var(--border-hairline)' }}
          />
        )}
      </section>
    </div>
  );
}
