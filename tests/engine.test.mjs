// اختبارات انحدار المحرك المالي بعد تعديلات البنود (حذف، دمج، نقل، أرشفة، استعادة)
// كل اختبار هنا يمثل خللاً جذرياً اكتُشف في التدقيق (ديسمبر 2026)، وكُتب قبل الإصلاح ليفشل عليه.
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthSummary, checkSummary, debtStatus, goalStatus, monthAlerts, toBaisa, cycleOpts } from '../src/finance.js';
import { editTx, moveItemTxs, deleteItem, mergeItems, moveBudget } from '../src/ledger.js';
import { analyzeSpending } from '../src/insights.js';
import { foodDay, normalizeCritical } from '../src/critical.js';
import { storeHealth } from '../src/integrity.js';
import { applyToMonth } from '../src/sections.js';
import { novMonth } from './fixtures/nov2026.mjs';

const SET = { payDay: 23 };
const sections = [{ id: 'fixed', name: 'الالتزامات الثابتة' }, { id: 'daily', name: 'يومية' }];
const cats = () => [
  { id: 'rent', name: 'الإيجار', group: 'fixed', budget: 120, account: 'salary' },
  { id: 'loan', name: 'قسط', group: 'fixed', budget: 50, account: 'salary', dueDay: 5 },
  { id: 'food', name: 'أكل', group: 'daily', budget: 80, account: 'applepay' },
  { id: 'rest', name: 'مطاعم', group: 'daily', budget: 40, account: 'applepay' },
  { id: 'sav', name: 'الادخار', group: 'fixed', budget: 50, account: 'salary', fund: 'saving' },
];
let n = 0;
const tx = (catId, amount, date, extra = {}) => ({ id: `e${++n}`, catId, amount, date, note: '', account: 'x', created: Date.parse(`${date}T08:00:00Z`) + n, ...extra });
const month = (id, period, txs, extra = {}) => ({ id, period, label: `راتب ${period}`, salary: 760, carryIn: 0, incomes: [], sections, cards: [], categories: cats(), transactions: txs, ...extra });
const store = (months, extra = {}) => ({ schemaVersion: 6, activeId: months[months.length - 1].id, settings: { ...SET }, debts: [], goals: [], months, ...extra });

// ---------- (1) التحليل السلوكي يعامل الدورة الجارية كأنها منتهية ----------
test('التحليل السلوكي: دورة نوفمبر (23 نوفمبر – 22 ديسمبر) ليست مكتملة يوم 16 ديسمبر', () => {
  const st = store([
    month('oct', '2026-10', [tx('food', 70, '2026-10-25')]),
    month('nov', '2026-11', [tx('food', 30, '2026-11-25')]),
  ]);
  const r = analyzeSpending(st, { today: '2026-12-16' });
  assert.equal(r.completedMonths, 1, 'أكتوبر فقط مكتمل');
  assert.equal(r.summary.period, '2026-10', 'الملخص مبني على آخر دورة مكتملة');
  const food = r.items.find((x) => x.id === 'food');
  assert.ok(food.history.find((h) => h.period === '2026-11'), 'نوفمبر ضمن السجل كدورة جارية');
});

test('التحليل السلوكي: مخصص البند المؤرشف = ما صُرف منه (كما في لوحة التحكم)، لا مخصصه الأصلي', () => {
  const m1 = month('oct', '2026-10', [tx('rest', 10, '2026-10-25')]);
  const m2 = month('sep', '2026-09', [tx('rest', 12, '2026-09-25')]);
  m1.categories = m1.categories.map((c) => (c.id === 'rest' ? { ...c, archived: true } : c));
  const st = store([m2, m1]);
  const r = analyzeSpending(st, { today: '2026-11-25' });
  const rest = r.items.find((x) => x.id === 'rest');
  const s = monthSummary(m1, null);
  assert.equal(rest ? rest.history.find((h) => h.period === '2026-10').planned : 10, s.items.find((i) => i.id === 'rest').planned);
});

test('التحليل السلوكي: دمج «مطاعم» في «أكل» لا يظهر كارتفاع مفاجئ ولا يُبقي البند المدموج منفصلاً', () => {
  const oct = month('oct', '2026-10', [tx('food', 60, '2026-10-25'), tx('rest', 40, '2026-10-26')]);
  const sep = month('sep', '2026-09', [tx('food', 60, '2026-09-25'), tx('rest', 40, '2026-09-26')]);
  let nov = month('nov', '2026-11', [tx('food', 60, '2026-11-25'), tx('rest', 40, '2026-11-26')]);
  nov = mergeItems(nov, 'rest', 'food', '2026-11-27').month;
  const st = store([sep, oct, nov]);
  const r = analyzeSpending(st, { today: '2026-12-25' });
  assert.equal(r.items.find((x) => x.id === 'rest'), undefined, 'لا بند منفصل للمدموج');
  const food = r.items.find((x) => x.id === 'food');
  assert.deepEqual(food.history.map((h) => h.paid), [100, 100, 100], 'التاريخ مدموج بالمعرّف');
  assert.ok(!food.trend || !food.trend.unusual, 'لا «ارتفاع غير معتاد» بسبب الدمج');
});

// ---------- (2) الديون والأهداف لا تميّز نوع العملية ----------
test('الدين: الاسترجاع على بند القسط يُنقص المدفوع، والتحويل الداخلي لا يُحتسب', () => {
  const nov = month('nov', '2026-11', [tx('loan', 50, '2026-11-25'), tx('loan', 10, '2026-11-26', { type: 'refund' })]);
  const st = store([nov], { debts: [{ id: 'd1', name: 'قرض', opening: 500, asOf: '2026-11-23', installment: 50, dueDay: 5, linkedCatId: 'loan', payments: [] }] });
  assert.equal(debtStatus(st.debts[0], st, '2026-11-30').paidTotal, 40);
});

test('الهدف: السحب من بند الادخار يُنقص المدخر', () => {
  const nov = month('nov', '2026-11', [tx('sav', 50, '2026-11-25'), tx('sav', 20, '2026-11-28', { type: 'withdrawal' }), tx('sav', 0.1, '2026-11-28'), tx('sav', 0.2, '2026-11-28')]);
  const st = store([nov], { goals: [{ id: 'g1', name: 'سفر', target: 1000, start: 0, linkedCatId: 'sav', contributions: [], createdAt: '2026-11-01' }] });
  assert.equal(goalStatus(st.goals[0], st, '2026-11-30').saved, 30.3, 'بالبيسة وبلا أخطاء فاصلة عائمة');
});

test('الدمج لا ينقل ربط الدين إلى البند الهدف: المنقول يحتفظ بطبيعته، ومصروفات الهدف لا تصبح سداداً', () => {
  // متطلب المستخدم (ديسمبر 2026): الدمج إجراء تصنيفي لا يغيّر الطبيعة المحاسبية
  const oct = month('oct', '2026-10', [tx('loan', 50, '2026-10-25'), tx('rent', 120, '2026-10-24')]);
  let nov = month('nov', '2026-11', [tx('rent', 120, '2026-11-24'), tx('loan', 50, '2026-11-25')]);
  const debts = [{ id: 'd1', name: 'قرض', opening: 500, asOf: '2026-10-01', installment: 50, dueDay: 5, linkedCatId: 'loan', payments: [] }];
  nov = mergeItems(nov, 'loan', 'rent', '2026-11-26', { loan: { debtId: 'd1' } }).month;
  nov.transactions.push(tx('rent', 50, '2026-11-30'));
  const st = store([oct, nov], { debts });
  // محسوب يدوياً: 50 (أكتوبر على بند القسط) + 50 (نوفمبر، نُقلت مختومة بالدين) = 100. الإيجار 120 و120 و50 ليست سداداً.
  assert.equal(debtStatus(st.debts[0], st, '2026-12-01').paidTotal, 100);
  assert.equal(nov.transactions.find((t) => t.amount === 50 && t.date === '2026-11-25').debtId, 'd1', 'ختم الارتباط عند النقل');
});

// ---------- (3) مواعيد الاستحقاق تُحسب بالشهر الميلادي لا بدورة الراتب ----------
test('موعد الاستحقاق داخل الدورة: يوم 5 في دورة نوفمبر يعني 5 ديسمبر', () => {
  const nov = month('nov', '2026-11', []);
  const st = store([nov]);
  const at = (d) => monthAlerts(nov, st, d, cycleOpts(st, nov, d)).filter((a) => a.itemId === 'loan').map((a) => a.kind);
  assert.deepEqual(at('2026-11-25'), [], '25 نوفمبر: ليس متأخراً (يستحق 5 ديسمبر)');
  assert.deepEqual(at('2026-12-03'), ['due'], '3 ديسمبر: يستحق بعد يومين');
  assert.deepEqual(at('2026-12-07'), ['overdue'], '7 ديسمبر: متأخر');
});

// ---------- (4) تنبيه الأكل الحرج يفقد العمليات بعد دمج البند ----------
test('تنبيه الأكل: الدمج لا يجعل مصروفات البند الهدف أكلاً، والعمليات المنقولة من بند الأكل تبقى محسوبة', () => {
  let nov = month('nov', '2026-11', [tx('food', 3, '2026-11-25')]);
  nov = mergeItems(nov, 'food', 'rest', '2026-11-25').month;
  nov.transactions.push(tx('rest', 1, '2026-11-25'));
  const st = store([nov]);
  const d = foodDay(st, normalizeCritical({ foodItem: 'food' }), '2026-11-25');
  assert.equal(d.spent, 3, 'محسوب يدوياً: 3 (المنقولة من الأكل)، والمطاعم 1 ليست ضمن بند الأكل');
});

// ---------- (5) ثوابت المحرك عبر سلاسل عشوائية من التعديلات ----------
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
test('سلاسل عشوائية من النقل والدمج والحذف والأرشفة والاستعادة: المجاميع ثابتة والمعادلات متطابقة دائماً', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const R = rng(seed);
    let m = novMonth();
    const pick = (a) => a[Math.floor(R() * a.length)];
    const paid0 = toBaisa(monthSummary(m, '2026-12-16', { current: true }).paid);
    for (let k = 0; k < 12; k++) {
      const live = m.categories.filter((c) => !c.archived);
      if (live.length < 3) break;
      const a = pick(live), b = pick(live.filter((c) => c.id !== a.id));
      const before = monthSummary(m, '2026-12-16', { current: true });
      const op = Math.floor(R() * 7);
      let r;
      let touchesArchived = false;
      if (op === 0 && m.transactions.length) {
        const t = pick(m.transactions.filter((x) => x.catId));
        touchesArchived = !!m.categories.find((c) => c.id === t.catId)?.archived; // مخصص المؤرشف = ما صُرف منه، فيتبع عملياته
        r = editTx(m, t.id, { catId: b.id });
      }
      else if (op === 1) r = moveItemTxs(m, a.id, b.id);
      else if (op === 2) r = mergeItems(m, a.id, b.id, '2026-12-16');
      else if (op === 3) r = deleteItem(m, a.id, pick(['move', 'archive']), b.id, '2026-12-16');
      else if (op === 4) r = moveBudget(m, a.id, b.id, Math.min(a.budget, 7.125));
      else if (op === 5) r = { ok: true, month: applyToMonth(m, { type: 'archiveItem', id: a.id, archived: true }).month };
      else r = { ok: true, month: applyToMonth(m, { type: 'archiveItem', id: pick(m.categories).id, archived: false }).month };
      if (!r.ok) continue;
      m = r.month;
      const s = monthSummary(m, '2026-12-16', { current: true });
      assert.deepEqual(checkSummary(s), [], `seed ${seed} step ${k} op ${op}`);
      assert.equal(toBaisa(s.paid), paid0, `seed ${seed}: إجمالي المصروفات لا يتغير بالنقل/الدمج/الأرشفة`);
      assert.equal(s.orphanPaid, 0, `seed ${seed}: لا عمليات يتيمة`);
      if (op === 4 || op === 1 || (op === 0 && !touchesArchived)) assert.equal(toBaisa(s.planned), toBaisa(before.planned), `seed ${seed}: إجمالي المخصصات لا يتغير بنقل المخصص أو العمليات`);
    }
  }
});

// ---------- (6) فحص سلامة شامل لكل الدورات والروابط ----------
test('فحص السلامة الشامل يكتشف الروابط المعلّقة والعمليات اليتيمة في كل الدورات', () => {
  const oct = month('oct', '2026-10', [tx('ghost', 5, '2026-10-25')]);
  const nov = month('nov', '2026-11', []);
  nov.categories = nov.categories.filter((c) => c.id !== 'food');
  const st = store([oct, nov], {
    debts: [{ id: 'd1', name: 'قرض', opening: 100, asOf: '2026-10-01', installment: 10, linkedCatId: 'gone', payments: [] }],
    goals: [{ id: 'g1', name: 'سفر', target: 100, linkedCatId: 'sav', contributions: [] }],
  });
  st.settings.critical = normalizeCritical({ foodItem: 'food' });
  const h = storeHealth(st, '2026-12-16');
  assert.equal(h.months.find((x) => x.id === 'oct').orphans, 1);
  assert.deepEqual(h.links.map((l) => l.kind).sort(), ['debt', 'food']);
  assert.equal(h.ok, false);
  const clean = storeHealth(store([month('nov', '2026-11', [])]), '2026-12-16');
  assert.equal(clean.ok, true);
});
