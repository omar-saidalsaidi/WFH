// فحص سلامة البيانات الذاتي: يعمل على بيانات المستخدم داخل المنصة (لا يُرسل شيئاً لأي جهة)، للقراءة فقط.
// يُستدعى من «فحص سلامة البيانات» عند فتحه أو بزر «إعادة الفحص»، لا عند بدء التطبيق.
// كل ملاحظة: { level: error|warn|info, code, title, cause, fix, monthId?, link? }. لا يُحذف أو يُعدَّل شيء تلقائياً.
import { monthSummary, checkSummary, cycleOpts, currentCycle, debtStatus, goalStatus, itemFund, toBaisa } from './finance.js';
import { monthHealth, findDuplicates } from './ledger.js';
import { countsForDebt, countsForGoal } from './links.js';

const f3 = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);

// ---------- حساب مرجعي مستقل ----------
// يُعاد حساب المؤشرات الأساسية من البيانات الخام بحلقات بسيطة، دون المرور بـ monthSummary،
// ثم يُقارن بما تعرضه اللوحة والتقرير وPDF (كلها تقرأ monthSummary). أي فرق = خلل يجب ألا يحدث.
export function referenceTotals(month) {
  let salary = Math.round((Number(month.salary) || 0) * 1000), extra = 0, loans = 0;
  for (const i of month.incomes || []) { const b = Math.round((Number(i.amount) || 0) * 1000); if (i.kind === 'loan') loans += b; else extra += b; }
  const carry = Math.round((Number.isFinite(month.carryIn) ? month.carryIn : 0) * 1000);
  const byItem = {};
  let paid = 0;
  for (const t of month.transactions) {
    if (t.type === 'transfer') continue;
    const b = Math.round((Number(t.amount) || 0) * 1000) * (t.type === 'withdrawal' || t.type === 'refund' ? -1 : 1);
    paid += b;
    byItem[t.catId] = (byItem[t.catId] || 0) + b;
  }
  const archivedSec = new Set((month.sections || []).filter((x) => x.archived).map((x) => x.id));
  let planned = 0;
  for (const c of month.categories) {
    const budget = Math.round((Number(c.budget) || 0) * 1000);
    const archived = c.archived || archivedSec.has(c.group);
    planned += archived ? Math.min(budget, byItem[c.id] || 0) : budget;
  }
  const income = salary + extra;
  const available = income + loans + carry;
  return { totalIncome: income / 1000, borrowed: loans / 1000, available: available / 1000, planned: planned / 1000, paid: paid / 1000, balance: (available - paid) / 1000 };
}
const REF_NAMES = { totalIncome: 'إجمالي الدخل', borrowed: 'المبالغ المقترضة', available: 'الأموال المتاحة', planned: 'إجمالي المخصصات', paid: 'صافي المصروفات', balance: 'الرصيد الفعلي' };

// ---------- الروابط ----------
// الرابط معلّق إن لم يعد البند موجوداً (أو أصبح مؤرشفاً) في الدورة الجارية، والدين/الهدف ما زال قائماً.
// الدمج لا ينقل الربط تلقائياً، فالبند المدموج يظهر هنا ليختار المستخدم البند الجديد بنفسه.
export function linkState(store, id, today) {
  const cur = currentCycle(store, today) || store.months[store.months.length - 1];
  if (!id || !cur) return { ok: true };
  if (cur.categories.some((c) => c.id === id && !c.archived)) return { ok: true };
  return { ok: false, archived: cur.categories.some((c) => c.id === id && c.archived) };
}
export function danglingLinks(store, today) {
  const out = [];
  const check = (kind, owner, id, label) => {
    if (!id) return;
    const st = linkState(store, id, today);
    if (!st.ok) out.push({ kind, ownerId: owner, itemId: id, label, archived: st.archived });
  };
  for (const d of store.debts || []) if (debtStatus(d, store, today).remaining > 0) check('debt', d.id, d.linkedCatId, `الدين «${d.name}»`);
  for (const g of store.goals || []) if (!goalStatus(g, store, today).done) check('goal', g.id, g.linkedCatId, `هدف الادخار «${g.name}»`);
  const cfg = store.settings?.critical || {};
  if (cfg.foodOn !== false) check('food', 'food', cfg.foodItem, 'تنبيه الأكل اليومي');
  if (cfg.fuelOn !== false) check('fuel', 'fuel', cfg.fuelItem, 'تنبيه البنزين الأسبوعي');
  return out;
}

// ---------- الفحص الشامل ----------
export function runAudit(store, today, dismissed = []) {
  const issues = [];
  const add = (x) => issues.push(x);
  const set = store.settings || {};
  const debts = store.debts || [], goals = store.goals || [];
  const debtIds = new Set(debts.map((d) => d.id)), goalIds = new Set(goals.map((g) => g.id));

  const months = [...store.months].sort((a, b) => (a.period < b.period ? 1 : -1)).map((m) => {
    const where = { monthId: m.id, monthLabel: m.label };
    const s = monthSummary(m, today, cycleOpts(store, m, today));
    const h = monthHealth(m, set, dismissed);
    const mism = checkSummary(s);
    for (const name of mism) add({ ...where, level: 'error', code: 'formula', title: 'تناقض في المعادلات', cause: `لم تتحقق القاعدة: ${name}.`, fix: 'لا تعتمد هذا التقرير. صدّر نسخة احتياطية واحتفظ بها، ولا تعدّل البيانات يدوياً.' });
    const ref = referenceTotals(m);
    for (const k of Object.keys(ref)) {
      if (toBaisa(ref[k]) !== toBaisa(s[k])) add({ ...where, level: 'error', code: 'reference', title: `اختلاف في «${REF_NAMES[k]}» بين اللوحة والتقرير والحساب المرجعي`, cause: `المعروض ${f3(s[k])} والمحسوب مباشرة من العمليات ${f3(ref[k])}.`, fix: 'لا تعتمد هذا التقرير. صدّر نسخة احتياطية واحتفظ بها، ولا تعدّل البيانات يدوياً.' });
    }
    if (h.orphans.length) add({ ...where, level: 'error', code: 'orphan', title: `${h.orphans.length} عملية بلا بند`, cause: 'سُجّلت على بند لم يعد موجوداً (حُذف في إصدار سابق). مبالغها محسوبة في صافي المصروفات لكنها لا تظهر في جداول البنود.', fix: 'افتح الدورة، ثم «عمليات بلا بند»، وأسندها إلى البند الصحيح.' });
    for (const { orig, re, kind } of h.reentries) {
      const nm = (id) => m.categories.find((c) => c.id === id)?.name || 'بند محذوف';
      add({ ...where, level: kind === 'moved' ? 'warn' : 'error', code: 'reentry', title: kind === 'moved' ? `عمليتان بمبلغ ${f3(orig.amount)} ر.ع على «${nm(re.catId)}» إحداهما منقولة من بند محذوف` : `عملية محسوبة مرتين محتملة: ${f3(orig.amount)} ر.ع على «${nm(orig.catId)}» و«${nm(re.catId)}»`, cause: kind === 'moved' ? `الأولى (${orig.date}) نُقلت من بند حُذف، والثانية (${re.date}) سُجّلت على «${nm(re.catId)}» قبل النقل. هذا ما يحدث عند إعادة تسجيل مصروف ثم نقل الأصلي إلى البند نفسه.` : `الأولى (${orig.date}) على بند ${m.categories.some((c) => c.id === orig.catId) ? 'مؤرشف' : 'محذوف'} وما زالت محسوبة، والثانية (${re.date}) بالمبلغ نفسه على «${nm(re.catId)}» وأُدخلت بعدها. هذا ما يحدث عند إعادة تسجيل مصروف على بند جديد ثم حذف البند الأصلي.`, fix: 'افتح الدورة، ثم «عمليات محسوبة مرتين بعد إعادة التصنيف»، واختر العملية التي تبقى. إن كانتا دفعتين مستقلتين فاختر «ليستا تكراراً».' });
    }
    const dups = findDuplicates(m);
    if (dups.length) add({ ...where, level: 'warn', code: 'dup', title: `${dups.length} عملية مكررة محتملة`, cause: 'عمليتان متطابقتان (البند والمبلغ والتاريخ والبطاقة والملاحظة) أُدخلتا خلال عشر دقائق.', fix: 'قارن «وقت الإدخال» في «عمليات متشابهة للمراجعة» واحذف المكررة فقط إن تأكدت.' });
    else if (h.similar.length) add({ ...where, level: 'info', code: 'similar', title: `${h.similar.length} مجموعة عمليات متشابهة`, cause: 'نفس المبلغ على البند نفسه أو بالملاحظة نفسها. قد تكون اشتراكاً متكرراً أو تكراراً بعد إعادة تصنيف.', fix: 'راجعها في «عمليات متشابهة للمراجعة». لا يُحذف شيء تلقائياً.' });
    if (h.outside.length) add({ ...where, level: 'warn', code: 'outside', title: `${h.outside.length} عملية خارج نطاق الدورة`, cause: `تاريخها قبل ${h.range?.start} أو بعد ${h.range?.end}، لكنها محسوبة في هذا السجل.`, fix: 'انقلها إلى سجل دورتها من «عمليات خارج نطاق الدورة» إن كانت تخصها.' });
    for (const a of h.archived) add({ ...where, level: 'info', code: 'archivedTx', title: `بند مؤرشف له عمليات: «${a.item.name}»`, cause: `${a.count} عملية بمبلغ ${f3(a.total)} محسوبة في صافي المصروفات رغم أن البند مخفي.`, fix: 'لا تُعِد تسجيلها على بند آخر (تُحسب مرتين). أظهِر البند أو انقل عملياته.' });
    const archSec = new Set((m.sections || []).filter((x) => x.archived).map((x) => x.id));
    for (const i of s.items) {
      if (!i.archived) continue;
      const held = (toBaisa(m.categories.find((c) => c.id === i.id)?.budget) - toBaisa(i.planned)) / 1000;
      if (held > 0) add({ ...where, level: 'info', code: 'staleBudget', title: `مخصص مؤرشف غير محسوب: «${i.name}»`, cause: `${f3(held)} ر.ع من مخصصه لا تدخل إجمالي المخصصات لأن ${archSec.has(i.group) ? 'فئته مؤرشفة' : 'البند مؤرشف'}.`, fix: 'إن كان المبلغ ما زال مطلوباً فأظهِر البند، وإلا فلا إجراء.' });
    }
    for (const t of m.transactions) {
      if (t.debtId && !debtIds.has(t.debtId)) add({ ...where, level: 'error', code: 'txDebt', title: 'عملية مرتبطة بدين محذوف', cause: `عملية ${f3(t.amount)} بتاريخ ${t.date} تحمل ربطاً بدين لم يعد موجوداً، فلا تُحتسب لأي دين.`, fix: 'عدّل العملية من «السجل» واختر الدين الصحيح أو «بلا ربط».' });
      if (t.goalId && !goalIds.has(t.goalId)) add({ ...where, level: 'error', code: 'txGoal', title: 'عملية مرتبطة بهدف محذوف', cause: `عملية ${f3(t.amount)} بتاريخ ${t.date} تحمل ربطاً بهدف لم يعد موجوداً.`, fix: 'عدّل العملية من «السجل» واختر الهدف الصحيح أو «بلا ربط».' });
      if (debts.some((d) => countsForDebt(t, d)) && goals.some((g) => countsForGoal(t, g))) add({ ...where, level: 'error', code: 'double', title: 'عملية محتسبة لدين وهدف معاً', cause: `عملية ${f3(t.amount)} بتاريخ ${t.date} تُحتسب سداداً ومساهمة في الوقت نفسه.`, fix: 'عدّل العملية واختر ارتباطاً واحداً.' });
    }
    return { id: m.id, label: m.label, period: m.period, mismatches: mism, orphans: h.orphans.length, reentries: h.reentries.length, archived: h.archived.length, outside: h.outside.length, similar: h.similar.length, paid: s.paid, planned: s.planned, balance: s.balance };
  });

  const links = danglingLinks(store, today);
  for (const l of links) add({ level: 'warn', code: 'dangling', link: l, title: `${l.label} مرتبط ببند ${l.archived ? 'مؤرشف' : 'محذوف'}`, cause: 'ما سُجّل سابقاً يبقى محسوباً، لكن العمليات الجديدة لن تُحتسب تلقائياً لأن البند غير موجود في الدورة الجارية. الدمج لا ينقل الربط.', fix: 'اختر البند المخصص الجديد أدناه، أو اختر الارتباط لكل عملية عند تسجيلها.' });
  const cur = currentCycle(store, today);
  const catOf = (id) => cur?.categories.find((c) => c.id === id);
  const multi = (list, word) => {
    const by = {};
    for (const x of list) if (x.linkedCatId) (by[x.linkedCatId] = by[x.linkedCatId] || []).push(x);
    for (const [id, xs] of Object.entries(by)) if (xs.length > 1) add({ level: 'warn', code: 'multiLink', title: `بند واحد مرتبط بأكثر من ${word}`, cause: `«${catOf(id)?.name || id}» مرتبط بـ ${xs.map((x) => `«${x.name}»`).join(' و')}، فكل عملية عليه تُحتسب لهم جميعاً.`, fix: `خصص بنداً لكل ${word}، أو اختر الارتباط لكل عملية عند تسجيلها.` });
  };
  multi(debts, 'دين'); multi(goals, 'هدف');
  for (const g of goals) {
    const c = catOf(g.linkedCatId);
    if (c && itemFund(c) === 'expense') add({ level: 'warn', code: 'goalExpense', title: `هدف «${g.name}» مرتبط ببند استهلاكي`, cause: `«${c.name}» مصنّف مصروفاً استهلاكياً، فمساهماتك في الهدف لا تظهر في مؤشر الادخار.`, fix: 'غيّر «نوع البند المالي» إلى «ادخار» من نافذة البند إن كان البند للادخار فعلاً.' });
  }
  for (const d of debts) {
    const c = catOf(d.linkedCatId);
    if (c && itemFund(c) !== 'expense') add({ level: 'warn', code: 'debtFund', title: `دين «${d.name}» مرتبط ببند ادخار أو طوارئ`, cause: `«${c.name}» مصنّف ${itemFund(c) === 'saving' ? 'ادخاراً' : 'صندوق طوارئ'}، فأقساط الدين تُحسب مالاً محتجزاً.`, fix: 'اربط الدين ببند استهلاكي مخصص للأقساط.' });
    const st = debtStatus(d, store, today);
    if (toBaisa(st.paidTotal) > toBaisa(d.opening)) add({ level: 'info', code: 'overpaid', title: `المدفوع على دين «${d.name}» أكبر من رصيده`, cause: `المدفوع ${f3(st.paidTotal)} والرصيد الافتتاحي ${f3(d.opening)}.`, fix: 'تحقق من تاريخ الرصيد الافتتاحي ومن ارتباط العمليات.' });
  }
  const rank = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => rank[a.level] - rank[b.level]);
  const count = (lv) => issues.filter((x) => x.level === lv).length;
  return { issues, months, links, errors: count('error'), warns: count('warn'), infos: count('info'), ok: count('error') === 0 && links.length === 0, at: Date.now() };
}

// للتوافق مع الاستدعاءات السابقة
export const storeHealth = runAudit;
