// دورة الراتب (23 ← 22 مع تقديم الموعد عند العطل) والسلف المستلمة
import test from 'node:test';
import assert from 'node:assert/strict';
import { cycleRange, cyclePeriodOf, payDateFor, allowedRange, salaryCountdown, iso } from '../src/schedule.js';
import { currentCycle, monthSummary, checkSummary, closingBalance, cycleOpts } from '../src/finance.js';
import { normalizeSettings } from '../src/data.js';
import { computeConditions } from '../src/notifications.js';
import { novMonth, novStore, EXPECTED } from './fixtures/nov2026.mjs';

const S = { payDay: 23 }; // الافتراضي: يُقدَّم إلى يوم العمل السابق

test('دورة راتب نوفمبر 2026: من 23 نوفمبر إلى 22 ديسمبر', () => {
  assert.deepEqual(cycleRange('2026-11', S), { start: '2026-11-23', end: '2026-12-22', next: '2026-12-23', days: 30 });
  for (const [d, p] of [['2026-11-22', '2026-10'], ['2026-11-23', '2026-11'], ['2026-12-14', '2026-11'], ['2026-12-22', '2026-11'], ['2026-12-23', '2026-12']]) {
    assert.equal(cyclePeriodOf(d, S), p, d);
  }
});

test('موعد يصادف الجمعة أو السبت يُقدَّم إلى الخميس', () => {
  assert.equal(iso(payDateFor(2026, 10, S)), '2026-10-22', '23 أكتوبر 2026 جمعة');
  assert.equal(iso(payDateFor(2027, 1, S)), '2027-01-21', '23 يناير 2027 سبت');
  assert.equal(iso(payDateFor(2026, 12, S)), '2026-12-23', '23 ديسمبر 2026 أربعاء: بلا تعديل');
  // دورة ديسمبر تنتهي قبل الموعد المقدَّم ليناير
  assert.deepEqual(cycleRange('2026-12', S), { start: '2026-12-23', end: '2027-01-20', next: '2027-01-21', days: 29 });
  assert.equal(cyclePeriodOf('2027-01-21', S), '2027-01');
  assert.equal(cyclePeriodOf('2027-01-20', S), '2026-12');
});

test('خيار التأجيل وخيار بلا تعديل', () => {
  assert.equal(iso(payDateFor(2027, 1, { payDay: 23, payShift: 'after' })), '2027-01-24', 'السبت ← الأحد');
  assert.equal(iso(payDateFor(2026, 10, { payDay: 23, payShift: 'after' })), '2026-10-25', 'الجمعة ← الأحد');
  assert.equal(iso(payDateFor(2027, 1, { payDay: 23, payShift: 'none' })), '2027-01-23');
});

test('العطل الرسمية التي يضيفها المستخدم', () => {
  // الخميس 22 أكتوبر عطلة رسمية: يُقدَّم الموعد إلى الأربعاء 21
  assert.equal(iso(payDateFor(2026, 10, { payDay: 23, holidays: ['2026-10-22'] })), '2026-10-21');
  // عطلة رسمية في يوم عمل عادي
  assert.equal(iso(payDateFor(2026, 11, { payDay: 23, holidays: ['2026-11-23'] })), '2026-11-22', 'الأحد 22 نوفمبر يوم عمل');
});

test('العد التنازلي يستخدم الموعد بعد التعديل', () => {
  const c = salaryCountdown({ y: 2026, m: 12, d: 14 }, S);
  assert.equal(c.daysLeft, 9); assert.equal(iso(c.next), '2026-12-23');
  const j = salaryCountdown({ y: 2027, m: 1, d: 1 }, S);
  assert.equal(iso(j.next), '2027-01-21'); assert.equal(j.daysLeft, 20); assert.equal(j.shifted, true);
  const after = salaryCountdown({ y: 2027, m: 1, d: 22 }, S);
  assert.equal(iso(after.prev), '2027-01-21'); assert.equal(iso(after.next), '2027-02-23');
});

test('الدورة الجارية تتبع موعد الصرف لا الشهر الميلادي', () => {
  const st = novStore();
  st.months.push({ ...novMonth(), id: 'dec', period: '2026-12', transactions: [], incomes: [] });
  assert.equal(currentCycle(st, '2026-12-14').id, 'nov');
  assert.equal(currentCycle(st, '2026-12-23').id, 'dec');
  assert.equal(currentCycle(st, '2027-01-20').id, 'dec');
  // سجل واحد فقط أحدث من الدورة: يُستخدم الشهر الميلادي احتياطاً (توافق مع البيانات السابقة)
  const only = { ...novStore(), months: [{ ...novMonth(), id: 'x', period: '2026-11' }] };
  assert.equal(currentCycle(only, '2026-11-05').id, 'x');
});

test('تواريخ الدخل المسموحة: الشهر الميلادي ودورة الراتب معاً', () => {
  const r = allowedRange('2026-11', S);
  assert.equal(r.min, '2026-11-01', 'لا يرفض دخلاً سابقاً مسجلاً في بداية نوفمبر');
  assert.equal(r.max, '2026-12-22', '14 ديسمبر مسموح لراتب نوفمبر');
  assert.ok('2026-12-14' >= r.min && '2026-12-14' <= r.max);
  assert.ok('2026-12-23' > r.max, 'يوم الراتب التالي يتبع الدورة التالية');
});

test('وتيرة الصرف تُقاس بأيام دورة الراتب', () => {
  const st = novStore();
  const o = cycleOpts(st, novMonth(), '2026-12-14');
  assert.equal(o.current, true); assert.equal(o.cycle.days, 30);
  const s = monthSummary(novMonth(), '2026-12-14', o);
  assert.equal(s.paceDay, 22, '14 ديسمبر هو اليوم 22 من الدورة'); assert.equal(s.paceLen, 30);
  // المؤشرات المرجعية لا تتغير بإضافة نطاق الدورة
  for (const k of ['totalIncome', 'available', 'planned', 'paid', 'afterAllocations', 'balance', 'allocRemaining', 'saving', 'emergency', 'held', 'consumption']) {
    assert.equal(s[k], EXPECTED[k], k);
  }
});

const withLoan = (amount = 100) => {
  const m = novMonth();
  m.incomes.push({ id: 'loan1', name: 'سلفة من أخي', amount, date: '2026-12-14', kind: 'loan', recurring: false, debtId: 'd1' });
  return m;
};

test('السلفة تزيد الرصيد المتاح ولا تُحسب دخلاً', () => {
  const base = monthSummary(novMonth(), '2026-12-14', { current: true });
  const s = monthSummary(withLoan(100), '2026-12-14', { current: true });
  assert.equal(s.totalIncome, base.totalIncome, 'إجمالي الدخل بلا تغيير');
  assert.equal(s.extraIncome, base.extraIncome);
  assert.equal(s.borrowed, 100);
  assert.equal(s.available, 891.899);
  assert.equal(s.balance, 113.567);
  assert.equal(s.afterAllocations, 10.899);
  assert.equal(s.savingRate, base.savingRate, 'نسبة الادخار على الدخل الحقيقي فقط');
  assert.deepEqual(checkSummary(s), []);
  assert.equal(closingBalance(withLoan(100)), 113.567, 'الرصيد المرحّل يشمل السلفة');
  assert.equal(base.borrowed, 0);
});

test('السلفة تُزيل تنبيه العجز ولا تولّد تنبيه عدم تطابق', () => {
  const st = novStore();
  st.months = [withLoan(100)];
  const keys = computeConditions(st, { y: 2026, m: 12, d: 14 }).map((c) => c.key);
  assert.ok(!keys.includes('mismatch:2026-11'));
  assert.ok(!keys.includes('alloc:2026-11'), 'المتاح 891.899 يغطي المخصصات 881');
});

test('إعدادات دورة الراتب: قيم افتراضية وتنقية', () => {
  const d = normalizeSettings(undefined);
  assert.equal(d.payShift, 'before'); assert.deepEqual(d.holidays, []);
  const s = normalizeSettings({ payShift: 'x', holidays: ['2026-11-18', 'bad', '2026-11-18', 5, '2026-01-01'] });
  assert.equal(s.payShift, 'before');
  assert.deepEqual(s.holidays, ['2026-01-01', '2026-11-18']);
  assert.deepEqual(normalizeSettings(s), s);
});
