import { cyclePeriodOf, cycleRange, isoSerial, dueInCycle } from './schedule.js';
import { countsForDebt, countsForGoal } from './links.js';
// الحسابات المالية الصافية (بلا واجهة) — مغطاة باختبارات في tests/finance.test.mjs
// المصطلحات:
//   المخطط (planned)  = المخصص للبند في الشهر
//   المدفوع (paid)    = مجموع العمليات المسجلة فعلياً على البند
//   المتبقي (remaining) = المخطط − المدفوع (سالب يعني عجزاً في البند)
//   نسبة التنفيذ (exec) = المدفوع ÷ المخطط

export const r3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;
// الحساب الدقيق بالبيسة (1 ر.ع = 1000 بيسة) كأعداد صحيحة لتجنب أخطاء الفاصلة العائمة
export const toBaisa = (x) => Math.round((Number(x) || 0) * 1000);
const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + toBaisa(f(x)), 0) / 1000;
export const sumOMR = sum;
const pad = (n) => String(n).padStart(2, '0');

export const WARN_AT = 0.8; // تنبيه عند 80٪
export const DUE_SOON_DAYS = 3;

export const daysInPeriod = (p) => { const [y, m] = p.split('-').map(Number); return new Date(y, m, 0).getDate(); };
export const addMonths = (p, n) => { const [y, m] = p.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const periodOf = (iso) => iso.slice(0, 7);
export const monthsBetween = (a, b) => { const [y1, m1] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
const dueDate = (period, day) => `${period}-${pad(Math.min(Math.max(1, day), daysInPeriod(period)))}`;

// ---------- تصنيف البنود والعمليات (المصدر الوحيد) ----------
// نوع البند المالي:
//   expense   = مصروف استهلاكي (يخرج من الذمة نهائياً)
//   saving    = تحويل إلى حساب ادخار (مال محتجز يبقى ملكاً للمستخدم)
//   emergency = تحويل إلى صندوق الطوارئ (مال محتجز)
// الأولوية: اختيار المستخدم الصريح (fund) ← علامة «بند ادخار» القديمة ← المعرّف الافتراضي «saving» ← الاسم.
// افتراض موثق: البنود القديمة بلا fund تُصنَّف من اسمها («ادخار/توفير» ادخار، «صندوق طوارئ/احتياطي» طوارئ).
// «الجمعية» تبقى التزاماً استهلاكياً ولا تُعد ادخاراً نقدياً متاحاً، وبند «طارئ» الافتراضي مصروف غير متوقع وليس صندوقاً.
export const FUNDS = { expense: 'مصروف استهلاكي', saving: 'ادخار', emergency: 'صندوق طوارئ' };
const normName = (x) => String(x || '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
export function itemFund(c) {
  if (!c) return 'expense';
  if (FUNDS[c.fund]) return c.fund;
  if (c.isSaving === true) return 'saving';
  const n = normName(c.name);
  if (/جمعي/.test(n)) return 'expense';
  if (c.id === 'saving' && c.isSaving !== false) return 'saving';
  if (/صندوق.*طوار|طوار.*صندوق|احتياطي/.test(n)) return 'emergency';
  if (/ادخار|توفير/.test(n)) return 'saving';
  return 'expense';
}
export const isSavingItem = (c) => itemFund(c) === 'saving';
export const isFundItem = (c) => itemFund(c) !== 'expense';

// نوع العملية: الدخل يُسجَّل في قائمة الدخل الإضافي للشهر؛ وكل عملية في السجل واحدة مما يلي
//   expense    = دفع/تحويل خارج من الميزانية (+): على بند استهلاكي أو بند ادخار/طوارئ (إيداع)
//   withdrawal = سحب من حساب الادخار أو صندوق الطوارئ عائد إلى الميزانية (−)
//   refund     = استرجاع مبلغ لمصروف سابق (−)
//   transfer   = تحويل داخلي بين حسابات المستخدم الشخصية (0): لا يدخل في أي مجموع، فلا يُحتسب مرتين
// العمليات القديمة بلا نوع = expense (توافق كامل مع البيانات السابقة).
export const TX_TYPES = { expense: 'مصروف / إيداع', withdrawal: 'سحب من ادخار أو طوارئ', refund: 'استرجاع', transfer: 'تحويل داخلي' };
export const txType = (t) => (t && TX_TYPES[t.type] ? t.type : 'expense');
export const isTransfer = (t) => txType(t) === 'transfer';
// الأثر على الميزانية بالبيسة: موجب خروج، سالب عودة، صفر للتحويل الداخلي
export function txSignedB(t) {
  const k = txType(t);
  if (k === 'transfer') return 0;
  return (k === 'withdrawal' || k === 'refund' ? -1 : 1) * toBaisa(t.amount);
}
// صافي الخارج من الميزانية لشهر (المصروفات والتحويلات الخارجة − السحوبات والاسترجاعات)
export const netOutflow = (month) => month.transactions.reduce((a, t) => a + txSignedB(t), 0) / 1000;

// الدورة المالية الجارية: أحدث سجل راتب بدأ في الشهر الميلادي الحالي أو قبله.
// فدورة «راتب نوفمبر» تبقى الجارية في ديسمبر حتى يُنشأ سجل الراتب التالي (الدورة قد تمتد بين شهرين ميلاديين).
// تُحدَّد الدورة من تاريخ صرف الراتب (يوم الصرف بعد قاعدة العطل)، فيوم 14 ديسمبر يقع في «راتب نوفمبر».
// إن لم يوجد سجل لتلك الدورة أو قبلها يُستخدم الشهر الميلادي كالسابق.
export function currentCycle(store, todayIso) {
  const pick = (p) => store.months.filter((m) => m.period && m.period <= p).reduce((a, m) => (!a || m.period > a.period ? m : a), null);
  return pick(cyclePeriodOf(todayIso, store.settings || {})) || pick(periodOf(todayIso));
}
// عرض الدورة الجارية عند فتح المنصة: يغيّر السجل المعروض فقط (activeId) ولا يُنشئ سجلاً ولا يمس أي بيانات مالية.
// إن لم يوجد سجل للدورة الجارية أو قبلها يبقى المعروض كما هو.
export function openOnCurrentCycle(store, todayIso) {
  const cur = currentCycle(store, todayIso);
  return cur && cur.id !== store.activeId ? { ...store, activeId: cur.id } : store;
}
// حالة سجل بالنسبة لتاريخ اليوم: current (الدورة الجارية) · future (دورة لم يبدأ راتبها بعد) · past
export function cycleStatus(store, month, todayIso) {
  if (currentCycle(store, todayIso)?.id === month.id) return 'current';
  return month.period && month.period > cyclePeriodOf(todayIso, store.settings || {}) ? 'future' : 'past';
}
// خيارات monthSummary لسجل معين: هل هو الدورة الجارية، ونطاق دورته (لحساب وتيرة الصرف بأيام الدورة لا بأيام الشهر الميلادي)
export function cycleOpts(store, month, todayIso) {
  return { current: currentCycle(store, todayIso)?.id === month.id, cycle: month.period ? cycleRange(month.period, store.settings || {}) : null };
}
// الدخل المقترض (سلفة/قرض) ليس دخلاً: يزيد الأموال المتاحة ويُتابَع سداده في «الديون»
export const isLoan = (i) => i?.kind === 'loan';

// حالة البند: idle | good | warn (≥80٪) | done (=100٪) | bad (تجاوز)
export function itemStatus(paid, planned) {
  if (planned <= 0) return paid > 0 ? 'bad' : 'idle';
  const p = paid / planned;
  if (p > 1.0001) return 'bad';
  if (p > 0.9999) return 'done';
  if (p >= WARN_AT) return 'warn';
  return 'good';
}

// ---------- ملخص الشهر: المخطط والفعلي والرصيد والتوقع ----------
// opts.current: هل هذا السجل هو الدورة الجارية (يُمرَّر من currentCycle)؛ إن لم يُمرَّر يُقارن بالشهر الميلادي كالسابق
export function monthSummary(month, today, opts = {}) {
  const carryIn = Number.isFinite(month.carryIn) ? month.carryIn : 0;
  const paidBy = {};
  for (const t of month.transactions) if (!isTransfer(t)) paidBy[t.catId] = (paidBy[t.catId] || 0) + txSignedB(t);
  const known = new Set(month.categories.map((c) => c.id));

  const sameMonth = !!today && periodOf(today) === month.period;
  const isCurrent = opts.current != null ? !!today && !!opts.current : sameMonth;
  const dim = month.period ? daysInPeriod(month.period) : 30;
  // وتيرة الصرف اليومية تُقاس فقط حين يطابق الشهر الميلادي سجل الدورة (لا تُخمَّن أيام دورة تمتد لشهر آخر)
  const dayNow = isCurrent && sameMonth ? Number(today.slice(8, 10)) : null;
  const isPast = !isCurrent && !!today && month.period && month.period < periodOf(today);
  // وتيرة الصرف بأيام دورة الراتب (23 ← 22) إن عُرف نطاقها، وإلا بأيام الشهر الميلادي كالسابق
  const cyc = opts.cycle && isCurrent && today >= opts.cycle.start && today <= opts.cycle.end ? opts.cycle : null;
  const paceDay = cyc ? isoSerial(today) - isoSerial(cyc.start) + 1 : dayNow;
  const paceLen = cyc ? cyc.days : dim;

  // البنود والفئات المؤرشفة: تبقى مدفوعاتها محسوبة، ولا يُحجز لها ما تبقى من مخصصها
  const archivedSec = new Set((month.sections || []).filter((x) => x.archived).map((x) => x.id));
  const items = month.categories.map((c) => {
    const paid = (paidBy[c.id] || 0) / 1000;
    const archived = !!c.archived || archivedSec.has(c.group);
    const planned = archived ? Math.min(r3(c.budget), paid) : r3(c.budget);
    const remaining = (toBaisa(planned) - toBaisa(paid)) / 1000;
    const fund = itemFund(c);
    // التوقع: الالتزامات غير المدفوعة تُحسب بكامل المتبقي منها؛
    // والمصاريف اليومية في الشهر الجاري تُسقَط بحسب وتيرة الصرف إن كانت أعلى من المخطط
    let projected = Math.max(planned, paid);
    if (paceDay != null && c.group === 'daily' && paceDay >= 5 && paid > 0) {
      projected = Math.max(projected, (paid / paceDay) * paceLen);
    }
    if (isPast) projected = paid; // الشهر المنتهي: لا مصروفات قادمة
    const toSpend = r3(Math.max(0, projected - paid));
    return {
      ...c, archived, fund, planned, paid, remaining,
      exec: planned > 0 ? paid / planned : null,
      status: itemStatus(paid, planned),
      rem: remainingInfo(planned, paid),
      projected: r3(projected), toSpend,
      paceOver: r3(Math.max(0, projected - Math.max(planned, paid))),
    };
  });

  // ---- المصدر الوحيد لكل مؤشرات الشهر (اللوحة والتقرير وPDF وExcel تقرأ هذه القيم نفسها) ----
  const B = (x) => toBaisa(x);
  const orphanB = month.transactions.reduce((a, t) => a + (!isTransfer(t) && !known.has(t.catId) ? txSignedB(t) : 0), 0);
  const orphanPaid = orphanB / 1000;
  const plannedB = items.reduce((a, i) => a + B(i.planned), 0);
  const linkedB = items.reduce((a, i) => a + B(i.paid), 0); // المدفوعات المرتبطة ببنود الشهر
  const paidB = linkedB + orphanB; // صافي المصروفات والتحويلات الخارجة من الميزانية
  const fundB = (k) => items.reduce((a, i) => a + (i.fund === k ? B(i.paid) : 0), 0);
  const savingB = fundB('saving');
  const emergencyB = fundB('emergency');
  const heldB = savingB + emergencyB;
  const typeB = (k) => month.transactions.reduce((a, t) => a + (txType(t) === k ? B(t.amount) : 0), 0);
  const planned = plannedB / 1000;
  const paid = paidB / 1000;
  // الدخل: الراتب الأساسي مستقل، والدخل الإضافي يُجمع من قائمة الشهر نفسه فقط
  const incomes = Array.isArray(month.incomes) ? month.incomes : [];
  const extraB = incomes.reduce((a, i) => a + (isLoan(i) ? 0 : B(i.amount)), 0);
  const borrowedB = incomes.reduce((a, i) => a + (isLoan(i) ? B(i.amount) : 0), 0); // سلف وقروض مستلمة (التزام، لا دخل)
  const incomeB = B(month.salary) + extraB; // (1) إجمالي الدخل = الراتب الأساسي + الدخل الإضافي (بلا سلف)
  const availableB = incomeB + borrowedB + B(carryIn); // (2) الأموال المتاحة = إجمالي الدخل + المبالغ المقترضة + الرصيد المرحّل
  const extraIncome = extraB / 1000;
  const totalIncome = incomeB / 1000;
  const available = availableB / 1000;
  const afterAllocations = (availableB - plannedB) / 1000; // (3) المتبقي بعد المخصصات = المتاح − إجمالي المخصصات
  const balance = (availableB - paidB) / 1000; // (4) الرصيد الفعلي المتاح للصرف = المتاح − صافي الخارج
  const allocRemaining = (plannedB - linkedB) / 1000; // (5) المتبقي من المخصصات = المخصصات − المدفوعات المرتبطة بها
  const unpaid = items.reduce((a, i) => a + Math.max(0, B(i.planned) - B(i.paid)), 0) / 1000; // ما لم يُصرف بعد من مخصصات البنود
  const overspend = items.reduce((a, i) => a + Math.max(0, B(i.paid) - B(i.planned)), 0) / 1000; // مجموع تجاوزات البنود لمخصصاتها
  const paceOver = sum(items, (i) => i.paceOver);
  const toSpend = sum(items, (i) => i.toSpend);
  // المتوقع نهاية الدورة إن صُرفت بقية المخصصات = الرصيد الفعلي الحالي − ما لم يُصرف بعد من مخصص كل بند.
  // المدفوع محسوب مرة واحدة داخل الرصيد؛ البند المتجاوز لا يُضاف له شيء (لا يُطرح تجاوزه مرة ثانية). الدورة المنتهية = رصيدها.
  const forecast = isPast ? balance : (B(balance) - B(unpaid)) / 1000;
  // تقدير منفصل: إن استمرت وتيرة الصرف اليومية الحالية على البنود التشغيلية فوق مخصصاتها
  const paceForecast = isPast ? balance : (B(forecast) - B(paceOver)) / 1000;
  const saving = savingB / 1000;
  const emergency = emergencyB / 1000;
  const held = heldB / 1000; // إجمالي المدخر والمحتجز
  const consumption = (paidB - heldB) / 1000; // المصروفات الفعلية باستثناء الادخار والطوارئ
  const fundPlannedB = items.reduce((a, i) => a + (i.fund !== 'expense' && !i.archived ? B(i.planned) : 0), 0);

  return {
    items, salary: month.salary, extraIncome, totalIncome, incomes, carryIn, available, borrowed: borrowedB / 1000, planned, paid, orphanPaid,
    balance, afterAllocations, allocRemaining, linkedPaid: linkedB / 1000,
    rem: remainingInfo(planned, paid), plannedBalance: afterAllocations, unpaid, overspend, paceOver, toSpend, forecast, paceForecast,
    saving, emergency, held, consumption, saved: saving,
    fundPlanned: fundPlannedB / 1000,
    savingRate: incomeB > 0 ? heldB / incomeB : null, // نسبة الادخار الشاملة من الدخل
    coverage: plannedB > 0 ? availableB / plannedB : null, // نسبة تغطية المخصصات بالأموال المتاحة
    overAllocated: plannedB > availableB,
    withdrawals: typeB('withdrawal') / 1000, refunds: typeB('refund') / 1000, transfers: typeB('transfer') / 1000,
    exec: planned > 0 ? paid / planned : null,
    isCurrent, isPast, dim, dayNow, paceDay, paceLen, cycle: opts.cycle || null,
  };
}

// ---------- تفاصيل «المتوقع نهاية الدورة» (لعرض مصدر كل مبلغ) ----------
// المتوقع = الرصيد الفعلي − Σ max(0, مخصص البند − المدفوع عليه)
//   الرصيد الفعلي = الدخل + السلف + المرحّل − صافي المصروفات (كل عملية مرة واحدة)
//   البند المتجاوز أو المكتمل لا يُطرح له شيء؛ والبند المؤرشف مخصصه = ما صُرف منه فلا يُطرح له شيء
// تقدير الوتيرة منفصل: ما يزيد عن المخصص إن استمر الصرف اليومي الحالي على البنود اليومية حتى نهاية الدورة.
// legacy: معادلة الإصدارات قبل 16 ديسمبر 2026 التي كانت تطرح تقدير الوتيرة أيضاً تحت اسم «إن صُرفت بقية المخصصات».
export function forecastBreakdown(s) {
  const rows = s.items.filter((i) => toBaisa(i.planned) > toBaisa(i.paid)).map((i) => ({ id: i.id, name: i.name, planned: i.planned, paid: i.paid, unpaid: (toBaisa(i.planned) - toBaisa(i.paid)) / 1000 }));
  const pace = s.items.filter((i) => toBaisa(i.paceOver) > 0).map((i) => ({ id: i.id, name: i.name, planned: i.planned, paid: i.paid, projected: i.projected, paceOver: i.paceOver }));
  const unpaidB = rows.reduce((a, r) => a + toBaisa(r.unpaid), 0);
  const paceB = pace.reduce((a, r) => a + toBaisa(r.paceOver), 0);
  return {
    isPast: s.isPast, totalIncome: s.totalIncome, borrowed: s.borrowed, carryIn: s.carryIn, available: s.available, paid: s.paid, balance: s.balance,
    rows, unpaid: unpaidB / 1000, forecast: s.forecast,
    pace, paceOver: paceB / 1000, paceForecast: s.paceForecast, paceDay: s.paceDay, paceLen: s.paceLen,
    legacy: s.isPast ? s.balance : (toBaisa(s.balance) - unpaidB - paceB) / 1000,
  };
}

// ---------- مطابقة المؤشرات ----------
// يتحقق من اتساق المعادلات بين المؤشرات نفسها (بالبيسة). أي خلل هنا يعني عدم تطابق يجب ألا يحدث.
export function checkSummary(s) {
  const B = toBaisa;
  const rules = [
    ['إجمالي الدخل = الراتب + الدخل الإضافي', B(s.totalIncome) === B(s.salary) + B(s.extraIncome)],
    ['المتاح = إجمالي الدخل + المقترض + المرحّل', B(s.available) === B(s.totalIncome) + B(s.borrowed || 0) + B(s.carryIn)],
    ['المتبقي بعد المخصصات = المتاح − المخصصات', B(s.afterAllocations) === B(s.available) - B(s.planned)],
    ['الرصيد الفعلي = المتاح − صافي الخارج', B(s.balance) === B(s.available) - B(s.paid)],
    ['المتبقي من المخصصات = المخصصات − المدفوعات المرتبطة', B(s.allocRemaining) === B(s.planned) - B(s.linkedPaid)],
    ['صافي الخارج = المرتبط + البنود المحذوفة', B(s.paid) === B(s.linkedPaid) + B(s.orphanPaid)],
    ['صافي الخارج = الاستهلاك + الادخار + الطوارئ', B(s.paid) === B(s.consumption) + B(s.saving) + B(s.emergency)],
    ['مجموع البنود = المرتبط', s.items.reduce((a, i) => a + B(i.paid), 0) === B(s.linkedPaid)],
    ['مجموع مخصصات البنود = إجمالي المخصصات', s.items.reduce((a, i) => a + B(i.planned), 0) === B(s.planned)],
    ['المتبقي من المخصصات = غير المصروف − التجاوزات', s.unpaid == null || B(s.allocRemaining) === B(s.unpaid) - B(s.overspend)],
    ['المتوقع = الرصيد − غير المصروف من المخصصات', s.unpaid == null || B(s.forecast) === (s.isPast ? B(s.balance) : B(s.balance) - B(s.unpaid))],
  ];
  return rules.filter(([, ok]) => !ok).map(([name]) => name);
}

// رصيد نهاية الشهر الذي يُرحَّل (فعلي فقط: الراتب + الدخل الإضافي والسلف المستلمة + المرحّل − المدفوع)
export const closingBalance = (month) => (toBaisa(month.salary) + toBaisa(sum(month.incomes || [], (i) => i.amount)) + toBaisa(month.carryIn || 0) - toBaisa(netOutflow(month))) / 1000;

// ---------- النسبة المتبقية ----------
// المتبقي = المخصص − المصروف، والنسبة المتبقية = المتبقي ÷ المخصص × 100
// الحالة: good (>50٪) · warn (>20٪ حتى 50٪) · low (>0٪ حتى 20٪) · zero (=0٪) · over (<0٪)
// المخصص صفر: none (لا مخصص ولا صرف) · unbudgeted (صرف بلا مخصص) — بلا قسمة على صفر
export function remainingInfo(planned, paid) {
  const remaining = (toBaisa(planned) - toBaisa(paid)) / 1000;
  if (!(planned > 0)) {
    return { remaining, pct: null, bar: 0, tone: paid > 0 ? 'unbudgeted' : 'none', over: paid > 0 ? paid : 0 };
  }
  const pct = (remaining / planned) * 100;
  const tone = remaining < 0 ? 'over' : remaining === 0 ? 'zero' : pct > 50 ? 'good' : pct > 20 ? 'warn' : 'low';
  return { remaining, pct, bar: Math.max(0, Math.min(100, pct)), tone, over: remaining < 0 ? -remaining : 0 };
}
// نص النسبة: عدد صحيح، أو منزلة عشرية واحدة إن لم تكن صحيحة (37.5٪)
// نسبة بمنزلتين عشريتين (0.18941 => 18.94٪) تُستخدم في كل التقارير
export const pct2 = (x) => (x == null ? '—' : `${(Math.round(x * 10000) / 100).toFixed(2)}٪`);
export const pctLabel = (pct) => (pct == null ? null : `${Math.round(pct * 10) / 10}٪`);

// ---------- التنبيهات ----------
// مواعيد الاستحقاق تُحسب داخل دورة الراتب لا الشهر الميلادي: يوم 5 في دورة نوفمبر (23 نوفمبر – 22 ديسمبر) = 5 ديسمبر
export function monthAlerts(month, store, today, opts = cycleOpts(store, month, today)) {
  const s = monthSummary(month, today, opts);
  const set = store.settings || {};
  const out = [];
  const daysTo = (iso) => isoSerial(iso) - isoSerial(today);
  for (const i of s.items) {
    if (i.archived) continue; // المؤرشف لا ينبّه (يظهر في «فحص سلامة البيانات»)
    if (i.planned <= 0 && i.paid > 0) out.push({ kind: 'over', level: 'bad', itemId: i.id, name: i.name, amount: i.paid });
    else if (i.status === 'bad') out.push({ kind: 'over', level: 'bad', itemId: i.id, name: i.name, amount: r3(i.paid - i.planned), pct: i.exec });
    else if (i.status === 'warn') out.push({ kind: 'near', level: 'warn', itemId: i.id, name: i.name, pct: i.exec, amount: i.remaining });
    if (s.isCurrent && today && month.period && i.dueDay && i.paid < i.planned) {
      const date = dueInCycle(month.period, i.dueDay, set);
      const left = daysTo(date);
      if (left < 0) out.push({ kind: 'overdue', level: 'bad', itemId: i.id, name: i.name, date, amount: r3(i.planned - i.paid) });
      else if (left <= DUE_SOON_DAYS) out.push({ kind: 'due', level: 'warn', itemId: i.id, name: i.name, date, days: left, amount: r3(i.planned - i.paid) });
    }
  }
  if (s.isCurrent && today && month.period) {
    for (const d of store.debts || []) {
      const st = debtStatus(d, store, today);
      if (st.remaining <= 0 || !d.dueDay) continue;
      // إن كان القسط مرتبطاً ببند في الشهر فتنبيه البند يكفي
      if (d.linkedCatId && month.categories.some((c) => c.id === d.linkedCatId && c.dueDay && !c.archived)) continue;
      if (st.paidThisMonth >= Math.min(d.installment, st.remaining)) continue;
      const date = dueInCycle(month.period, d.dueDay, set);
      const left = daysTo(date);
      if (left >= 0 && left <= DUE_SOON_DAYS) out.push({ kind: 'debtDue', level: 'warn', debtId: d.id, name: d.name, date, days: left, amount: d.installment });
      else if (left < 0) out.push({ kind: 'debtOverdue', level: 'bad', debtId: d.id, name: d.name, date, amount: d.installment });
    }
  }
  const rank = { bad: 0, warn: 1 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

// ---------- الديون ----------
// الرصيد المتبقي = الرصيد الافتتاحي − (صافي العمليات على البند المرتبط منذ تاريخ الرصيد + الدفعات اليدوية)
// صافي العمليات: الدفع يُنقص الدين، والاسترجاع على البند نفسه يعيده، والتحويل الداخلي لا يُحتسب.
// الاحتساب بقاعدة ربط صريحة (links.js): debtId على العملية، وإلا البند المخصص للدين أو المنقولة منه.
// دمج البند المخصص في بند عام لا يجعل مصروفات البند العام سداداً للدين.
// «المدفوع هذا الشهر» يُقاس بدورة الراتب الجارية (23 ← 22) لا بالشهر الميلادي.
const linkedTxs = (store, owner, since, counts) => {
  const out = [];
  const seen = new Set();
  for (const m of store.months) for (const t of m.transactions) if (!seen.has(t.id) && t.date >= since && counts(t, owner)) { seen.add(t.id); out.push(t); }
  return out;
};
const netB = (txs) => txs.reduce((a, t) => a + txSignedB(t), 0);
export function debtStatus(debt, store, today) {
  const since = debt.asOf || '0000-00-00';
  const set = store.settings || {};
  const txs = linkedTxs(store, debt, since, countsForDebt);
  const manual = (debt.payments || []).filter((p) => p.date >= since);
  const paidB = netB(txs) + manual.reduce((a, p) => a + toBaisa(p.amount), 0);
  const paidTotal = paidB / 1000;
  const remaining = Math.max(0, toBaisa(debt.opening) - paidB) / 1000;
  const cur = today ? cyclePeriodOf(today, set) : null;
  const rng = cur ? cycleRange(cur, set) : null;
  const inR = (d) => !!rng && d >= rng.start && d <= rng.end;
  const paidThisMonth = rng ? (netB(txs.filter((t) => inR(t.date))) + manual.filter((p) => inR(p.date)).reduce((a, p) => a + toBaisa(p.amount), 0)) / 1000 : 0;
  const inst = debt.installment > 0 ? debt.installment : 0;
  const count = inst ? Math.ceil(remaining / inst - 1e-9) : null;
  const schedule = [];
  if (inst && remaining > 0 && cur) {
    const day = debt.dueDay || 1;
    // إن دُفع قسط هذه الدورة يبدأ الجدول من الدورة القادمة
    let p = paidThisMonth >= Math.min(inst, remaining) ? addMonths(cur, 1) : cur;
    let left = toBaisa(remaining);
    for (let k = 0; k < count && k < 240; k++) {
      const amt = Math.min(toBaisa(inst), left);
      schedule.push({ date: dueInCycle(p, day, set), amount: amt / 1000 });
      left -= amt;
      p = addMonths(p, 1);
    }
  }
  return {
    paidTotal, remaining, paidThisMonth, installmentsLeft: count,
    pct: debt.opening > 0 ? Math.min(1, paidTotal / debt.opening) : 1,
    next: schedule.slice(0, 3), endDate: schedule.length ? schedule[schedule.length - 1].date : null,
  };
}

// ---------- أهداف الادخار ----------
// المدخر = الرصيد الابتدائي + المساهمات اليدوية + صافي العمليات على البند المرتبط (الإيداع يزيد، والسحب منه يُنقص)
export function goalStatus(goal, store, today) {
  const since = goal.createdAt || '0000-00-00';
  const linkedB = netB(linkedTxs(store, goal, since, countsForGoal));
  const savedB = toBaisa(goal.start || 0) + (goal.contributions || []).reduce((a, c) => a + toBaisa(c.amount), 0) + linkedB;
  const saved = savedB / 1000;
  const remaining = Math.max(0, toBaisa(goal.target) - savedB) / 1000;
  const cur = today ? periodOf(today) : null;
  let monthsLeft = null;
  if (goal.deadline && cur) monthsLeft = Math.max(0, monthsBetween(cur, goal.deadline) + 1); // يشمل الشهر الحالي
  const monthly = remaining <= 0 ? 0 : monthsLeft ? r3(remaining / monthsLeft) : remaining;
  return { saved, remaining, pct: goal.target > 0 ? Math.min(1, Math.max(0, saved / goal.target)) : 0, monthsLeft, monthly, done: remaining <= 0, late: monthsLeft === 0 && remaining > 0 };
}

// ---------- التحليل السنوي ----------
export function annualSeries(store, endPeriod, count = 12) {
  const periods = Array.from({ length: count }, (_, k) => addMonths(endPeriod, k - count + 1));
  const rows = periods.map((p) => {
    const ms = store.months.filter((m) => m.period === p);
    if (!ms.length) return { period: p, empty: true, salary: 0, extra: 0, income: 0, planned: 0, paid: 0, surplus: 0, saved: 0 };
    const ss = ms.map((m) => monthSummary(m, null));
    const salary = sum(ss, (s) => s.salary);
    const extra = sum(ss, (s) => s.extraIncome);
    const income = (toBaisa(salary) + toBaisa(extra)) / 1000;
    const paid = sum(ss, (s) => s.paid);
    return {
      period: p, empty: false, label: ms[0].label, salary, extra, income, planned: sum(ss, (s) => s.planned), paid,
      surplus: (toBaisa(income) - toBaisa(paid)) / 1000, saved: sum(ss, (s) => s.held), carryIn: sum(ss, (s) => s.carryIn),
    };
  });
  const filled = rows.filter((r) => !r.empty);
  const totals = {
    salary: sum(filled, (r) => r.salary), extra: sum(filled, (r) => r.extra), income: sum(filled, (r) => r.income), paid: sum(filled, (r) => r.paid), planned: sum(filled, (r) => r.planned),
    saved: sum(filled, (r) => r.saved), surplus: sum(filled, (r) => r.surplus), months: filled.length,
  };
  totals.avgPaid = filled.length ? r3(totals.paid / filled.length) : 0;
  // اتجاه الإنفاق: متوسط آخر 3 أشهر مقابل الثلاثة السابقة لها
  const last = filled.slice(-3), prev = filled.slice(-6, -3);
  const avg = (a) => (a.length ? a.reduce((x, r) => x + r.paid, 0) / a.length : null);
  const trend = last.length && prev.length ? r3(avg(last) - avg(prev)) : null;
  // أكثر البنود استهلاكاً
  const byItem = {};
  for (const m of store.months) {
    if (!periods.includes(m.period)) continue;
    const names = Object.fromEntries(m.categories.map((c) => [c.id, c.name]));
    for (const t of m.transactions) {
      if (isTransfer(t)) continue;
      const k = t.catId;
      byItem[k] = byItem[k] || { id: k, name: names[k] || 'بند محذوف', paid: 0 };
      if (names[k]) byItem[k].name = names[k];
      byItem[k].paid = r3(byItem[k].paid + txSignedB(t) / 1000);
    }
  }
  const top = Object.values(byItem).sort((a, b) => b.paid - a.paid).slice(0, 6);
  return { rows, totals, trend, top };
}

// ---------- محاكاة السيناريوهات (لا تغيّر البيانات) ----------
// adj: { salaryDelta, budgets: { [itemId]: newBudget }, extras: [{ name, amount }] }
export function applyScenario(month, adj) {
  const categories = month.categories.map((c) => (adj.budgets && adj.budgets[c.id] != null ? { ...c, budget: adj.budgets[c.id] } : { ...c }));
  for (const [k, e] of (adj.extras || []).entries()) {
    if (e.amount > 0) categories.push({ id: `__scenario_${k}`, name: e.name || 'قسط جديد', group: 'fixed', budget: e.amount, account: 'salary' });
  }
  return { ...month, salary: r3(month.salary + (adj.salaryDelta || 0)), categories, transactions: month.transactions.slice() };
}
export function compareScenario(month, adj, today) {
  const a = monthSummary(month, today);
  const b = monthSummary(applyScenario(month, adj), today);
  const pick = (s) => ({ salary: s.salary, planned: s.planned, plannedBalance: s.plannedBalance, forecast: s.forecast, balance: s.balance });
  const before = pick(a), after = pick(b);
  const diff = Object.fromEntries(Object.keys(before).map((k) => [k, r3(after[k] - before[k])]));
  return { before, after, diff };
}

// ---------- حد التنبيه للمصروف الفعلي ----------
// تنبيه بصري فقط: التجاوز = إجمالي المصروف الفعلي − الحد، ويُعرض فقط إذا كان أكبر من صفر.
// الحد مستقل عن الراتب والدخل الإضافي والرصيد، ولا يمنع تسجيل أي مصروف.
export const DEFAULT_SPEND_LIMIT = 650;
export function spendWarning(paid, limit = DEFAULT_SPEND_LIMIT) {
  const excess = (toBaisa(paid) - toBaisa(limit)) / 1000;
  return { over: excess > 0, excess: excess > 0 ? excess : 0, limit };
}
