// عملية محسوبة مرتين بعد إعادة التصنيف (ديسمبر 2026)
// السيناريو: مصروف 50 ر.ع على «الوجبات الصحية» (29 نوفمبر)، ثم أُعيد تسجيله على «أكل» (16 ديسمبر)، ثم حُذف البند الأصلي.
// في الإصدارات القديمة كان حذف بند له عمليات يؤرشفه وتبقى عملياته محسوبة ⇒ 50 ر.ع محسوبة مرتين.
// القيم المتوقعة محسوبة يدوياً من بيانات نوفمبر المرجعية: الأموال المتاحة 791.899، صافي المصروفات 778.332، الرصيد 13.567.
//   بالتكرار: المصروفات 778.332 + 50 + 50 = 878.332 ⇒ الرصيد 791.899 − 878.332 = −86.433
//   بعد التصحيح: 828.332 ⇒ الرصيد −36.433 (= 13.567 − 50: مصروف واحد حقيقي)
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthSummary, checkSummary } from '../src/finance.js';
import { findReentries, resolveReentry, editTx, deleteItem, monthHealth } from '../src/ledger.js';
import { referenceTotals, runAudit } from '../src/integrity.js';
import { novMonth, novStore } from './fixtures/nov2026.mjs';

const T = Date.UTC(2026, 10, 29, 8);
const meals = { id: 'meals', name: 'الوجبات الصحية', group: 'temp', budget: 50, account: 'card1' };
const orig = { id: 'm1', catId: 'meals', amount: 50, date: '2026-11-29', note: 'اشتراك', account: 'card1', created: T };
const re = { id: 'm2', catId: 'food', amount: 50, date: '2026-12-16', note: '', account: 'applepay', created: T + 17 * 86400000 };
const OPTS = { current: true, cycle: { start: '2026-11-23', end: '2026-12-22', next: '2026-12-23', days: 30 } };
const sum = (m) => monthSummary(m, '2026-12-16', OPTS);
const foodPaid = (m) => sum(m).items.find((i) => i.id === 'food').paid;

const doubled = (how = 'archived') => {
  const m = novMonth();
  m.categories = how === 'deleted' ? m.categories : [...m.categories, { ...meals, archived: how === 'archived' }];
  m.transactions = [...m.transactions, { ...orig }, { ...re }];
  return m;
};

test('الحالة قبل التصحيح: المبلغ محسوب مرتين (الرصيد −86.433)', () => {
  for (const how of ['archived', 'deleted']) {
    const m = doubled(how);
    assert.equal(sum(m).paid, 878.332, how);
    assert.equal(sum(m).balance, -86.433, how);
    assert.equal(referenceTotals(m).balance, -86.433, how);
  }
});

test('الكشف: بند مؤرشف أو محذوف + المبلغ نفسه على بند ظاهر أُدخل بعده', () => {
  for (const how of ['archived', 'deleted']) {
    const r = findReentries(doubled(how));
    assert.equal(r.length, 1, how);
    assert.equal(r[0].orig.id, 'm1');
    assert.equal(r[0].re.id, 'm2');
    assert.equal(r[0].kind, 'hidden');
  }
  // فحص «متشابهة» القديم لم يكن يكتشفها (بندان مختلفان وملاحظتان مختلفتان)
  assert.equal(monthHealth(doubled()).similar.some((g) => g.some((t) => t.id === 'm1') && g.some((t) => t.id === 'm2')), false);
  assert.equal(monthHealth(doubled()).reentries.length, 1);
});

test('الفحص الشامل يعرضها خطأً في الدورة الصحيحة', () => {
  const st = novStore();
  st.months = [doubled()];
  const a = runAudit(st, '2026-12-16');
  const x = a.issues.find((i) => i.code === 'reentry');
  assert.ok(x);
  assert.equal(x.level, 'error');
  assert.equal(x.monthId, 'nov');
  assert.equal(a.months[0].reentries, 1);
});

test('التصحيح بإبقاء الأصلية: تُنقل بمعرّفها وتاريخها إلى «أكل» وتُحذف المُعاد تسجيلها', () => {
  const r = resolveReentry(doubled(), 'm1', 'm2', 'orig', T + 30 * 86400000);
  assert.equal(r.ok, true);
  const m = r.month;
  assert.equal(m.transactions.length, novMonth().transactions.length + 1);
  const kept = m.transactions.find((t) => t.id === 'm1');
  assert.equal(kept.catId, 'food');
  assert.equal(kept.date, '2026-11-29');
  assert.equal(kept.created, T);
  assert.equal(kept.amount, 50);
  assert.equal(m.transactions.some((t) => t.id === 'm2'), false);
  assert.equal(sum(m).paid, 828.332);
  assert.equal(sum(m).balance, -36.433);
  assert.equal(referenceTotals(m).balance, -36.433);
  assert.equal(foodPaid(m), 144.5); // 94.5 + 50
  assert.deepEqual(checkSummary(sum(m)), []);
  assert.equal(findReentries(m).length, 0);
});

test('التصحيح بإبقاء المُعاد تسجيلها: تُحذف الأصلية فقط', () => {
  const r = resolveReentry(doubled('deleted'), 'm1', 'm2', 're');
  assert.equal(r.ok, true);
  assert.equal(r.month.transactions.some((t) => t.id === 'm1'), false);
  assert.equal(r.month.transactions.find((t) => t.id === 'm2').catId, 'food');
  assert.equal(sum(r.month).balance, -36.433);
  assert.equal(foodPaid(r.month), 144.5);
});

test('لا يُصحَّح زوج مختلف المبلغ أو بمعرّف غير موجود', () => {
  const m = doubled();
  m.transactions = m.transactions.map((t) => (t.id === 'm2' ? { ...t, amount: 50.001 } : t));
  assert.equal(resolveReentry(m, 'm1', 'm2').ok, false);
  assert.equal(resolveReentry(doubled(), 'm1', 'zzz').ok, false);
});

test('لا إنذار كاذب: دفعتان مستقلتان على بند ظاهر، أو المُعاد تسجيلها أقدم، أو زوج أكّد المستخدم استقلاله', () => {
  const m = novMonth();
  m.transactions = [...m.transactions, { ...orig, catId: 'food' }, { ...re }];
  assert.equal(findReentries(m).length, 0);
  const older = doubled();
  older.transactions = older.transactions.map((t) => (t.id === 'm2' ? { ...t, created: T - 1000 } : t));
  assert.equal(findReentries(older).length, 0);
  assert.equal(findReentries(doubled(), ['m1>m2']).length, 0);
});

test('مسار النقل: إعادة التسجيل ثم نقل الأصلية إلى «أكل» ثم حذف البند الفارغ ⇒ يُكشف كتنبيه', () => {
  let m = novMonth();
  m.categories = [...m.categories, { ...meals }];
  m.transactions = [...m.transactions, { ...orig }, { ...re }];
  m = editTx(m, 'm1', { catId: 'food' }, T + 20 * 86400000).month;
  m = deleteItem(m, 'meals', 'move', 'food').month;
  assert.equal(sum(m).balance, -86.433); // ما زال محسوباً مرتين
  const r = findReentries(m);
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, 'moved');
  assert.equal(sum(resolveReentry(m, r[0].orig.id, r[0].re.id, 'orig').month).balance, -36.433);
});

test('النقل الصحيح (بلا إعادة تسجيل) لا يُنتج تكراراً ولا إنذاراً', () => {
  let m = novMonth();
  m.categories = [...m.categories, { ...meals }];
  m.transactions = [...m.transactions, { ...orig }];
  const before = sum(m).balance;
  m = editTx(m, 'm1', { catId: 'food' }, T + 1).month;
  m = deleteItem(m, 'meals', 'move', 'food').month;
  assert.equal(sum(m).balance, before);
  assert.equal(sum(m).balance, -36.433);
  assert.equal(m.transactions.filter((t) => t.amount === 50 && t.catId === 'food').length, 1);
  assert.equal(findReentries(m).length, 0);
});
