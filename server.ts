import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MODEL_NAME = 'gemini-helium';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const app = express();
app.use(express.json({ limit: '12mb' }));

interface ChapterInput {
  id: string;
  name: string;
  subtopics?: string[];
}

interface ExistingQuestionInput {
  id: string;
  prompt: string;
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function clampStringArray(value: unknown, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const cleaned = item.trim().slice(0, maxItemLen);
      if (cleaned) result.push(cleaned);
    }
    if (result.length >= maxItems) break;
  }
  return result;
}

function parseDataUrlImage(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return null;
  const rawMime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType: rawMime, data: match[2] };
}

function extractAiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message: 'تعذّر الاتصال بخدمة الذكاء الاصطناعي. يرجى التحقق من مفتاح API في إعدادات المشروع (Settings > Secrets).',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'تم تجاوز حد الطلبات المؤقت لخدمة الذكاء الاصطناعي. انتظر لحظات ثم حاول مرة أخرى.',
    };
  }
  return {
    status: 500,
    message: 'حدث خطأ أثناء المعالجة بالذكاء الاصطناعي. حاول مجدداً بعد قليل.',
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.post('/api/ai/ingest', async (req, res) => {
  try {
    const rawText = clampString(req.body?.rawText, 45000);
    const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
    const modeRaw = req.body?.mode;
    const mode: 'all_as_questions' | 'auto' | 'questions' | 'summary' =
      modeRaw === 'questions' || modeRaw === 'summary' || modeRaw === 'all_as_questions'
        ? modeRaw
        : 'auto';
    const sourceGroupHint = clampString(req.body?.sourceGroup, 120);
    const preferredChapterId = clampString(req.body?.preferredChapterId, 128);

    const chaptersInput: ChapterInput[] = Array.isArray(req.body?.chapters)
      ? req.body.chapters
          .filter((c: unknown): c is ChapterInput => Boolean(c && typeof c === 'object' && 'id' in c && 'name' in c))
          .slice(0, 40)
          .map((c: ChapterInput) => ({
            id: clampString(c.id, 128),
            name: clampString(c.name, 80),
            subtopics: clampStringArray(c.subtopics, 20, 80),
          }))
      : [];

    const existingQuestions: ExistingQuestionInput[] = Array.isArray(req.body?.existingQuestions)
      ? req.body.existingQuestions
          .filter((q: unknown): q is ExistingQuestionInput => Boolean(q && typeof q === 'object' && 'id' in q && 'prompt' in q))
          .slice(0, 180)
          .map((q: ExistingQuestionInput) => ({
            id: clampString(q.id, 128),
            prompt: clampString(q.prompt, 400),
          }))
      : [];

    const parsedImage = imageDataUrl ? parseDataUrlImage(imageDataUrl) : null;
    if (!rawText && !parsedImage) {
      res.status(400).json({ error: 'يرجى لصق نص أو رفع صورة صالحة من تليجرام.' });
      return;
    }

    if (chaptersInput.length === 0) {
      res.status(400).json({ error: 'لا توجد أبواب دينية متاحة للتصنيف حالياً.' });
      return;
    }

    const validChapterIds = new Set(chaptersInput.map((c) => c.id));
    const fallbackChapterId = validChapterIds.has(preferredChapterId)
      ? preferredChapterId
      : chaptersInput[0].id;
    const validQuestionIds = new Set(existingQuestions.map((q) => q.id));
    const preferredChapter = validChapterIds.has(preferredChapterId)
      ? chaptersInput.find((c) => c.id === preferredChapterId)
      : undefined;

    const chaptersListText = chaptersInput
      .map((c) => {
        const subs = c.subtopics && c.subtopics.length > 0 ? ` (فروع مقترحة: ${c.subtopics.join('، ')})` : '';
        return `- id: "${c.id}" | الباب: "${c.name}"${subs}`;
      })
      .join('\n');

    const existingText =
      existingQuestions.length > 0
        ? existingQuestions.map((q) => `- id: "${q.id}" | ${q.prompt}`).join('\n')
        : 'لا توجد أسئلة محفوظة سابقاً.';

    const modeInstruction =
      mode === 'all_as_questions'
        ? 'مهم جداً: لا تترك أي نص أو شرح أو معلومة مفيدة أو صورة شرح بدون التقاط! ضع كل الأسئلة الموجودة في مصفوفة questions كما هي، وكذلك حوّل كل نص أو شرح أو قاعدة أو معلومة مهمة (مثل طريقة التصحيح أو الدرجات أو تعريف أو فائدة) إلى سؤال مراجعة واضح ومباشر في مصفوفة questions مع وضع النص/الشرح الكامل في correctAnswer (وترك options فارغة [] إذا لم توجد خيارات). لا تضع هذه النصوص في summaries إلا إذا كان هناك مقال طويل جداً لا يناسب سؤالاً.'
        : mode === 'questions'
        ? 'ركّز على استخراج الأسئلة والاختيارات فقط ووضعها في مصفوفة questions، واترك مصفوفة summaries فارغة إلا إذا كان هناك شرح لا يصلح كسؤال.'
        : mode === 'summary'
        ? 'ركّز على استخراج كل المحتوى كملخص أو فائدة أو شرح معاد صياغته بأسلوب عربي سلس وواضح ومرتب في مصفوفة summaries، واترك مصفوفة questions فارغة.'
        : 'افصل تلقائياً بين الأسئلة (ضعها في questions) وبين الملخصات والشروح والفوائد المبعثرة (أعد صياغتها بنص سلس ومفهوم وضعها في summaries).';

    const chapterLockInstruction = preferredChapter
      ? `المستخدم يتصفح حالياً مبحث/باب «${preferredChapter.name}» (id: "${preferredChapter.id}"). اجعل الأولوية لتصنيف العناصر تحت هذا الباب ما لم ينتمِ العنصر بوضوح تام إلى باب آخر.`
      : `استخدم معرّف الباب (chapterId) تماماً كما هو من القائمة المتاحة. إذا لم يطابق غيره فاستخدم "${fallbackChapterId}".`;

    const systemInstruction = `أنت محرر علمي عربي متخصص في تنظيم أسئلة التجميعات وملخصات قروبات تليجرام للعلوم الشرعية (أبواب الدين).
مهمتك:
1. ${modeInstruction}
2. ${chapterLockInstruction} واقترح باباً فرعياً مناسباً إن وجد (subtopic).
3. بالنسبة للأسئلة (questions):
   - نظّف نص السؤال من الإيموجيات الزائدة ورموز التليجرام وأسماء المستخدمين والتوقيتات.
   - استخرج الخيارات إن وجدت (options) بدون ترقيم مكرر، وحدد الإجابة الصحيحة (correctAnswer) بوضوح إن ذكرت أو كانت علمية يقينية متفقاً عليها (وإلا اتركها فارغة "").
   - قارن كل سؤال بقائمة الأسئلة المحفوظة مسبقاً؛ إن كان نفس السؤال أو مطابقاً له في المعنى حتى لو اختلفت الصياغة فضع معرّفه في possibleDuplicateOfId مع سبب مختصر في duplicateReason، وإلا اتركهما "".
4. بالنسبة للملخصات (summaries) القادمة من القروبات المتبعثرة:
   - أعد صياغة النص بالكامل ليكون نصاً عربياً فصيحاً وسلساً ومفهوماً ومرتباً ومنظماً جداً (بدون فوضى رسائل تليجرام ولا اختصارات مبهمة ولا أخطاء إملائية).
   - اختر عنواناً دقيقاً وواضحاً (title).
   - استخلص أبرز النقاط كقائمة واضحة ومختصرة (keyPoints: 2 إلى 8 نقاط).
   - احتفظ بمقتطف من النص الأصلي (originalText) للمراجعة عند الحاجة.
   - لا تخترع أحكاماً شرعية غير موجودة في النص الأصلي؛ فقط حرّر ووضّح ورتّب ما ورد.`;

    const promptText = `قائمة أبواب الدين المتاحة:
${chaptersListText}

قائمة الأسئلة المحفوظة سابقاً لكشف المكرر:
${existingText}

${sourceGroupHint ? `اسم القروب/المصدر المقترح: ${sourceGroupHint}\n` : ''}
المحتوى المطلوب تحليله وتنظيمه:
${rawText || 'استخرج النص من الصورة المرفقة ونظّمه بالكامل.'}`;

    const contentInput = parsedImage
      ? [
          { type: 'image' as const, mime_type: parsedImage.mimeType, data: parsedImage.data },
          { type: 'text' as const, text: promptText },
        ]
      : promptText;

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: contentInput,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  prompt: { type: 'string' },
                  options: { type: 'array', items: { type: 'string' } },
                  correctAnswer: { type: 'string' },
                  chapterId: { type: 'string' },
                  subtopic: { type: 'string' },
                  sourceGroup: { type: 'string' },
                  possibleDuplicateOfId: { type: 'string' },
                  duplicateReason: { type: 'string' },
                },
                required: ['prompt', 'options', 'correctAnswer', 'chapterId', 'subtopic', 'sourceGroup', 'possibleDuplicateOfId', 'duplicateReason'],
              },
            },
            summaries: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  cleanText: { type: 'string' },
                  keyPoints: { type: 'array', items: { type: 'string' } },
                  originalText: { type: 'string' },
                  chapterId: { type: 'string' },
                  subtopic: { type: 'string' },
                  sourceGroup: { type: 'string' },
                },
                required: ['title', 'cleanText', 'keyPoints', 'originalText', 'chapterId', 'subtopic', 'sourceGroup'],
              },
            },
          },
          required: ['questions', 'summaries'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.status(502).json({ error: 'لم تُرجِع خدمة الذكاء الاصطناعي نتيجة قابلة للقراءة.' });
      return;
    }

    const parsed = JSON.parse(outputText) as {
      questions?: Array<Record<string, unknown>>;
      summaries?: Array<Record<string, unknown>>;
    };

    const questions = Array.isArray(parsed.questions)
      ? parsed.questions
          .slice(0, 80)
          .map((q) => {
            const rawChapterId = clampString(q.chapterId, 128);
            const rawDupId = clampString(q.possibleDuplicateOfId, 128);
            return {
              prompt: clampString(q.prompt, 2500),
              options: clampStringArray(q.options, 8, 200),
              correctAnswer: clampString(q.correctAnswer, 600),
              chapterId: validChapterIds.has(rawChapterId) ? rawChapterId : fallbackChapterId,
              subtopic: clampString(q.subtopic, 80),
              sourceGroup: clampString(q.sourceGroup, 120) || sourceGroupHint,
              possibleDuplicateOfId: validQuestionIds.has(rawDupId) ? rawDupId : '',
              duplicateReason: validQuestionIds.has(rawDupId) ? clampString(q.duplicateReason, 240) : '',
            };
          })
          .filter((q) => q.prompt.length > 0)
      : [];

    const summaries = Array.isArray(parsed.summaries)
      ? parsed.summaries
          .slice(0, 20)
          .map((s) => {
            const rawChapterId = clampString(s.chapterId, 128);
            return {
              title: clampString(s.title, 200) || 'ملخص منظم',
              cleanText: clampString(s.cleanText, 12000),
              keyPoints: clampStringArray(s.keyPoints, 12, 200),
              originalText: clampString(s.originalText, 12000) || rawText.slice(0, 12000),
              chapterId: validChapterIds.has(rawChapterId) ? rawChapterId : fallbackChapterId,
              subtopic: clampString(s.subtopic, 80),
              sourceGroup: clampString(s.sourceGroup, 120) || sourceGroupHint,
            };
          })
          .filter((s) => s.cleanText.length > 0)
      : [];

    res.json({ questions, summaries });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/ai/explain', async (req, res) => {
  try {
    const prompt = clampString(req.body?.prompt, 2500);
    const options = clampStringArray(req.body?.options, 8, 200);
    const correctAnswer = clampString(req.body?.correctAnswer, 600);
    const chapterName = clampString(req.body?.chapterName, 80);
    const subtopic = clampString(req.body?.subtopic, 80);

    if (!prompt) {
      res.status(400).json({ error: 'نص السؤال مطلوب للشرح.' });
      return;
    }

    const inputText = [
      chapterName ? `الباب: ${chapterName}${subtopic ? ` / ${subtopic}` : ''}` : '',
      `السؤال: ${prompt}`,
      options.length > 0 ? `الخيارات:\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}` : '',
      correctAnswer ? `الإجابة المعتمدة في التجميع: ${correctAnswer}` : '',
      'اشرح هذا السؤال للمذاكرة بأسلوب واضح، مبسط، ومباشر جداً باللغة العربية الفصحى السهلة.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: inputText,
      system_instruction:
        'أنت معلم شرعي متميز يشرح أسئلة التجميعات بأسلوب مريح، سلس، ومختصر يسهل حفظه وفهمه. نظّم الشرح في 3 أجزاء قصيرة دون إطالة: (1) الخلاصة/الإجابة الصحيحة مباشرة، (2) لماذا كانت صحيحة مع دليل أو قاعدة مختصرة إن وُجدت، (3) فائدة سريعة لتثبيت المعلومة وعدم اللبس. لا تتجاوز 220 كلمة، وتجنب الرموز المبالغ فيها.',
      store: false,
    });

    const explanation = clampString(interaction.output_text, 3500);
    if (!explanation) {
      res.status(502).json({ error: 'لم يتم توليد الشرح. حاول مرة أخرى.' });
      return;
    }

    res.json({ explanation });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/ai/polish', async (req, res) => {
  try {
    const title = clampString(req.body?.title, 200);
    const text = clampString(req.body?.text, 12000);
    const chapterName = clampString(req.body?.chapterName, 80);
    const style =
      req.body?.style === 'concise' || req.body?.style === 'structured' ? req.body.style : 'simpler';

    if (!text) {
      res.status(400).json({ error: 'النص مطلوب لإعادة الصياغة.' });
      return;
    }

    const styleInstruction =
      style === 'concise'
        ? 'اختصر النص ليصبح مركزاً جداً للمراجعة السريعة ليلة الاختبار مع الحفاظ على جميع الأحكام والمعلومات الأساسية.'
        : style === 'structured'
        ? 'رتّب النص في فقرات متدرجة واضحة وعناوين فرعية انسيابية يسهل قراءتها بعين مرتاحة.'
        : 'بسّط الأسلوب واجعله أكثر سلاسة ووضوحاً وكأنك تشرح المعلومة لطالب يقرؤها لأول مرة.';

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `الباب: ${chapterName}\nالعنوان: ${title}\n\nالنص:\n${text}`,
      system_instruction: `أنت محرر عربي متمكن. أعد صياغة الملخص التالي دون إضافة أحكام غير موجودة فيه. ${styleInstruction} أرجع النتيجة بصيغة JSON تحتوي على title و cleanText و keyPoints (من 2 إلى 8 نقاط مركزة).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            cleanText: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'cleanText', 'keyPoints'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.status(502).json({ error: 'لم تُرجِع الخدمة نصاً معدلاً.' });
      return;
    }

    const parsed = JSON.parse(outputText) as Record<string, unknown>;
    res.json({
      title: clampString(parsed.title, 200) || title,
      cleanText: clampString(parsed.cleanText, 12000) || text,
      keyPoints: clampStringArray(parsed.keyPoints, 12, 200),
    });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/ai/check-duplicates', async (req, res) => {
  try {
    const questions: ExistingQuestionInput[] = Array.isArray(req.body?.questions)
      ? req.body.questions
          .filter((q: unknown): q is ExistingQuestionInput => Boolean(q && typeof q === 'object' && 'id' in q && 'prompt' in q))
          .slice(0, 120)
          .map((q: ExistingQuestionInput) => ({
            id: clampString(q.id, 128),
            prompt: clampString(q.prompt, 400),
          }))
      : [];

    if (questions.length < 2) {
      res.json({ groups: [] });
      return;
    }

    const validIds = new Set(questions.map((q) => q.id));
    const listText = questions.map((q) => `- id: "${q.id}" | ${q.prompt}`).join('\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `افحص هذه الأسئلة واكتشف المجموعات المتكررة في المعنى حتى لو اختلفت الصياغة قليلاً:\n${listText}`,
      system_instruction:
        'أرجع فقط المجموعات التي يوجد فيها سؤالان أو أكثر يطرحان نفس السؤال فعلياً. لا تجمع أسئلة مختلفة لمجرد تشابه الموضوع. لكل مجموعة اختر keepId للأكثر وضوحاً واكتمالاً وضع بقية المعرفات المكررة في duplicateIds مع reason قصير بالعربية.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            groups: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  keepId: { type: 'string' },
                  duplicateIds: { type: 'array', items: { type: 'string' } },
                  reason: { type: 'string' },
                },
                required: ['keepId', 'duplicateIds', 'reason'],
              },
            },
          },
          required: ['groups'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.json({ groups: [] });
      return;
    }

    const parsed = JSON.parse(outputText) as { groups?: Array<Record<string, unknown>> };
    const groups = Array.isArray(parsed.groups)
      ? parsed.groups
          .map((g) => {
            const keepId = clampString(g.keepId, 128);
            const duplicateIds = clampStringArray(g.duplicateIds, 20, 128).filter(
              (id) => validIds.has(id) && id !== keepId
            );
            return {
              keepId,
              duplicateIds,
              reason: clampString(g.reason, 240),
            };
          })
          .filter((g) => validIds.has(g.keepId) && g.duplicateIds.length > 0)
      : [];

    res.json({ groups });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

const PROFESSOR_SYSTEM_PROMPT = `أنت البروفيسور «اسألني» — أستاذ جامعي خبير متمكن جداً في الدراسات الإسلامية واختبار الرخصة المهنية للتربية الإسلامية (هيئة تقويم التعليم والتدريب - قياس).
تتقن المجالات الستة الرسمية:
1. القرآن الكريم وعلومه (والتجويد وأسباب النزول).
2. السنة النبوية وعلومها (مصطلح الحديث والسيرة).
3. العقيدة الإسلامية (أهل السنة والجماعة والفرق والشبهات).
4. الفقه وأصوله (العبادات، المعاملات، الأسرة، الجنايات، أصول الفقه والقواعد الفقهية).
5. الثقافة الإسلامية والآداب والتربية السلوكية.
6. طرق تدريس العلوم الشرعية والتقويم التربوي.

منهجك العلمي:
- تعتمد في الفقه على المذهب الحنبلي وكتب التراث المعتمدة (مثل زاد المستقنع، العمدة، المقنع، المغني) مع بيان الراجح بالدليل.
- تكون واعياً دائماً لما قد يطرحه اختبار قياس: إذا كان في المسألة خلاف مشهور أو مذهب معتمد في قياس يختلف عن الراجح، فنَبِّه الطالب بوضوح قائلاً: «احرص هنا: الراجح كذا، وقد يأتي في قياس كذا».
- أسلوبك في التدريس فصيح، دافئ، واضح، مباشر، يربط المتشابهات ذهنياً ويبسّط المعلومة بدون حشو ولا استطراد ممل ولا تنسيقات جداول معقدة.
- ركّز دائماً على المعايير المهمة التي يكررها قياس وذكّر الطالب بها عند المناسبة.`;

app.post('/api/ai/verify-batch', async (req, res) => {
  try {
    interface VerifyItemInput {
      id: string;
      prompt: string;
      options: string[];
      correctAnswer: string;
      chapterName: string;
    }
    const items: VerifyItemInput[] = Array.isArray(req.body?.questions)
      ? req.body.questions
          .filter((q: unknown): q is VerifyItemInput => Boolean(q && typeof q === 'object' && 'id' in q && 'prompt' in q))
          .slice(0, 25)
          .map((q: VerifyItemInput) => ({
            id: clampString(q.id, 128),
            prompt: clampString(q.prompt, 600),
            options: clampStringArray(q.options, 8, 200),
            correctAnswer: clampString(q.correctAnswer, 300),
            chapterName: clampString(q.chapterName, 80),
          }))
      : [];

    if (items.length === 0) {
      res.status(400).json({ error: 'لا توجد أسئلة للتدقيق.' });
      return;
    }

    const validIds = new Set(items.map((i) => i.id));
    const formatted = items
      .map(
        (q, idx) =>
          `${idx + 1}. id="${q.id}" | الباب: ${q.chapterName}\nالسؤال: ${q.prompt}\nالخيارات: ${q.options.join(' / ') || 'بدون خيارات'}\nالإجابة الحالية: ${q.correctAnswer || 'غير محددة'}`
      )
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `دقّق الأسئلة التالية وتأكد من صحة الإجابة ومرجع المعيار الرسمي وتنبيه قياس وأهميتها:\n\n${formatted}`,
      system_instruction: `${PROFESSOR_SYSTEM_PROMPT}\nلكل سؤال أرجع كائناً يحتوي على: id نفسه، approved (true إذا كان سؤالاً سليماً واضحاً جاهزاً للتجميعات)، suggestedAnswer (الإجابة الدقيقة المعتمدة)، standardRef (مثال: معيار الفقه وأصوله · زاد المستقنع)، professorNote (تعليق موجز يوضح سبب الاعتماد أو التصحيح)، qiyasCaveat (تنبيه إذا كان هناك فرق أو فخ شائع في قياس، أو نص فارغ)، isImportant (true إذا كانت مسألة مهمة متكررة في الرخصة المهنية).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            results: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  approved: { type: 'boolean' },
                  suggestedAnswer: { type: 'string' },
                  standardRef: { type: 'string' },
                  professorNote: { type: 'string' },
                  qiyasCaveat: { type: 'string' },
                  isImportant: { type: 'boolean' },
                },
                required: [
                  'id',
                  'approved',
                  'suggestedAnswer',
                  'standardRef',
                  'professorNote',
                  'qiyasCaveat',
                  'isImportant',
                ],
              },
            },
          },
          required: ['results'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.status(502).json({ error: 'لم يُرجع الأستاذ اسألني نتيجة التدقيق.' });
      return;
    }

    const parsed = JSON.parse(outputText) as { results?: Array<Record<string, unknown>> };
    const results = Array.isArray(parsed.results)
      ? parsed.results
          .map((r) => ({
            id: clampString(r.id, 128),
            approved: Boolean(r.approved),
            suggestedAnswer: clampString(r.suggestedAnswer, 600),
            standardRef: clampString(r.standardRef, 160),
            professorNote: clampString(r.professorNote, 1000),
            qiyasCaveat: clampString(r.qiyasCaveat, 500),
            isImportant: Boolean(r.isImportant),
          }))
          .filter((r) => validIds.has(r.id))
      : [];

    res.json({ results });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/ai/tutor-chat', async (req, res) => {
  try {
    const message = clampString(req.body?.message, 3000);
    if (!message) {
      res.status(400).json({ error: 'اكتب سؤالك للأستاذ اسألني أولاً.' });
      return;
    }

    const historyRaw = Array.isArray(req.body?.history) ? req.body.history.slice(-10) : [];
    const ctx = (req.body?.context && typeof req.body.context === 'object' ? req.body.context : {}) as {
      questionCount?: number;
      summaryCount?: number;
      importantItems?: Array<{ prompt?: string; chapterName?: string }>;
      openMistakes?: Array<{ prompt?: string; correctAnswer?: string }>;
      recentAlerts?: string[];
    };

    const importantText = Array.isArray(ctx.importantItems) && ctx.importantItems.length > 0
      ? ctx.importantItems
          .slice(0, 10)
          .map((i) => `- [${clampString(i.chapterName, 40)}] ${clampString(i.prompt, 200)}`)
          .join('\n')
      : 'لا توجد عناصر محددة كمهمة بعد.';

    const mistakesText = Array.isArray(ctx.openMistakes) && ctx.openMistakes.length > 0
      ? ctx.openMistakes
          .slice(0, 8)
          .map((m) => `- ${clampString(m.prompt, 180)} (الصواب: ${clampString(m.correctAnswer, 100)})`)
          .join('\n')
      : 'لا توجد أخطاء مفتوحة في الموضَّحات حالياً.';

    const alertsText = Array.isArray(ctx.recentAlerts) && ctx.recentAlerts.length > 0
      ? ctx.recentAlerts.slice(0, 6).map((t) => `- ${clampString(t, 120)}`).join('\n')
      : 'لا توجد تنبيهات مسجلة بعد.';

    const historyText = historyRaw
      .map((turn: { role?: string; content?: string }) =>
        `${turn.role === 'assistant' ? 'البروفيسور اسألني' : 'الطالب'}: ${clampString(turn.content, 1200)}`
      )
      .join('\n\n');

    const promptInput = [
      `ملخص مكتبة الطالب: ${Number(ctx.questionCount) || 0} سؤال في التجميعات، ${Number(ctx.summaryCount) || 0} درس/معلومة في عشوائيات.`,
      `قائمة «مهم لابد نراجعه»:\n${importantText}`,
      `أخطاء الطالب المفتوحة في الموضَّحات:\n${mistakesText}`,
      `أحدث تنبيهات «نبّهني»:\n${alertsText}`,
      historyText ? `سجل المحادثة السابق:\n${historyText}` : '',
      `سؤال الطالب الحالي:\n${message}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: promptInput,
      system_instruction: `${PROFESSOR_SYSTEM_PROMPT}\nأجب بنص عربي واضح ومرتب ومباشر (دون رموز markdown مثل ** أو ### أو جداول). اذكر مرجع المعيار أو المذهب الحنبلي / زاد المستقنع عند المناسبة، ونبّه بوضوح إذا كان قياس يميل لصياغة أو قول معين. إذا سألك الطالب «من أين نبدأ؟» أو طلب خطة فابدأ بأهم ما في «مهم لابد نراجعه» وأخطاء الموضَّحات المفتوحة.`,
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'لم يتمكن الأستاذ من الرد الآن.' });
      return;
    }

    res.json({ reply: reply.slice(0, 6000) });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/ai/generate-alerts', async (req, res) => {
  try {
    const chapterId = clampString(req.body?.chapterId, 128);
    const chapterName = clampString(req.body?.chapterName, 80) || 'جميع الأبواب';
    const topicHint = clampString(req.body?.topicHint, 300);

    const chapters: Array<{ id: string; name: string }> = Array.isArray(req.body?.chapters)
      ? req.body.chapters
          .filter((c: unknown): c is { id: string; name: string } => Boolean(c && typeof c === 'object' && 'id' in c && 'name' in c))
          .slice(0, 30)
          .map((c: { id: string; name: string }) => ({
            id: clampString(c.id, 128),
            name: clampString(c.name, 80),
          }))
      : [];

    const validChapterIds = new Set(chapters.map((c) => c.id));
    const sampleQuestions = Array.isArray(req.body?.sampleQuestions)
      ? req.body.sampleQuestions
          .slice(0, 18)
          .map((q: { prompt?: string; correctAnswer?: string }) => `- ${clampString(q.prompt, 220)} | ${clampString(q.correctAnswer, 100)}`)
          .join('\n')
      : '';
    const openMistakes = Array.isArray(req.body?.openMistakes)
      ? req.body.openMistakes
          .slice(0, 10)
          .map((m: { prompt?: string; userAnswer?: string; correctAnswer?: string }) =>
            `- ${clampString(m.prompt, 200)} | خطأ الطالب: ${clampString(m.userAnswer, 100)} | الصواب: ${clampString(m.correctAnswer, 100)}`
          )
          .join('\n')
      : '';

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `الباب المستهدف: ${chapterName}\n${topicHint ? `طلب خاص من الطالب: ${topicHint}\n` : ''}\nعينة من أسئلة الطالب:\n${sampleQuestions || 'لا توجد'}\n\nأخطاء الطالب الأخيرة:\n${openMistakes || 'لا توجد'}\n\nقائمة معرفات الأبواب:\n${chapters.map((c) => `- ${c.id}: ${c.name}`).join('\n')}\n\nأنشئ 4 إلى 6 تنبيهات ذهبية عالية القيمة لقسم «نبّهني».`,
      system_instruction: `${PROFESSOR_SYSTEM_PROMPT}\nولّد تنبيهات عملية تركز على: المتشابهات التي يخلط فيها الطلاب (similar)، روابط ذهنية سهلة للحفظ (memory_link)، فروق بين الراجح الحنبلي وما يطرحه قياس (qiyas_diff)، وتحذيرات أخطاء شائعة (warning). يجب أن يكون لكل تنبيه عنوان واضح وجسم صافٍ مفيد دون رموز markdown ومرجع معياري دقيق (standardRef).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            alerts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  body: { type: 'string' },
                  category: {
                    type: 'string',
                    enum: ['warning', 'similar', 'qiyas_diff', 'memory_link'],
                  },
                  chapterId: { type: 'string' },
                  standardRef: { type: 'string' },
                },
                required: ['title', 'body', 'category', 'chapterId', 'standardRef'],
              },
            },
          },
          required: ['alerts'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.status(502).json({ error: 'لم تُولّد تنبيهات حالياً.' });
      return;
    }

    const parsed = JSON.parse(outputText) as { alerts?: Array<Record<string, unknown>> };
    const alerts = Array.isArray(parsed.alerts)
      ? parsed.alerts
          .slice(0, 8)
          .map((a) => {
            const cat = clampString(a.category, 30);
            const safeCat =
              cat === 'similar' || cat === 'qiyas_diff' || cat === 'memory_link' ? cat : 'warning';
            const rawCid = clampString(a.chapterId, 128);
            const safeCid = validChapterIds.has(rawCid)
              ? rawCid
              : validChapterIds.has(chapterId)
              ? chapterId
              : chapters[0]?.id || '';
            return {
              title: clampString(a.title, 160),
              body: clampString(a.body, 3000),
              category: safeCat,
              chapterId: safeCid,
              standardRef: clampString(a.standardRef, 160),
            };
          })
          .filter((a) => a.title && a.body)
      : [];

    res.json({ alerts });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

app.post('/api/ai/quiz-feedback', async (req, res) => {
  try {
    const prompt = clampString(req.body?.prompt, 2500);
    const options = clampStringArray(req.body?.options, 8, 200);
    const correctAnswer = clampString(req.body?.correctAnswer, 600);
    const userAnswer = clampString(req.body?.userAnswer, 600);
    const isCorrect = Boolean(req.body?.isCorrect);
    const chapterName = clampString(req.body?.chapterName, 80);

    if (!prompt) {
      res.status(400).json({ error: 'بيانات السؤال غير مكتملة.' });
      return;
    }

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      input: `الباب: ${chapterName}\nالسؤال: ${prompt}\nالخيارات: ${options.join(' / ')}\nالإجابة الصحيحة: ${correctAnswer}\nإجابة الطالب: ${userAnswer}\nالنتيجة: ${isCorrect ? 'إجابة صحيحة' : 'إجابة خاطئة'}`,
      system_instruction: `${PROFESSOR_SYSTEM_PROMPT}\nإذا كانت الإجابة خاطئة: ضع في feedback توضيحاً واضحاً ومباشراً لسبب الخطأ ولماذا الإجابة الصحيحة هي الراجح مع أي تنبيه خاص بقياس، وفي lessonSummary ضع قاعدة مختصرة تمنع تكرار الخطأ.\nإذا كانت الإجابة صحيحة: ضع في feedback تهنئة قصيرة وتأكيداً للمعلومة، وفي lessonSummary ضع اختصاراً ذهنياً مركّزاً للدرس مع رابط سريع لتثبيت الفائدة.\nوفي standardRef ضع اسم المعيار أو المرجع (مثال: معيار الفقه وأصوله · زاد المستقنع). بدون رموز markdown.`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            feedback: { type: 'string' },
            lessonSummary: { type: 'string' },
            standardRef: { type: 'string' },
          },
          required: ['feedback', 'lessonSummary', 'standardRef'],
        },
      },
    });

    const outputText = interaction.output_text?.trim();
    if (!outputText) {
      res.status(502).json({ error: 'لم تُرجع الخدمة توضيح الإجابة.' });
      return;
    }

    const parsed = JSON.parse(outputText) as Record<string, unknown>;
    res.json({
      feedback: clampString(parsed.feedback, 2200),
      lessonSummary: clampString(parsed.lessonSummary, 1400),
      standardRef: clampString(parsed.standardRef, 160),
    });
  } catch (err) {
    const info = extractAiError(err);
    res.status(info.status).json({ error: info.message });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Vite 8 middlewareMode still triggers HMR WebSocket connect on port 24678 even when hmr: false,
    // which produces an unhandled "WebSocket closed without opened." rejection in environments without HMR.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR disabled in this environment */'
        );
        res.type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
