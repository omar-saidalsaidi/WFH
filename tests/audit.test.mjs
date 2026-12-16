// مراجعة الحسابات المالية (ديسمبر 2026): اختبار الانحدار لراتب نوفمبر 2026 وحالات الادخار والتحويلات والدورة
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthSummary, checkSummary, closingBalance, netOutflow, currentCycle, itemFund, txSignedB, pct2, toBaisa, annualSeries } from '../src/finance.js';
import { computeConditions, findDuplicates } from '../src/notifications.js';
import { validateBackup } from '../src/backup.js';
import { novMonth, novStore, EXPECTED } from './fixtures/nov2026.mjs';

const TODAY = '2026-12-11';
const S = (m, current = true) => monthSummary(m, TODAY, { current });
const keys = (c) => c.map((x) => x.key);
let k = 0;
const tx = (catId, amount, extra = {}) => ({ id: `x${++k}`, catId, amount, date: '2026-12-10', account: 'applepay', note: '', created: k * 3600000, ...extra });

test('راتب نوفمبر 2026: كل المؤشرات تطابق القيم المرجعية', () => {
  const s = S(novMonth());
  assert.equal(s.totalIncome, EXPECTED.totalIncome);
  assert.equal(s.available, EXPECTED.available);
  assert.equal(s.planned, EXPECTED.planned);
  assert.equal(s.paid, EXPECTED.paid);
  assert.equal(s.afterAllocations, EXPECTED.afterAllocations);
  assert.equal(s.balance, EXPECTED.balance);
  assert.equal(s.allocRemaining, EXPECTED.allocRemaining);
  assert.equal(pct2(s.coverage), EXPECTED.coverage);
  assert.equal(s.saving, EXPECTED.saving);
  assert.equal(s.emergency, EXPECTED.emergency);
  assert.equal(s.held, EXPECTED.held);
  assert.equal(pct2(s.savingRate), EXPECTED.savingRate);
  assert.equal(s.consumption, EXPECTED.consumption);
  assert.deepEqual(checkSummary(s), []);
});

test('السبب الجذري: المعادلات القديمة تُنتج −118.913 والادخار صفر من البيانات نفسها', () => {
  const s = S(novMonth());
  // القديمة (1): المتاح − Σ max(المخصص، المدفوع) − البنود المحذوفة: تطرح تجاوز البنود (29.812) مرة إضافية
  const committedB = s.items.reduce((a, i) => a + Math.max(toBaisa(i.planned), toBaisa(i.paid)), 0) + toBaisa(s.orphanPaid);
  assert.equal((toBaisa(s.available) - committedB) / 1000, -118.913);
  const overB = s.items.reduce((a, i) => a + Math.max(0, toBaisa(i.paid) - toBaisa(i.planned)), 0);
  assert.equal(overB / 1000, 29.812);
  assert.equal(s.afterAllocations - overB / 1000, -118.913);
  // القديمة (2): الادخار = بنود معرّفها «saving» أو isSaving === true فقط؛ البندان المضافان يحملان isSaving:false
  const oldSaving = (c) => c.isSaving === true || (c.isSaving !== false && c.id === 'saving');
  assert.equal(s.items.filter(oldSaving).reduce((a, i) => a + i.paid, 0), 0);
});

test('التصنيف: الادخار والطوارئ والجمعية والطارئ واختيار المستخدم', () => {
  assert.equal(itemFund({ id: 'c1', name: 'الادخار', isSaving: false }), 'saving');
  assert.equal(itemFund({ id: 'c2', name: 'صندوق الطوارئ' }), 'emergency');
  assert.equal(itemFund({ id: 'c3', name: 'احتياطي' }), 'emergency');
  assert.equal(itemFund({ id: 'jamiya', name: 'الجمعية' }), 'expense');
  assert.equal(itemFund({ id: 'c4', name: 'جمعية الادخار' }), 'expense'); // الجمعية ليست ادخاراً نقدياً متاحاً
  assert.equal(itemFund({ id: 'emergency', name: 'طارئ' }), 'expense'); // مصروف غير متوقع، لا صندوق
  assert.equal(itemFund({ id: 'saving', name: 'الادخار' }), 'saving');
  assert.equal(itemFund({ id: 'saving', name: 'x', isSaving: false }), 'expense');
  assert.equal(itemFund({ id: 'c5', name: 'ذهب', isSaving: true }), 'saving');
  assert.equal(itemFund({ id: 'c6', name: 'الادخار', fund: 'expense' }), 'expense'); // الاختيار الصريح أولاً
  assert.equal(itemFund({ id: 'c7', name: 'محفظة', fund: 'emergency' }), 'emergency');
});

test('مخصص ادخار دون تنفيذ التحويل: الادخار الفعلي صفر، وتذكير قبل الراتب', () => {
  const m = novMonth();
  m.transactions = m.transactions.filter((t) => t.catId !== 'c_sav');
  const s = S(m);
  assert.equal(s.saving, 0); assert.equal(s.emergency, 100); assert.equal(s.held, 100);
  assert.equal(s.balance, 63.567);
  const st = { ...novStore(), months: [m] };
  assert.ok(!keys(computeConditions(st, { y: 2026, m: 12, d: 11 })).includes('saveMiss:2026-11:c_sav'), 'لا تذكير قبل 5 أيام من الراتب');
  assert.ok(keys(computeConditions(st, { y: 2026, m: 12, d: 19 })).includes('saveMiss:2026-11:c_sav'));
});

test('السحب من صندوق الطوارئ يعيد المبلغ للرصيد ويُنقص المحتجز', () => {
  const m = novMonth();
  m.transactions.push(tx('c_emg', 30, { type: 'withdrawal' }));
  const s = S(m);
  assert.equal(s.emergency, 70); assert.equal(s.held, 120);
  assert.equal(s.paid, 748.332); assert.equal(s.balance, 43.567);
  assert.equal(s.consumption, 628.332, 'الاستهلاك لا يتغير');
  assert.equal(s.withdrawals, 30);
  assert.deepEqual(checkSummary(s), []);
});

test('التحويل بين الحسابات الشخصية لا يُحتسب مصروفاً ولا يُكرَّر', () => {
  const m = novMonth();
  m.transactions.push({ id: 'tr1', type: 'transfer', catId: null, account: 'salary', to: 'applepay', amount: 200, date: '2026-12-01', created: 1 });
  const s = S(m);
  assert.equal(s.paid, EXPECTED.paid); assert.equal(s.balance, EXPECTED.balance); assert.equal(s.orphanPaid, 0);
  assert.equal(s.transfers, 200); assert.equal(netOutflow(m), EXPECTED.paid);
  assert.equal(txSignedB(m.transactions.at(-1)), 0);
  assert.deepEqual(checkSummary(s), []);
});

test('الاسترجاع يُنقص مصروف البند والاستهلاك', () => {
  const m = novMonth();
  m.transactions.push(tx('food', 4.5, { type: 'refund' }));
  const s = S(m);
  assert.equal(s.items.find((i) => i.id === 'food').paid, 90);
  assert.equal(s.consumption, 623.832); assert.equal(s.balance, 18.067);
});

test('الدخل الإضافي والرصيد المرحّل الموجب والسالب', () => {
  const m = novMonth();
  m.incomes.push({ id: 'i3', name: 'مكافأة', amount: 100, date: '2026-12-01' });
  let s = S(m);
  assert.equal(s.totalIncome, 891.899); assert.equal(s.afterAllocations, 10.899); assert.equal(s.balance, 113.567);
  m.carryIn = 25.5; s = S(m);
  assert.equal(s.available, 917.399); assert.equal(s.afterAllocations, 36.399); assert.equal(s.balance, 139.067);
  assert.equal(s.totalIncome, 891.899, 'المرحّل لا يدخل في إجمالي الدخل');
  m.carryIn = -40; s = S(m);
  assert.equal(s.available, 851.899); assert.equal(s.afterAllocations, -29.101); assert.equal(s.balance, 73.567);
  assert.equal(closingBalance(m), s.balance);
  assert.deepEqual(checkSummary(s), []);
});

test('تجاوز المصروفات للمخصصات: يظهر في الرصيد والمتبقي من المخصصات لا في «المتبقي بعد المخصصات»', () => {
  const m = novMonth();
  m.transactions.push(tx('fun', 60));
  const s = S(m);
  assert.equal(s.afterAllocations, -89.101);
  assert.equal(s.allocRemaining, 42.668); assert.equal(s.balance, -46.433);
  assert.equal(s.items.find((i) => i.id === 'fun').remaining, -31.82);
});

test('تعديل عملية أو حذفها يعيد الحساب فوراً', () => {
  const m = novMonth();
  const i = m.transactions.findIndex((t) => t.catId === 'c_emg');
  m.transactions[i] = { ...m.transactions[i], amount: 80 };
  let s = S(m);
  assert.equal(s.emergency, 80); assert.equal(s.held, 130); assert.equal(s.balance, 33.567);
  m.transactions.splice(i, 1); s = S(m);
  assert.equal(s.emergency, 0); assert.equal(s.balance, 113.567); assert.equal(pct2(s.savingRate), '6.31٪');
});

test('المخصصات أكبر من المتاح: تنبيه، والتغطية أقل من 100٪', () => {
  const s = S(novMonth());
  assert.equal(s.overAllocated, true);
  const c = computeConditions(novStore(), { y: 2026, m: 12, d: 11 });
  const a = c.find((x) => x.key === 'alloc:2026-11');
  assert.ok(a); assert.match(a.desc, /89\.101/); assert.match(a.desc, /89\.89٪/);
  const ok = novStore(); ok.months[0].salary = 900;
  assert.ok(!keys(computeConditions(ok, { y: 2026, m: 12, d: 11 })).some((x) => x.startsWith('alloc:')));
});

test('حد السيولة الآمنة يحدده المستخدم (معطّل افتراضياً)', () => {
  assert.ok(!keys(computeConditions(novStore(), { y: 2026, m: 12, d: 11 })).some((x) => x.startsWith('liquidity:')));
  const st = novStore(); st.settings.safeBalance = 20;
  assert.ok(keys(computeConditions(st, { y: 2026, m: 12, d: 11 })).includes('liquidity:2026-11'));
  st.settings.safeBalance = 13.567;
  assert.ok(!keys(computeConditions(st, { y: 2026, m: 12, d: 11 })).includes('liquidity:2026-11'), 'المساوي ليس انخفاضاً');
});

test('اكتشاف العمليات المكررة', () => {
  const m = novMonth();
  assert.equal(findDuplicates(m).length, 0);
  m.transactions.push(tx('ration', 5, { created: 1000 }), tx('ration', 5, { created: 1000 + 60000 }));
  assert.equal(findDuplicates(m).length, 1);
  m.transactions.push(tx('ration', 5, { created: 1000 + 60000 * 60 })); // بعد ساعة: عملية مستقلة على الأرجح
  assert.equal(findDuplicates(m).length, 1);
  const st = { ...novStore(), months: [m] };
  assert.ok(computeConditions(st, { y: 2026, m: 12, d: 11 }).some((x) => x.kind === 'dup'));
});

test('دورة الراتب تمتد بين شهرين: راتب نوفمبر هو الدورة الجارية في ديسمبر', () => {
  const st = novStore();
  assert.equal(currentCycle(st, '2026-12-11').id, 'nov');
  st.months.push({ ...novMonth(), id: 'dec', period: '2026-12', transactions: [], incomes: [] });
  // سجل ديسمبر موجود، لكن 11 ديسمبر ما زال ضمن دورة راتب نوفمبر (23 نوفمبر – 22 ديسمبر)
  assert.equal(currentCycle(st, '2026-12-11').id, 'nov');
  assert.equal(currentCycle(st, '2026-12-22').id, 'nov');
  assert.equal(currentCycle(st, '2026-12-23').id, 'dec');
  assert.equal(currentCycle(st, '2026-11-30').id, 'nov');
  const s = monthSummary(novMonth(), TODAY, { current: true });
  assert.equal(s.isCurrent, true); assert.equal(s.isPast, false);
  // التنبيهات تُحسب لدورة نوفمبر (لا لشهر ديسمبر الميلادي غير الموجود)
  assert.ok(keys(computeConditions(novStore(), { y: 2026, m: 12, d: 11 })).includes('alloc:2026-11'));
});

test('مطابقة المؤشرات تكشف أي تعارض', () => {
  const s = S(novMonth());
  assert.deepEqual(checkSummary({ ...s, balance: s.balance + 1 }), ['الرصيد الفعلي = المتاح − صافي الخارج', 'المتوقع = الرصيد − غير المصروف من المخصصات']);
  assert.deepEqual(checkSummary({ ...s, planned: s.planned + 1, afterAllocations: s.afterAllocations - 1, allocRemaining: s.allocRemaining + 1 }).includes('مجموع مخصصات البنود = إجمالي المخصصات'), true);
});

test('التوافق: العمليات القديمة بلا نوع = مصروف، والنسخ الاحتياطي يقبل التحويل الداخلي', () => {
  const m = novMonth();
  assert.ok(m.transactions.every((t) => t.type === undefined));
  m.transactions.push({ id: 'tr1', type: 'transfer', catId: null, account: 'salary', to: 'applepay', amount: 10, date: '2026-12-01', created: 1 });
  const st = { ...novStore(), months: [m] };
  const r = validateBackup(JSON.stringify({ app: 'salary-tracker-omr', version: 6, data: st }));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  // التقرير السنوي يجمع الادخار والطوارئ معاً بالمعادلة نفسها
  assert.equal(annualSeries(st, '2026-11', 1).rows[0].saved, 150);
});
