// اختبارات القبول المحاسبية (المراجعة التكميلية، ديسمبر 2026)
// القيم المتوقعة محسوبة يدوياً في التعليقات أو مأخوذة من أرقام المستخدم، ولا تُشتق من المحرك المختبَر.
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthSummary, checkSummary, debtStatus, goalStatus, forecastBreakdown, toBaisa } from '../src/finance.js';
import { editTx, mergeItems, deleteItem, moveItemTxs, monthHealth, monthSig } from '../src/ledger.js';
import { entryFor, undoEntry } from '../src/audit.js';
import { analyzeSpending } from '../src/insights.js';
import { makeBackup, validateBackup } from '../src/backup.js';
import { cyclePeriodOf, cycleRange } from '../src/schedule.js';
import { runAudit, referenceTotals } from '../src/integrity.js';
import { applyToMonth } from '../src/sections.js';
import { novStore, novMonth, EXPECTED } from './fixtures/nov2026.mjs';

const SET = { payDay: 23 };
const sections = [{ id: 'fixed', name: 'ثابتة' }, { id: 'daily', name: 'يومية' }];
const cats = () => [
  { id: 'rent', name: 'الإيجار', group: 'fixed', budget: 120, account: 'salary' },
  { id: 'loan', name: 'قسط القرض', group: 'fixed', budget: 100, account: 'salary' },
  { id: 'misc', name: 'متفرقات', group: 'fixed', budget: 60, account: 'salary' },
  { id: 'sav', name: 'الادخار', group: 'fixed', budget: 50, account: 'salary', fund: 'saving' },
  { id: 'food', name: 'أكل', group: 'daily', budget: 80, account: 'applepay' },
  { id: 'rest', name: 'مطاعم', group: 'daily', budget: 40, account: 'applepay' },
  { id: 'cafe', name: 'مقاهي', group: 'daily', budget: 20, account: 'applepay' },
];
let n = 0;
const tx = (catId, amount, date, extra = {}) => ({ id: `a${++n}`, catId, amount, date, note: '', account: 'x', created: Date.parse(`${date}T08:00:00Z`) + n, ...extra });
const month = (id, period, txs, extra = {}) => ({ id, period, label: `راتب ${period}`, salary: 700, carryIn: 0, incomes: [], sections, cards: [], categories: cats(), transactions: txs, ...extra });
const store = (months, extra = {}) => ({ schemaVersion: 6, activeId: months[months.length - 1].id, settings: { ...SET }, debts: [], goals: [], months, ...extra });
const DEBT = { id: 'd1', name: 'القرض', opening: 1000, asOf: '2026-10-01', installment: 100, dueDay: 24, linkedCatId: 'loan', payments: [] };
const GOAL = { id: 'g1', name: 'السفر', target: 600, start: 0, linkedCatId: 'sav', contributions: [], createdAt: '2026-10-01' };
const LINKS = { loan: { debtId: 'd1' }, sav: { goalId: 'g1' } };
const S = (m, today = '2026-12-16') => monthSummary(m, today, { current: true });

// ---------- الدمج ----------
test('دمج بند دين مع بند مصروفات عامة: لا يتغير المدفوع على الدين، ولا تُحتسب المتفرقات سداداً', () => {
  const oct = month('oct', '2026-10', [tx('loan', 100, '2026-10-24')]);
  let nov = month('nov', '2026-11', [tx('loan', 100, '2026-11-24'), tx('misc', 15, '2026-11-25')]);
  nov = mergeItems(nov, 'loan', 'misc', '2026-11-26', LINKS).month;
  nov.transactions.push(tx('misc', 30, '2026-12-01'));
  const st = store([oct, nov], { debts: [DEBT] });
  const d = debtStatus(DEBT, st, '2026-12-16');
  // يدوياً: 100 + 100 = 200 مدفوعة، المتبقي 1000 − 200 = 800. المتفرقات (15 قبل الدمج و30 بعده) ليست سداداً.
  assert.equal(d.paidTotal, 200);
  assert.equal(d.remaining, 800);
  // الرابط صار معلّقاً (بند القسط لم يعد موجوداً) فيكشفه الفحص ليختار المستخدم بنفسه
  assert.ok(runAudit(st, '2026-12-16').links.some((l) => l.kind === 'debt' && l.ownerId === 'd1'));
});

test('دمج بند ادخار مع بند استهلاكي مرفوض: لا يتغير أي شيء', () => {
  const nov = month('nov', '2026-11', [tx('sav', 50, '2026-11-24'), tx('food', 20, '2026-11-25')]);
  const r = mergeItems(nov, 'sav', 'food', '2026-11-26');
  assert.equal(r.ok, false);
  assert.match(r.note, /طبيعتهما المحاسبية مختلفة/);
  assert.equal(r.month, nov, 'الشهر نفسه دون تعديل');
  assert.equal(deleteItem(nov, 'sav', 'move', 'food').ok, false, 'والحذف مع النقل مرفوض أيضاً');
  // يدوياً: الادخار 50، الاستهلاك 20
  const s = S(nov);
  assert.equal(s.saving, 50); assert.equal(s.consumption, 20);
});

test('نقل عملية بين بندين لا يغيّر طبيعتها: النوع والمبلغ والتاريخ والمعرّف والارتباط', () => {
  const nov = month('nov', '2026-11', [tx('loan', 100, '2026-11-24'), tx('food', 12.5, '2026-11-26', { type: 'refund' }), tx('food', 40, '2026-11-25')]);
  const before = S(nov);
  const payment = nov.transactions[0];
  const r1 = editTx(nov, payment.id, { catId: 'misc' }, 1, LINKS);
  const moved = r1.month.transactions.find((t) => t.id === payment.id);
  assert.deepEqual([moved.amount, moved.date, moved.created, moved.type, moved.debtId], [100, '2026-11-24', payment.created, undefined, 'd1']);
  const refund = nov.transactions[1];
  const r2 = editTx(r1.month, refund.id, { catId: 'rest' }, 2, LINKS);
  assert.equal(r2.month.transactions.find((t) => t.id === refund.id).type, 'refund');
  // يدوياً: الصافي 100 + 40 − 12.5 = 127.5 قبل النقل وبعده
  assert.equal(before.paid, 127.5);
  assert.equal(S(r2.month).paid, 127.5);
  const st = store([r2.month], { debts: [DEBT] });
  assert.equal(debtStatus(DEBT, st, '2026-12-16').paidTotal, 100, 'ما زالت سداداً بعد نقلها إلى المتفرقات');
});

test('ارتباط صريح: debtId = null يستثني عملية على بند القسط، وdebtId يضم عملية على بند آخر', () => {
  const nov = month('nov', '2026-11', [tx('loan', 100, '2026-11-24'), tx('loan', 7, '2026-11-25', { debtId: null }), tx('misc', 25, '2026-11-26', { debtId: 'd1' })]);
  const st = store([nov], { debts: [DEBT] });
  assert.equal(debtStatus(DEBT, st, '2026-12-16').paidTotal, 125, 'يدوياً: 100 + 25، والـ7 مستثناة صراحة');
});

test('دمج عدة بنود متتالية (مقاهي ← مطاعم ← أكل): المجاميع ثابتة، وتاريخ التحليل مجمّع تحت البند الأخير', () => {
  let nov = month('nov', '2026-11', [tx('cafe', 5, '2026-11-24'), tx('rest', 10, '2026-11-25'), tx('food', 20, '2026-11-26')]);
  const oct = month('oct', '2026-10', [tx('cafe', 5, '2026-10-24'), tx('rest', 10, '2026-10-25'), tx('food', 20, '2026-10-26')]);
  const sep = month('sep', '2026-09', [tx('cafe', 5, '2026-09-24'), tx('rest', 10, '2026-09-25'), tx('food', 20, '2026-09-26')]);
  nov = mergeItems(nov, 'cafe', 'rest', '2026-11-27').month;
  nov = mergeItems(nov, 'rest', 'food', '2026-11-28').month;
  const s = S(nov);
  // يدوياً: المصروفات 35، والمخصصات 120+100+60+50+(80+40+20) = 470
  assert.equal(s.paid, 35); assert.equal(s.planned, 470);
  assert.equal(nov.transactions.length, 3);
  assert.equal(s.items.find((i) => i.id === 'food').paid, 35);
  const r = analyzeSpending(store([sep, oct, nov]), { today: '2026-12-25' });
  assert.deepEqual(r.items.find((x) => x.id === 'food').history.map((h) => h.paid), [35, 35, 35]);
  assert.ok(!r.items.some((x) => x.id === 'cafe' || x.id === 'rest'));
});

test('التراجع عن الدمج يعيد الشهر كما كان حرفياً (بما فيه ختم الارتباط وسجل الدمج)', () => {
  const nov = month('nov', '2026-11', [tx('loan', 100, '2026-11-24')]);
  const r = mergeItems(nov, 'loan', 'misc', '2026-11-26', LINKS);
  const st = store([r.month]);
  const e = entryFor('دمج', nov, r.month);
  const u = undoEntry(st, e);
  assert.ok(u.ok);
  assert.equal(monthSig(u.store.months[0]), monthSig(nov));
  assert.equal(u.store.months[0].transactions[0].debtId, undefined);
});

test('تعديل تاريخ الدمج لا يغيّر أي مؤشر مالي ولا رصيد دين أو هدف (الدمج تصنيفي فقط)', () => {
  let nov = month('nov', '2026-11', [tx('loan', 100, '2026-11-24'), tx('misc', 15, '2026-11-25'), tx('sav', 50, '2026-11-24')]);
  nov = mergeItems(nov, 'loan', 'misc', '2026-11-26', LINKS).month;
  const alt = { ...nov, categories: nov.categories.map((c) => (c.mergedFrom ? { ...c, mergedFrom: c.mergedFrom.map((x) => ({ ...x, at: '2026-11-01' })) } : c)) };
  const a = S(nov), b = S(alt);
  for (const k of ['paid', 'planned', 'balance', 'forecast', 'held', 'consumption', 'allocRemaining']) assert.equal(b[k], a[k], k);
  const sa = store([nov], { debts: [DEBT], goals: [GOAL] }), sb = store([alt], { debts: [DEBT], goals: [GOAL] });
  assert.equal(debtStatus(DEBT, sb, '2026-12-16').paidTotal, debtStatus(DEBT, sa, '2026-12-16').paidTotal);
  assert.equal(goalStatus(GOAL, sb, '2026-12-16').saved, 50);
});

// ---------- النسخ الاحتياطية والمزامنة ----------
test('استعادة نسخة احتياطية قديمة (بلا نوع عملية ولا ارتباط صريح): نفس أرقام نوفمبر المرجعية', () => {
  const old = novStore();
  for (const t of old.months[0].transactions) { delete t.type; delete t.debtId; delete t.goalId; }
  const v = validateBackup(JSON.stringify(makeBackup(old)));
  assert.ok(v.ok, v.errors?.join());
  const s = monthSummary(v.store.months[0], '2026-12-16', { current: true });
  for (const k of ['totalIncome', 'available', 'planned', 'paid', 'afterAllocations', 'balance', 'allocRemaining', 'saving', 'emergency', 'held', 'consumption']) assert.equal(s[k], EXPECTED[k], k);
});

test('نسخة من الإصدار السابق فيها دمج (movedFrom بلا debtId): السداد المنقول يبقى محسوباً', () => {
  const nov = month('nov', '2026-11', [tx('misc', 100, '2026-11-24', { movedFrom: 'loan' }), tx('misc', 15, '2026-11-25')]);
  nov.categories = nov.categories.filter((c) => c.id !== 'loan').map((c) => (c.id === 'misc' ? { ...c, mergedFrom: [{ id: 'loan', name: 'قسط القرض', at: '2026-11-26' }] } : c));
  const v = validateBackup(JSON.stringify(makeBackup(store([nov], { debts: [DEBT] }))));
  assert.equal(debtStatus(DEBT, v.store, '2026-12-16').paidTotal, 100, 'يدوياً: 100 المنقولة فقط، لا الـ15');
});

test('المزامنة بين الأجهزة بالنسخة الاحتياطية: الاستيراد يستبدل ولا يدمج، وتكراره لا يكرر أي عملية', () => {
  // لا توجد مزامنة سحابية؛ نقل البيانات بين الأجهزة يتم بالنسخة الاحتياطية (والتزامن بين النوافذ في الجهاز نفسه مختبر في المتصفح)
  const a = novStore();
  const once = validateBackup(JSON.stringify(makeBackup(a))).store;
  const twice = validateBackup(JSON.stringify(makeBackup(once))).store;
  assert.equal(twice.months.length, 1);
  assert.equal(twice.months[0].transactions.length, a.months[0].transactions.length);
  assert.deepEqual(twice.months[0].transactions.map((t) => t.id).sort(), a.months[0].transactions.map((t) => t.id).sort());
  assert.equal(monthSummary(twice.months[0], '2026-12-16', { current: true }).paid, EXPECTED.paid);
});

// ---------- الأرشفة عبر الدورات ----------
test('أرشفة بند في أكتوبر واستعادته في نوفمبر: كل دورة تُحسب بحالتها فقط', () => {
  let oct = month('oct', '2026-10', [tx('rest', 10, '2026-10-25')]);
  oct = applyToMonth(oct, { type: 'archiveItem', id: 'rest', archived: true }).month;
  let nov = month('nov', '2026-11', [tx('rest', 10, '2026-11-25')]);
  nov = applyToMonth(applyToMonth(nov, { type: 'archiveItem', id: 'rest', archived: true }).month, { type: 'archiveItem', id: 'rest', archived: false }).month;
  // يدوياً: مخصصات أكتوبر 470 − 40 + 10 (المؤرشف بقدر ما صُرف) = 440؛ نوفمبر (مستعاد) 470
  assert.equal(S(oct, '2026-11-25').planned, 440);
  assert.equal(S(nov).planned, 470);
  assert.equal(S(oct, '2026-11-25').paid, 10); assert.equal(S(nov).paid, 10);
});

// ---------- حدود دورة الراتب ----------
test('حدود دورة الراتب (يوم 23، والعطلة تُقدَّم إلى الخميس)', () => {
  // 23 نوفمبر 2026 اثنين؛ 23 يناير 2027 سبت ← يُقدَّم إلى الخميس 21 يناير
  assert.equal(cyclePeriodOf('2026-11-22', SET), '2026-10');
  assert.equal(cyclePeriodOf('2026-11-23', SET), '2026-11');
  assert.equal(cyclePeriodOf('2026-12-22', SET), '2026-11');
  assert.equal(cyclePeriodOf('2027-01-20', SET), '2026-12');
  assert.equal(cyclePeriodOf('2027-01-21', SET), '2027-01');
  assert.deepEqual(cycleRange('2026-12', SET), { start: '2026-12-23', end: '2027-01-20', next: '2027-01-21', days: 29 });
});

test('عملية قبل بداية الدورة: محسوبة في السجل الذي سُجّلت فيه ومكشوفة للمراجعة', () => {
  const nov = month('nov', '2026-11', [tx('food', 3, '2026-11-22'), tx('food', 4, '2026-11-23'), tx('food', 5, '2026-12-22'), tx('food', 6, '2026-12-23')]);
  assert.equal(S(nov).paid, 18, 'يدوياً: 3+4+5+6');
  assert.deepEqual(monthHealth(nov, SET).outside.map((t) => t.date), ['2026-11-22', '2026-12-23']);
});

// ---------- المتوقع نهاية الدورة ----------
test('المتوقع نهاية الدورة: حالة يدوية بكل أنواع البنود', () => {
  const m = month('nov', '2026-11', [tx('rent', 30, '2026-11-24'), tx('misc', 80, '2026-11-24'), tx('rest', 10, '2026-11-24')], { salary: 1000 });
  m.categories = [
    { id: 'rent', name: 'أ', group: 'fixed', budget: 100, account: 's' },          // متبقٍ 70
    { id: 'misc', name: 'ب', group: 'fixed', budget: 50, account: 's' },           // متجاوز 30 ← لا يُطرح شيء
    { id: 'rest', name: 'ج', group: 'fixed', budget: 40, account: 's', archived: true }, // مؤرشف: مخصصه 10 = المدفوع
    { id: 'loan', name: 'د', group: 'fixed', budget: 20, account: 's' },           // متبقٍ 20
  ];
  const s = S(m);
  // الرصيد = 1000 − 120 = 880؛ غير المصروف = 70 + 20 = 90؛ المتوقع = 790
  assert.equal(s.balance, 880); assert.equal(s.unpaid, 90); assert.equal(s.forecast, 790);
  const fb = forecastBreakdown(s);
  assert.deepEqual(fb.rows.map((r) => [r.name, r.unpaid]), [['أ', 70], ['د', 20]]);
});

test('أرقام تقرير المستخدم: −48.381 − 81.580 = −129.961، والفرق 53.715 هو تقدير وتيرة الصرف الذي كانت المعادلة القديمة تطرحه', () => {
  // دورة نوفمبر (23 نوفمبر – 22 ديسمبر، 30 يوماً)، واليوم 28 نوفمبر = اليوم السادس
  const m = {
    id: 'nov', period: '2026-11', label: 'نوفمبر', salary: 763, carryIn: 0, sections, cards: [],
    incomes: [{ id: 'i1', name: 'إضافي', amount: 28.899, date: '2026-11-30' }, { id: 'i2', name: 'سلفة', amount: 5, date: '2026-11-25', kind: 'loan' }],
    categories: [
      { id: 'fuel', name: 'بنزين', group: 'daily', budget: 80, account: 'a' },
      { id: 'util', name: 'الكهرباء', group: 'fixed', budget: 60, account: 'a' },
      { id: 'big', name: 'الالتزامات', group: 'fixed', budget: 745, account: 'a' },
    ],
    transactions: [tx('fuel', 26.743, '2026-11-27'), tx('util', 31.677, '2026-11-24'), tx('big', 786.86, '2026-11-24')],
  };
  const s = monthSummary(m, '2026-11-28', { current: true, cycle: cycleRange('2026-11', SET) });
  // يدوياً: المتاح 763 + 28.899 + 5 = 796.899؛ المدفوع 26.743 + 31.677 + 786.860 = 845.280؛ الرصيد −48.381
  assert.equal(s.available, 796.899); assert.equal(s.paid, 845.28); assert.equal(s.balance, -48.381);
  // المخصصات 885، والمتبقي منها 885 − 845.280 = 39.720
  assert.equal(s.planned, 885); assert.equal(s.allocRemaining, 39.72);
  // غير المصروف: بنزين 80 − 26.743 = 53.257، كهرباء 60 − 31.677 = 28.323 ⇒ 81.580
  assert.equal(s.unpaid, 81.58);
  assert.equal(s.forecast, -129.961);
  // الوتيرة: 26.743 في 6 أيام ⇒ 26.743 ÷ 6 × 30 = 133.715 متوقعة، تزيد 53.715 عن مخصص 80
  const fb = forecastBreakdown(s);
  assert.equal(fb.paceOver, 53.715);
  assert.equal(fb.legacy, -183.676, 'المعادلة القديمة: الرصيد − غير المصروف − تقدير الوتيرة');
  assert.equal(s.paceForecast, -183.676, 'تُعرض الآن منفصلة باسم «المتوقع حسب وتيرة الصرف الحالية»');
  assert.deepEqual(checkSummary(s), []);
});

// ---------- الفحص الذاتي ----------
test('الحساب المرجعي المستقل يطابق المحرك في بيانات نوفمبر وفي سلسلة تعديلات', () => {
  let m = novMonth();
  const check = () => { const s = S(m), r = referenceTotals(m); for (const k of Object.keys(r)) assert.equal(toBaisa(r[k]), toBaisa(s[k]), k); };
  check();
  m = moveItemTxs(m, 'fun', 'food').month; check();
  m = applyToMonth(m, { type: 'archiveItem', id: 'oil', archived: true }).month; check();
  m = editTx(m, m.transactions[0].id, { amount: 1.001 }).month; check();
});

test('الفحص الذاتي يكشف كل الأصناف المطلوبة دون تعديل البيانات', () => {
  const oct = month('oct', '2026-10', [tx('ghost', 5, '2026-10-25'), tx('food', 9, '2026-10-26', { debtId: 'nope' })]);
  const nov = month('nov', '2026-11', [tx('food', 7, '2026-11-25'), tx('food', 7, '2026-11-25'), tx('food', 2, '2026-11-20'), tx('food', 10, '2026-11-26', { debtId: 'd1' })]);
  nov.transactions[1].created = nov.transactions[0].created + 1000;
  nov.categories = nov.categories.filter((c) => c.id !== 'loan').map((c) => (c.id === 'rest' ? { ...c, archived: true } : c));
  const st = store([oct, nov], { debts: [DEBT, { ...DEBT, id: 'd2', name: 'قرض 2', linkedCatId: 'misc' }, { ...DEBT, id: 'd3', name: 'قرض 3', linkedCatId: 'misc' }], goals: [{ ...GOAL, linkedCatId: 'food' }] });
  const snap = JSON.stringify(st);
  const r = runAudit(st, '2026-12-16');
  const codes = new Set(r.issues.map((x) => x.code));
  for (const c of ['orphan', 'dup', 'outside', 'dangling', 'staleBudget', 'txDebt', 'double', 'multiLink', 'goalExpense']) assert.ok(codes.has(c), c);
  assert.ok(r.issues.every((x) => x.cause && x.fix), 'لكل ملاحظة سبب وحل');
  assert.equal(r.ok, false);
  assert.equal(JSON.stringify(st), snap, 'لم يُعدَّل شيء');
  const clean = runAudit(store([month('nov', '2026-11', [tx('food', 3, '2026-11-25')])]), '2026-12-16');
  assert.equal(clean.errors + clean.warns, 0);
});
