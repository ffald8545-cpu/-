export const FIELD_LIMITS = {
  idMax: 128,
  displayNameMax: 120,
  chapterNameMin: 1,
  chapterNameMax: 80,
  chapterDescMax: 300,
  subtopicsMax: 20,
  subtopicMax: 80,
  questionPromptMin: 1,
  questionPromptMax: 2500,
  optionsMax: 8,
  optionMax: 200,
  correctAnswerMax: 600,
  sourceGroupMax: 120,
  aiExplanationMax: 3500,
  summaryTitleMin: 1,
  summaryTitleMax: 200,
  summaryTextMin: 1,
  summaryTextMax: 12000,
  keyPointsMax: 12,
  keyPointMax: 200,
  standardRefMax: 160,
  professorNoteMax: 1500,
  taskTitleMax: 120,
  taskNotesMax: 400,
  alertTitleMax: 160,
  alertBodyMax: 3000,
  tutorMessageMax: 6000,
} as const;

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, FIELD_LIMITS.idMax);
  return cleaned || `item-${Date.now()}`;
}

export function clampText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function clampArray(values: string[], maxItems: number, maxItemLen: number): string[] {
  return values
    .map((v) => v.trim().slice(0, maxItemLen))
    .filter((v) => v.length > 0)
    .slice(0, maxItems);
}

/**
 * تطبيع النص العربي لمقارنة دقيقة واكتشاف المكرر الفوري
 * (إزالة التشكيل، توحيد الألف والهمزات والتاء المربوطة والياء، وإزالة علامات الترقيم)
 */
export function normalizeArabicText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\u0617-\u061A\u064B-\u0652\u0670]/g, '') // diacritics
    .replace(/\u0640/g, '') // tatweel
    .replace(/[إأآاٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, FIELD_LIMITS.questionPromptMax);
}

/**
 * حساب تشابه تقريبي سريع (Jaccard على الكلمات) لاكتشاف الأسئلة القريبة جداً محلياً
 */
export function computeTokenSimilarity(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter((w) => w.length > 1));
  const tokensB = new Set(b.split(' ').filter((w) => w.length > 1));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export const DEFAULT_ISLAMIC_CHAPTERS: Array<{
  id: string;
  name: string;
  description: string;
  subtopics: string[];
  sortOrder: number;
}> = [
  {
    id: 'aqeedah',
    name: 'العقيدة والتوحيد',
    description: 'أصول الإيمان، أنواع التوحيد، الأسماء والصفات، واليوم الآخر.',
    subtopics: ['الربوبية', 'الألوهية', 'الأسماء والصفات', 'الإيمان بالقدر', 'نواقض الإيمان'],
    sortOrder: 1,
  },
  {
    id: 'fiqh',
    name: 'الفقه وأبوابه',
    description: 'أحكام العبادات والمعاملات والأسرة والجنايات والقضاء.',
    subtopics: ['الطهارة', 'الصلاة', 'الزكاة', 'الصيام', 'الحج والعمرة', 'البيوع والمعاملات', 'الأسرة والأنكحة', 'المواريث'],
    sortOrder: 2,
  },
  {
    id: 'quran',
    name: 'القرآن والتفسير',
    description: 'علوم القرآن، غريب الكلمات، والتفسير الموضوعي والتحليلي.',
    subtopics: ['أسباب النزول', 'المكي والمدني', 'الناسخ والمنسوخ', 'التجويد', 'معاني الآيات'],
    sortOrder: 3,
  },
  {
    id: 'hadith',
    name: 'الحديث والسيرة',
    description: 'مصطلح الحديث، شروح الأحاديث، والسيرة النبوية والشمائل.',
    subtopics: ['مصطلح الحديث', 'فقه الحديث', 'الغزوات', 'العهد المكي', 'العهد المدني'],
    sortOrder: 4,
  },
  {
    id: 'usul',
    name: 'أصول الفقه والقواعد',
    description: 'الأدلة الشرعية، دلالات الألفاظ، الاجتهاد، والقواعد الكلية.',
    subtopics: ['الأدلة المتفق عليها', 'دلالات الألفاظ', 'المقاصد', 'القواعد الكبرى'],
    sortOrder: 5,
  },
  {
    id: 'general',
    name: 'آداب ومتفرقات',
    description: 'اللغة العربية الشرعية، الآداب، الأخلاق، والفوائد العامة.',
    subtopics: ['الأخلاق والآداب', 'النحو والبلاغة', 'فوائد عامة'],
    sortOrder: 6,
  },
];

export const DEFAULT_SOURCE_TASKS: Array<{
  id: string;
  title: string;
  scope: 'all' | 'questions_only';
  notes: string;
  sortOrder: number;
}> = [
  { id: 'src-amer-1', title: 'جروب عامر ١', scope: 'all', notes: '', sortOrder: 1 },
  { id: 'src-amer-2', title: 'جروب عامر ٢', scope: 'all', notes: '', sortOrder: 2 },
  { id: 'src-purple-yellow', title: 'جروب المشتركين البنفسجي والأصفر', scope: 'all', notes: '', sortOrder: 3 },
  { id: 'src-license-13k', title: 'الرخصة المهنية تربية إسلامية (١٣ ألف مشترك)', scope: 'all', notes: '', sortOrder: 4 },
  { id: 'src-shamil', title: 'الشامل المبسط', scope: 'all', notes: '', sortOrder: 5 },
  { id: 'src-mubassata', title: 'قناة المبسطة للرخصة', scope: 'questions_only', notes: 'الأسئلة والتجميعات فقط', sortOrder: 6 },
  { id: 'src-alghad-2', title: 'الغد || للتربية الإسلامية ٢', scope: 'all', notes: '', sortOrder: 7 },
  { id: 'src-muhaysin-lic', title: 'محمد محيسن الرخصة المهنية', scope: 'all', notes: '', sortOrder: 8 },
  { id: 'src-deen-22-8-5', title: 'الرخصة المهنية دين (22/8/5)', scope: 'all', notes: '', sortOrder: 9 },
  { id: 'src-muhaysin-spec', title: 'محمد محيسن تخصص دين', scope: 'all', notes: '', sortOrder: 10 },
  { id: 'src-islamic-13', title: 'الرخصة المهنية دراسات إسلامية 13', scope: 'all', notes: '', sortOrder: 11 },
  { id: 'src-kifaya-amoola', title: 'كفاية إسلامي أمولة', scope: 'all', notes: '', sortOrder: 12 },
  { id: 'src-kifaya', title: 'كفاية إسلامي', scope: 'all', notes: '', sortOrder: 13 },
];
