// اختبارات القبول: إدارة البنود والعمليات، سلامة البيانات، سجل التدقيق والتراجع، ومعادلة التوقع
import test from 'node:test';
import assert from 'node:assert/strict';
import { editTx, moveItemTxs, deleteItem, mergeItems, moveBudget, assignOrphans, moveTxToMonth, monthHealth, monthSig } from '../src/ledger.js';
import { entryFor, addEntry, undoEntry } from '../src/audit.js';
import { monthSummary, checkSummary, toBaisa } from '../src/finance.js';
import { normalizeStore } from '../src/data.js';
import { novMonth, novStore, EXPECTED } from './fixtures/nov2026.mjs';

const TODAY = '2026-12-16';
const S = (m) => monthSummary(m, TODAY, { current: true });
const ids = (m) => m.transactions.map((t) => t.id).sort();
const meal = (m) => {
  // سيناريو التقرير: بند «اشتراك الوجبات الصحية» وعمليتان بقيمة 50
  m.categories.push({ id: 'meal', name: 'اشتراك الوجبات الصحية', group: 'daily', budget: 50, account: 'applepay' });
  m.transactions.push({ id: 'meal1', catId: 'meal', account: 'applepay', amount: 50, date: '2026-11-29', note: 'اشتراك', created: Date.parse('2026-11-29T10:00:00Z') });
  return m;
};

test('نقل مصروف 50 بين بندين لا يغير إجمالي المصروفات ولا ينشئ عملية جديدة', () => {
  const m = meal(novMonth());
  const before = S(m);
  const r = editTx(m, 'meal1', { catId: 'food' });
  assert.ok(r.ok && r.moved);
  const after = S(r.month);
  assert.equal(after.paid, before.paid);
  assert.equal(after.balance, before.balance);
  assert.deepEqual(ids(r.month), ids(m), 'المعرّفات نفسها: لا تكرار');
  const t = r.month.transactions.find((x) => x.id === 'meal1');
  assert.equal(t.catId, 'food'); assert.equal(t.created, m.transactions.find((x) => x.id === 'meal1').created);
  assert.equal(after.items.find((i) => i.id === 'meal').paid, 0);
  assert.equal(after.items.find((i) => i.id === 'food').paid, before.items.find((i) => i.id === 'food').paid + 50);
  assert.deepEqual(checkSummary(after), []);
});

test('إعادة تسمية بند لا تؤثر على الحسابات', () => {
  const m = novMonth();
  const r = { ...m, categories: m.categories.map((c) => (c.id === 'food' ? { ...c, name: 'مطاعم' } : c)) };
  const a = S(m), b = S(r);
  for (const k of ['paid', 'planned', 'balance', 'afterAllocations', 'allocRemaining', 'forecast', 'held', 'consumption']) assert.equal(b[k], a[k], k);
});

test('نقل مخصص بين بندين لا يغير إجمالي المخصصات', () => {
  const m = novMonth();
  const r = moveBudget(m, 'fun', 'food', 10.5);
  assert.ok(r.ok);
  assert.equal(S(r.month).planned, S(m).planned);
  assert.equal(r.month.categories.find((c) => c.id === 'food').budget, m.categories.find((c) => c.id === 'food').budget + 10.5);
  assert.equal(moveBudget(m, 'fun', 'food', 99999).ok, false, 'لا يتجاوز مخصص المصدر');
  assert.equal(moveBudget(m, 'fun', 'fun', 1).ok, false);
});

test('حذف عملية وتعديل قيمتها ينعكسان على كل المؤشرات', () => {
  const m = meal(novMonth());
  const base = S(m);
  const del = S({ ...m, transactions: m.transactions.filter((t) => t.id !== 'meal1') });
  assert.equal(del.paid, (toBaisa(base.paid) - 50000) / 1000);
  assert.equal(del.balance, (toBaisa(base.balance) + 50000) / 1000);
  const ed = S(editTx(m, 'meal1', { amount: 35.25 }).month);
  assert.equal(ed.paid, (toBaisa(base.paid) - 14750) / 1000);
  assert.equal(ed.items.find((i) => i.id === 'meal').paid, 35.25);
  assert.deepEqual(checkSummary(ed), []);
  assert.equal(editTx(m, 'meal1', { amount: 0 }).ok, false);
});

test('حذف بند له عمليات: نقل أو أرشفة أو حذف صريح، بلا عمليات يتيمة', () => {
  const m = meal(novMonth());
  const base = S(m);
  const mv = deleteItem(m, 'meal', 'move', 'food');
  assert.ok(mv.ok && mv.count === 1);
  assert.ok(!mv.month.categories.some((c) => c.id === 'meal'));
  assert.equal(monthHealth(mv.month).orphans.length, 0);
  assert.equal(S(mv.month).paid, base.paid, 'النقل لا يغير صافي المصروفات');
  assert.equal(S(mv.month).planned, (toBaisa(base.planned) - 50000) / 1000, 'مخصص البند المحذوف يخرج من الإجمالي');
  const ar = deleteItem(m, 'meal', 'archive');
  assert.equal(S(ar.month).paid, base.paid); assert.equal(monthHealth(ar.month).archived.length, 1);
  const pg = deleteItem(m, 'meal', 'purge');
  assert.equal(S(pg.month).paid, (toBaisa(base.paid) - 50000) / 1000);
  assert.equal(deleteItem(m, 'meal', 'move', '').ok, false, 'النقل يحتاج بنداً هدفاً');
  assert.equal(deleteItem(m, 'meal').ok, false, 'لا حذف لبند له عمليات دون اختيار صريح');
});

test('دمج بندين: العمليات والمخصص في الهدف، والإجماليات ثابتة', () => {
  const m = meal(novMonth());
  const r = mergeItems(m, 'meal', 'food');
  assert.ok(r.ok);
  const a = S(m), b = S(r.month);
  assert.equal(b.paid, a.paid); assert.equal(b.planned, a.planned);
  assert.equal(r.month.categories.find((c) => c.id === 'food').budget, m.categories.find((c) => c.id === 'food').budget + 50);
});

test('عمليات بلا بند تُكشف وتُسند دون تغيير المجموع', () => {
  const m = novMonth();
  m.transactions.push({ id: 'o1', catId: 'gone', account: 'applepay', amount: 7, date: '2026-12-01', created: 1 });
  assert.equal(monthHealth(m).orphans.length, 1);
  const r = assignOrphans(m, 'fun');
  assert.equal(r.count, 1); assert.equal(monthHealth(r.month).orphans.length, 0);
  assert.equal(S(r.month).paid, S(m).paid);
});

test('سيناريو التقرير: إعادة تسجيل مصروف بند مؤرشف تُكشف ولا تُحذف تلقائياً', () => {
  // المستخدم أرشف البند (حذفه وله عمليات) ثم أنشأ بنداً جديداً وأعاد تسجيل 50 بتاريخ اليوم
  let m = meal(novMonth());
  m = deleteItem(m, 'meal', 'archive').month;
  m.categories.push({ id: 'meal2', name: 'الوجبات الصحية', group: 'daily', budget: 50, account: 'applepay' });
  m.transactions.push({ id: 'meal2tx', catId: 'meal2', account: 'applepay', amount: 50, date: '2026-12-16', note: 'اشتراك', created: Date.parse('2026-12-16T08:00:00Z') });
  const h = monthHealth(m);
  assert.equal(h.archived.length, 1, 'البند المؤرشف وعمليته المحسوبة ظاهران للمراجعة');
  assert.ok(h.similar.some((g) => g.map((t) => t.id).join() === 'meal1,meal2tx'), 'العمليتان معروضتان كمتشابهتين (نفس المبلغ والملاحظة)');
  assert.equal(m.transactions.length, novMonth().transactions.length + 2, 'لم يُحذف شيء');
  assert.deepEqual(checkSummary(S(m)), []);
});

test('العمليات المؤرخة قبل بداية الدورة تُكشف وتُنقل لدورتها دون تكرار', () => {
  const st = novStore();
  st.months[0].transactions.push({ id: 'n22', catId: 'fuel', account: 'applepay', amount: 3, date: '2026-11-22', created: 2 });
  st.months.unshift({ ...novMonth(), id: 'oct', period: '2026-10', label: 'راتب شهر أكتوبر 2026', transactions: [], incomes: [] });
  const h = monthHealth(st.months[1], { payDay: 23 });
  assert.equal(h.range.start, '2026-11-23');
  assert.ok(h.outside.some((t) => t.id === 'n22'));
  const r = moveTxToMonth(st, 'nov', 'n22', 'oct');
  assert.ok(r.ok);
  const all = r.store.months.flatMap((m) => m.transactions.map((t) => t.id)).filter((x) => x === 'n22');
  assert.equal(all.length, 1, 'العملية في دورة واحدة فقط');
});

test('تكرار التحميل والتطبيع لا يكرر العمليات', () => {
  const st = novStore();
  const a = normalizeStore(st), b = normalizeStore(JSON.parse(JSON.stringify(a)));
  assert.equal(b.months[0].transactions.length, st.months[0].transactions.length);
  assert.equal(monthSig(a.months[0]), monthSig(b.months[0]));
});

test('المتوقع لا يحتسب المدفوع مرتين، ولا يطرح تجاوز البند مرة ثانية', () => {
  const m = novMonth();
  const s = S(m);
  const expected = (toBaisa(s.balance) - s.items.reduce((a, i) => a + Math.max(0, toBaisa(i.planned) - toBaisa(i.paid)), 0)) / 1000;
  assert.equal(s.forecast, expected);
  // = الأموال المتاحة − Σ max(المخصص، المدفوع)
  const alt = (toBaisa(s.available) - s.items.reduce((a, i) => a + Math.max(toBaisa(i.planned), toBaisa(i.paid)), 0) - toBaisa(s.orphanPaid)) / 1000;
  assert.equal(s.forecast, alt);
  // دفع مبلغ إضافي على بند لم يبلغ مخصصه لا يغيّر المتوقع (ينقص الرصيد وينقص الباقي بالقدر نفسه)
  const m2 = { ...m, transactions: [...m.transactions, { id: 'x', catId: 'fun', account: 'applepay', amount: 1, date: TODAY, created: 9 }] };
  const fun = s.items.find((i) => i.id === 'fun');
  if (fun.paid + 1 <= fun.planned) assert.equal(S(m2).forecast, s.forecast);
  // المؤشرات المرجعية لنوفمبر لم تتغير
  for (const k of ['balance', 'afterAllocations', 'allocRemaining', 'held', 'consumption']) assert.equal(s[k], EXPECTED[k], k);
});

test('مجموع البنود يطابق الإجماليات بعد سلسلة تعديلات', () => {
  let m = meal(novMonth());
  m = editTx(m, 'meal1', { catId: 'fun', amount: 12.345 }).month;
  m = moveBudget(m, 'food', 'meal', 20).month;
  m = mergeItems(m, 'ration', 'food').month;
  m = deleteItem(m, 'meal', 'move', 'fun').month;
  const s = S(m);
  assert.deepEqual(checkSummary(s), []);
  assert.equal(monthHealth(m).orphans.length, 0);
});

test('سجل التدقيق: التراجع يعيد الشهر، ويُرفض إن تغيّر الشهر بعده', () => {
  const st = novStore();
  const m0 = st.months[0];
  const m1 = editTx(m0, m0.transactions[0].id, { amount: 1 }).month;
  const e = entryFor('تعديل', m0, m1, 1000);
  let log = addEntry([], e);
  const cur = { ...st, months: [m1] };
  const u = undoEntry(cur, log[0]);
  assert.ok(u.ok); assert.equal(monthSig(u.store.months[0]), monthSig(m0));
  const m2 = editTx(m1, m1.transactions[1].id, { amount: 2 }).month;
  assert.equal(undoEntry({ ...st, months: [m2] }, e).ok, false, 'تعديل لاحق يمنع التراجع عن الأقدم');
  assert.equal(undoEntry(cur, { ...e, noUndo: true }).ok, false);
  for (let k = 0; k < 50; k++) log = addEntry(log, entryFor(`x${k}`, m0, m1, k));
  assert.equal(log.length, 30);
});
