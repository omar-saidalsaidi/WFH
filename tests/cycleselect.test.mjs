// اختيار الدورة المعروضة تلقائياً حسب دورة الراتب (23 إلى 22) لا الشهر الميلادي — ديسمبر 2026
// القيم المتوقعة مكتوبة يدوياً من التقويم: 23 نوفمبر 2026 اثنين، 23 ديسمبر 2026 أربعاء، 23 يناير 2027 سبت (يُقدَّم الراتب إلى الخميس 21 يناير).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cyclePeriodOf, cycleRange } from '../src/schedule.js';
import { currentCycle, openOnCurrentCycle, cycleStatus, monthSummary, cycleOpts } from '../src/finance.js';
import { referenceTotals, runAudit } from '../src/integrity.js';
import { novMonth, novStore, EXPECTED } from './fixtures/nov2026.mjs';

const BEFORE = { payDay: 23, payShift: 'before', holidays: [] };
const NONE = { payDay: 23, payShift: 'none', holidays: [] };

test('التواريخ الخمسة المطلوبة: الدورة حسب قاعدة الصرف المؤكدة (الجمعة/السبت ⇐ الخميس السابق)', () => {
  assert.equal(cyclePeriodOf('2026-12-16', BEFORE), '2026-11');
  assert.equal(cyclePeriodOf('2026-12-22', BEFORE), '2026-11');
  assert.equal(cyclePeriodOf('2026-12-23', BEFORE), '2026-12');
  assert.equal(cyclePeriodOf('2027-01-23', BEFORE), '2027-01');
  // 23 يناير 2027 سبت ⇒ راتب يناير يُصرف الخميس 21 يناير، فيوم 22 يناير يقع في دورة يناير لا ديسمبر
  assert.equal(cycleRange('2026-12', BEFORE).end, '2027-01-20');
  assert.equal(cyclePeriodOf('2027-01-20', BEFORE), '2026-12');
  assert.equal(cyclePeriodOf('2027-01-21', BEFORE), '2027-01');
  assert.equal(cyclePeriodOf('2027-01-22', BEFORE), '2027-01');
});

test('بلا تعديل للعطل: 22 يناير 2027 في دورة ديسمبر كما في الجدول الأصلي', () => {
  assert.equal(cyclePeriodOf('2026-12-16', NONE), '2026-11');
  assert.equal(cyclePeriodOf('2026-12-22', NONE), '2026-11');
  assert.equal(cyclePeriodOf('2026-12-23', NONE), '2026-12');
  assert.equal(cyclePeriodOf('2027-01-22', NONE), '2026-12');
  assert.equal(cyclePeriodOf('2027-01-23', NONE), '2027-01');
});

const blank = (id, period, label) => ({ ...novMonth(), id, period, label, transactions: [], incomes: [] });
const multi = (activeId, settings = BEFORE) => {
  const st = novStore();
  st.settings = { ...st.settings, ...settings };
  st.months = [blank('oct', '2026-10', 'راتب أكتوبر'), novMonth(), blank('dec', '2026-12', 'راتب ديسمبر'), blank('jan', '2027-01', 'راتب يناير')];
  st.activeId = activeId;
  return st;
};

test('الفتح يعرض الدورة الجارية حتى لو كان آخر سجل مفتوح أو منشأ هو ديسمبر', () => {
  const cases = [['2026-12-16', 'nov'], ['2026-12-22', 'nov'], ['2026-12-23', 'dec'], ['2027-01-20', 'dec'], ['2027-01-22', 'jan'], ['2027-01-23', 'jan']];
  for (const [day, want] of cases) {
    const st = multi('dec');
    const before = JSON.stringify(st.months);
    const out = openOnCurrentCycle(st, day);
    assert.equal(out.activeId, want, day);
    assert.equal(JSON.stringify(out.months), before, `${day}: لا يتغير أي سجل`);
    assert.equal(out.months.length, 4, `${day}: لا يُنشأ سجل`);
  }
});

test('بلا تعديل للعطل: 22 يناير 2027 يفتح على ديسمبر', () => {
  assert.equal(openOnCurrentCycle(multi('nov', NONE), '2027-01-22').activeId, 'dec');
  assert.equal(openOnCurrentCycle(multi('nov', NONE), '2027-01-23').activeId, 'jan');
});

test('لا يوجد سجل لديسمبر: يبقى نوفمبر هو الجاري بعد 23 ديسمبر، ولا يُنشأ سجل', () => {
  const st = novStore();
  st.settings = { ...st.settings, ...BEFORE };
  const out = openOnCurrentCycle(st, '2026-12-28');
  assert.equal(out.activeId, 'nov');
  assert.equal(out.months.length, 1);
  assert.equal(out, st, 'نفس الكائن: لا تغيير إطلاقاً');
});

test('حالة كل سجل: الجارية / لم يبدأ بعد / سابقة', () => {
  const st = multi('dec');
  const s = (id) => cycleStatus(st, st.months.find((m) => m.id === id), '2026-12-16');
  assert.deepEqual(['oct', 'nov', 'dec', 'jan'].map(s), ['past', 'current', 'future', 'future']);
});

test('مؤشرات نوفمبر لا تتغير بوجود سجلات أخرى أو باختلاف السجل المعروض (المحرك يحسب أي دورة)', () => {
  for (const active of ['oct', 'nov', 'dec']) {
    const st = openOnCurrentCycle(multi(active), '2026-12-16');
    const nov = st.months.find((m) => m.id === 'nov');
    const opts = cycleOpts(st, nov, '2026-12-16');
    assert.equal(opts.current, true);
    assert.deepEqual(opts.cycle, { start: '2026-11-23', end: '2026-12-22', next: '2026-12-23', days: 30 });
    const s = monthSummary(nov, '2026-12-16', opts);
    for (const k of ['totalIncome', 'available', 'planned', 'paid', 'afterAllocations', 'balance', 'allocRemaining']) assert.equal(s[k], EXPECTED[k], k);
    // الحساب المرجعي المستقل من العمليات الخام يطابق
    const ref = referenceTotals(nov);
    assert.equal(ref.balance, EXPECTED.balance);
    assert.equal(ref.paid, EXPECTED.paid);
  }
});

test('الفحص الذاتي يشمل كل الدورات المحفوظة لا الجارية فقط', () => {
  const st = multi('dec');
  st.months[0].transactions = [{ id: 'o1', catId: st.months[0].categories[0].id, amount: 5, date: '2026-10-25', card: 'salary' }];
  const r = runAudit(st, '2026-12-16');
  const labels = JSON.stringify(r);
  assert.ok(labels.includes('راتب أكتوبر') || labels.includes('oct'), 'سجل أكتوبر مفحوص');
  assert.equal(currentCycle(st, '2026-12-16').id, 'nov');
});
