// بيانات مرجعية لراتب نوفمبر 2026 (اختبار انحدار). الأرقام الإجمالية من تقرير المستخدم؛
// توزيع المبالغ على البنود افتراضي (لا نملك بيانات المستخدم الفعلية) لكنه يطابق كل المجاميع المذكورة:
//   الراتب 763، الدخل الإضافي 28.899، المخصصات 881، المسجل 778.332، الادخار 50، صندوق الطوارئ 100،
//   ومجموع التجاوز فوق مخصصات البنود 29.812 (وهو ما يُنتج القيمة الخاطئة −118.913 بالمعادلة القديمة).
// «الادخار» و«صندوق الطوارئ» بندان أضافهما المستخدم (معرّف مخصص، و isSaving:false كما تحفظه نافذة البند القديمة).
// دورة الراتب تبدأ 23 نوفمبر وتمتد إلى ديسمبر.
export const sections = [
  { id: 'fixed', name: 'الالتزامات الثابتة' }, { id: 'daily', name: 'المصاريف التشغيلية واليومية' },
  { id: 'temp', name: 'التزامات مؤقتة' }, { id: 'emergency', name: 'بنود غير متوقعة / طارئة' },
];
export const cards = [{ id: 'salary', name: 'حساب الراتب' }, { id: 'applepay', name: 'Apple Pay' }, { id: 'card1', name: 'البطاقة 1' }, { id: 'card2', name: 'البطاقة 2' }];
export const categories = [
  { id: 'jamiya', name: 'الجمعية', group: 'fixed', budget: 150, account: 'salary' },
  { id: 'rent', name: 'الإيجار', group: 'fixed', budget: 120, account: 'salary' },
  { id: 'debt', name: 'الدين', group: 'fixed', budget: 100, account: 'salary' },
  { id: 'c_sav', name: 'الادخار', group: 'fixed', budget: 50, account: 'salary', isSaving: false },
  { id: 'c_emg', name: 'صندوق الطوارئ', group: 'fixed', budget: 100, account: 'salary', isSaving: false },
  { id: 'net', name: 'النت', group: 'fixed', budget: 30, account: 'salary' },
  { id: 'elec', name: 'الكهرباء', group: 'fixed', budget: 29, account: 'salary' },
  { id: 'water', name: 'الماء', group: 'fixed', budget: 5, account: 'salary' },
  { id: 'fuel', name: 'بنزين', group: 'daily', budget: 80, account: 'applepay' },
  { id: 'food', name: 'أكل', group: 'daily', budget: 80, account: 'applepay' },
  { id: 'ration', name: 'راشن', group: 'daily', budget: 40, account: 'applepay' },
  { id: 'fun', name: 'ترفيه', group: 'daily', budget: 40, account: 'applepay' },
  { id: 'oil', name: 'تغيير آيل', group: 'daily', budget: 15, account: 'card1' },
  { id: 'laundry', name: 'الدوبي', group: 'daily', budget: 8, account: 'applepay' },
  { id: 'tailor', name: 'الخياط', group: 'temp', budget: 22, account: 'card2' },
  { id: 'laser', name: 'عيادة ليزر', group: 'temp', budget: 12, account: 'card1' },
  { id: 'emergency', name: 'طارئ', group: 'emergency', budget: 0, account: 'card1' },
];
let n = 0;
const t = (catId, amount, date, account = 'applepay') => ({ id: `n${++n}`, catId, amount, date, note: '', account, created: Date.UTC(2026, 10, 23) + n * 3600000 });
export const transactions = [
  t('jamiya', 150, '2026-11-23', 'salary'), t('rent', 120, '2026-11-23', 'salary'), t('debt', 100, '2026-11-24', 'salary'),
  t('c_sav', 50, '2026-11-24', 'salary'), t('c_emg', 100, '2026-11-24', 'salary'), t('net', 30, '2026-11-25', 'salary'),
  t('elec', 22.5, '2026-12-02', 'salary'), t('water', 4.2, '2026-12-02', 'salary'),
  t('fuel', 40, '2026-11-26'), t('fuel', 30.312, '2026-12-03'), t('fuel', 25, '2026-12-09'), // 95.312 (تجاوز 15.312)
  t('food', 30, '2026-11-27'), t('food', 34.5, '2026-12-04'), t('food', 30, '2026-12-08'), // 94.5 (تجاوز 14.5)
  t('fun', 11.82, '2026-12-06'),
];
export const incomes = [
  { id: 'i1', name: 'بدل عمل إضافي', amount: 20, date: '2026-11-30' },
  { id: 'i2', name: 'استرداد مشتريات', amount: 8.899, date: '2026-12-05' },
];
export const novMonth = () => ({
  id: 'nov', period: '2026-11', label: 'راتب شهر نوفمبر 2026', salary: 763, carryIn: 0, carryFromId: null,
  incomes: incomes.map((x) => ({ ...x })), sections, cards, categories: categories.map((c) => ({ ...c })), transactions: transactions.map((x) => ({ ...x })),
});
export const novStore = () => ({
  schemaVersion: 6, debts: [], goals: [], activeId: 'nov', months: [novMonth()],
  settings: { cardColors: { salary: null, balance: null }, payDay: 23, spendLimit: 650, sortModes: {}, critical: { foodOn: false, fuelOn: false } },
});
// القيم المرجعية من طلب المراجعة
export const EXPECTED = {
  totalIncome: 791.899, available: 791.899, planned: 881, paid: 778.332,
  afterAllocations: -89.101, balance: 13.567, allocRemaining: 102.668, coverage: '89.89٪',
  saving: 50, emergency: 100, held: 150, savingRate: '18.94٪', consumption: 628.332,
};
