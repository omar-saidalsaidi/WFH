// عمليات تعديل البنود والعمليات المالية داخل شهر واحد (دوال صافية، مغطاة باختبارات في tests/ledger.test.mjs)
//
// القواعد:
// - العملية تحتفظ بمعرّفها وتاريخ إدخالها (created) عند تعديلها أو نقلها؛ لا تُنشأ عملية جديدة ولا تُكرر.
// - النقل وإعادة التصنيف لا يغيّران أي مبلغ، فلا يتغير صافي المصروفات.
// - لا تُحذف عملية مالية إلا بطلب صريح (purge) من المستخدم.
// - المبالغ بالبيسة لتجنب أخطاء الفاصلة العائمة.
import { toBaisa, txType, itemFund } from './finance.js';
import { cycleRange } from './schedule.js';
import { stampMoved } from './links.js';

const fromB = (b) => b / 1000;
const hasItem = (month, id) => month.categories.some((c) => c.id === id);
const itemOf = (month, id) => month.categories.find((c) => c.id === id);
const fail = (month, note) => ({ month, ok: false, note });
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// يُسجَّل على البند الهدف أن «src» آل إليه من تاريخ at — للتحليل السلوكي فقط (تجميع تاريخ البند)، لا لأي حساب مالي
// وما كان قد دُمج في «src» سابقاً ينتقل معه إلى الهدف من تاريخ هذا الدمج (حتى لا تنقطع السلسلة بحذف src)
const withMerged = (c, src, at) => {
  const add = [{ id: src.id, name: src.name, at }, ...(src.mergedFrom || []).map((e) => ({ ...e, at: e.at > at ? e.at : at }))].filter((e) => e.id !== c.id);
  const ids = new Set(add.map((e) => e.id));
  return { ...c, mergedFrom: [...(c.mergedFrom || []).filter((e) => !ids.has(e.id)), ...add] };
};

// تعديل عملية (المبلغ، البند، التاريخ، الملاحظة، النوع) مع الاحتفاظ بمعرّفها
// links: الربط الافتراضي للبنود المخصصة (itemLinks)؛ نقل عملية من بند مخصص لدين/هدف يختمها بارتباطها فلا تتغير طبيعتها
export function editTx(month, id, patch, now = Date.now(), links = {}) {
  const t = month.transactions.find((x) => x.id === id);
  if (!t) return fail(month, 'العملية غير موجودة.');
  const next = { ...t, ...patch, id: t.id, created: t.created, edited: now };
  if (!(next.amount > 0)) return fail(month, 'المبلغ يجب أن يكون أكبر من صفر.');
  next.amount = fromB(toBaisa(next.amount));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next.date || '')) return fail(month, 'التاريخ غير صحيح.');
  const k = txType(next);
  if (k === 'expense') delete next.type;
  if (k === 'transfer') {
    if (!next.account || !next.to || next.account === next.to) return fail(month, 'اختر حسابين مختلفين للتحويل.');
    next.catId = null;
  } else {
    const c = itemOf(month, next.catId);
    if (!c) return fail(month, 'اختر بنداً موجوداً.');
    if (k === 'withdrawal' && itemFund(c) === 'expense') return fail(month, 'السحب يكون من بند ادخار أو صندوق طوارئ.');
    // البطاقة تتبع البند الجديد عند النقل
    if (patch.catId && patch.catId !== t.catId) next.account = c.account;
    delete next.to;
  }
  const moved = !!patch.catId && patch.catId !== t.catId;
  const out = moved ? stampMoved({ ...next, reclassFrom: t.catId, movedAt: now }, t.catId, links) : next;
  return { month: { ...month, transactions: month.transactions.map((x) => (x.id === id ? out : x)) }, ok: true, moved };
}

// نقل كل عمليات بند إلى بند آخر (بالمعرّفات نفسها)
// لا يُسمح بالنقل الجماعي بين بندين مختلفين في الطبيعة المحاسبية (ادخار/طوارئ/مصروف استهلاكي):
// ذلك يحوّل الادخار إلى استهلاك أو العكس، وهو تغيير في طبيعة المال لا في تصنيفه.
export function natureClash(a, b) {
  if (!a || !b || itemFund(a) === itemFund(b)) return null;
  return `لا يمكن نقل عمليات «${a.name}» (${FUND_WORD[itemFund(a)]}) إلى «${b.name}» (${FUND_WORD[itemFund(b)]}): طبيعتهما المحاسبية مختلفة، فيتغير مبلغ الادخار والاستهلاك. اختر بنداً من النوع نفسه، أو أرشف البند.`;
}
const FUND_WORD = { expense: 'مصروف استهلاكي', saving: 'ادخار', emergency: 'صندوق طوارئ' };
export function moveItemTxs(month, fromId, toId, links = {}, now = Date.now()) {
  const to = itemOf(month, toId);
  if (!to || fromId === toId) return fail(month, 'اختر بنداً آخر موجوداً.');
  const clash = natureClash(itemOf(month, fromId), to);
  if (clash) return fail(month, clash);
  let n = 0;
  const transactions = month.transactions.map((t) => {
    if (t.catId !== fromId || txType(t) === 'transfer') return t;
    n++;
    return stampMoved({ ...t, catId: toId, account: to.account, movedFrom: t.movedFrom || fromId, movedAt: now }, fromId, links);
  });
  return { month: { ...month, transactions }, ok: true, count: n };
}

// حذف بند له عمليات: move (نقلها إلى بند آخر ثم حذف البند) · archive (أرشفته وتبقى عملياته محسوبة) · purge (حذف البند وعملياته بعد تأكيد صريح)
export function deleteItem(month, id, mode, targetId, at = localDay(), links = {}) {
  if (!hasItem(month, id)) return fail(month, 'البند غير موجود.');
  const count = month.transactions.filter((t) => t.catId === id).length;
  const drop = (m) => ({ ...m, categories: m.categories.filter((c) => c.id !== id) });
  if (count === 0) return { month: drop(month), ok: true, count: 0, mode: 'delete' };
  if (mode === 'archive') return { month: { ...month, categories: month.categories.map((c) => (c.id === id ? { ...c, archived: true } : c)) }, ok: true, count, mode };
  if (mode === 'move') {
    const r = moveItemTxs(month, id, targetId, links);
    if (!r.ok) return r;
    const src = itemOf(month, id);
    const m2 = drop(r.month);
    return { month: { ...m2, categories: m2.categories.map((c) => (c.id === targetId ? withMerged(c, src, at) : c)) }, ok: true, count, mode };
  }
  if (mode === 'purge') return { month: { ...drop(month), transactions: month.transactions.filter((t) => t.catId !== id) }, ok: true, count, mode };
  return fail(month, 'اختر طريقة التعامل مع عمليات البند.');
}

// دمج بند في آخر: تنتقل العمليات والمخصص (المصدر غير المؤرشف) إلى الهدف، ثم يُحذف المصدر
export function mergeItems(month, srcId, dstId, at = localDay(), links = {}) {
  const src = itemOf(month, srcId), dst = itemOf(month, dstId);
  if (!src || !dst || srcId === dstId) return fail(month, 'اختر بندين مختلفين.');
  const clash = natureClash(src, dst);
  if (clash) return fail(month, clash.replace('نقل عمليات', 'دمج'));
  const r = moveItemTxs(month, srcId, dstId, links);
  const budget = fromB(toBaisa(dst.budget) + (src.archived ? 0 : toBaisa(src.budget)));
  return {
    month: { ...r.month, categories: r.month.categories.filter((c) => c.id !== srcId).map((c) => (c.id === dstId ? withMerged({ ...c, budget }, src, at) : c)) },
    ok: true, count: r.count,
  };
}

// نقل جزء من المخصص بين بندين: إجمالي المخصصات لا يتغير
export function moveBudget(month, fromId, toId, amount) {
  const a = itemOf(month, fromId), b = itemOf(month, toId);
  const x = toBaisa(amount);
  if (!a || !b || fromId === toId) return fail(month, 'اختر بندين مختلفين.');
  if (!(x > 0)) return fail(month, 'أدخل مبلغاً أكبر من صفر.');
  if (x > toBaisa(a.budget)) return fail(month, `المبلغ أكبر من مخصص «${a.name}» (${a.budget}).`);
  return {
    month: { ...month, categories: month.categories.map((c) => (c.id === fromId ? { ...c, budget: fromB(toBaisa(c.budget) - x) } : c.id === toId ? { ...c, budget: fromB(toBaisa(c.budget) + x) } : c)) },
    ok: true,
  };
}

// إسناد عمليات بلا بند (من بنود حُذفت في إصدارات سابقة) إلى بند موجود
export function assignOrphans(month, toId) {
  const to = itemOf(month, toId);
  if (!to) return fail(month, 'اختر بنداً موجوداً.');
  const known = new Set(month.categories.map((c) => c.id));
  let n = 0;
  const transactions = month.transactions.map((t) => {
    if (txType(t) === 'transfer' || known.has(t.catId)) return t;
    n++;
    return { ...t, movedFrom: t.catId, catId: toId, account: to.account };
  });
  return { month: { ...month, transactions }, ok: true, count: n };
}

// نقل عملية إلى سجل دورة أخرى (عند تسجيلها في الدورة الخطأ)؛ يُشترط وجود البند نفسه في الدورة الهدف
export function moveTxToMonth(store, fromMonthId, txId, toMonthId) {
  const src = store.months.find((m) => m.id === fromMonthId), dst = store.months.find((m) => m.id === toMonthId);
  const t = src?.transactions.find((x) => x.id === txId);
  if (!src || !dst || !t || src.id === dst.id) return { store, ok: false, note: 'تعذّر النقل.' };
  if (txType(t) !== 'transfer' && !hasItem(dst, t.catId)) return { store, ok: false, note: `البند غير موجود في «${dst.label}».` };
  const months = store.months.map((m) => {
    if (m.id === src.id) return { ...m, transactions: m.transactions.filter((x) => x.id !== txId) };
    if (m.id === dst.id) return { ...m, transactions: [...m.transactions, { ...t, movedFromMonth: src.id }] };
    return m;
  });
  return { store: { ...store, months }, ok: true };
}

export const DUP_WINDOW_MS = 10 * 60 * 1000;
// عمليات متطابقة (البند والنوع والمبلغ والتاريخ والبطاقة والملاحظة) سُجّلت خلال عشر دقائق: يُرجَّح أنها مكررة
export function findDuplicates(month) {
  const seen = new Map();
  const out = [];
  for (const t of [...month.transactions].sort((a, b) => (a.created || 0) - (b.created || 0))) {
    const sig = [t.catId, txType(t), t.amount, t.date, t.account || '', t.to || '', (t.note || '').trim()].join('|');
    const prev = seen.get(sig);
    if (prev && Math.abs((t.created || 0) - (prev.created || 0)) <= DUP_WINDOW_MS) out.push([prev, t]);
    seen.set(sig, t);
  }
  return out;
}

// ---------- إعادة التسجيل بعد الأرشفة أو الحذف ----------
// في الإصدارات حتى «دورة الراتب والسلف» لم يكن نقل عملية ممكناً، وحذف بند له عمليات كان يؤرشفه وتبقى عملياته محسوبة.
// فإعادة تسجيل المصروف على بند جديد ثم حذف البند الأصلي تُنتج عمليتين محسوبتين لمصروف واحد.
// العملية «مخفية» إن كان بندها مؤرشفاً أو فئته مؤرشفة أو محذوفاً.
export function hiddenItemIds(month) {
  const archSec = new Set((month.sections || []).filter((x) => x.archived).map((x) => x.id));
  const known = new Set(month.categories.map((c) => c.id));
  const hidden = new Set(month.categories.filter((c) => c.archived || archSec.has(c.group)).map((c) => c.id));
  return (id) => hidden.has(id) || !known.has(id);
}
// أزواج مرشّحة: عملية على بند مخفي + عملية بالنوع والمبلغ نفسيهما على بند ظاهر أُدخلت بعدها. للمراجعة فقط، لا تُحذف تلقائياً.
// dismissed: مفاتيح أزواج أكّد المستخدم أنها مستقلة.
export const reentryKey = (a, b) => `${a.id}>${b.id}`;
// moved: الأصلية نُقلت من بند حُذف إلى بند فيه عملية بالمبلغ نفسه أُدخلت بعدها (وقبل النقل إن عُرف وقته):
// تكرار محتمل أقل يقيناً (قد تكون دفعتين مستقلتين)، فيُعرض للمراجعة بمستوى «تنبيه».
export function findReentries(month, dismissed = []) {
  const isHidden = hiddenItemIds(month);
  const skip = new Set(dismissed);
  const real = month.transactions.filter((t) => txType(t) !== 'transfer');
  const used = new Set();
  const out = [];
  const byOrder = (a, b) => (a.created || 0) - (b.created || 0) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const same = (o, n) => n.id !== o.id && !used.has(n.id) && txType(n) === txType(o) && toBaisa(n.amount) === toBaisa(o.amount)
    && (n.created || 0) >= (o.created || 0) && !skip.has(reentryKey(o, n));
  for (const o of real.filter((t) => isHidden(t.catId)).sort(byOrder)) {
    const re = real.filter((n) => !isHidden(n.catId) && same(o, n)).sort(byOrder)[0];
    if (!re) continue;
    used.add(re.id); used.add(o.id);
    out.push({ orig: o, re, key: reentryKey(o, re), kind: 'hidden' });
  }
  const gone = (id) => isHidden(id);
  for (const o of real.filter((t) => !used.has(t.id) && (t.movedFrom || t.reclassFrom) && gone(t.movedFrom || t.reclassFrom) && !isHidden(t.catId)).sort(byOrder)) {
    const re = real.filter((n) => n.catId === o.catId && !n.movedFrom && !n.reclassFrom && (!o.movedAt || (n.created || 0) <= o.movedAt) && same(o, n)).sort(byOrder)[0];
    if (!re) continue;
    used.add(re.id); used.add(o.id);
    out.push({ orig: o, re, key: reentryKey(o, re), kind: 'moved' });
  }
  return out;
}
// تصحيح زوج بعد موافقة المستخدم: تبقى عملية واحدة على البند الظاهر، والأخرى تُحذف.
// keep = 'orig': تُنقل العملية الأصلية (بمعرّفها وتاريخها ووقت إدخالها) إلى بند العملية المُعاد تسجيلها، وتُحذف المُعاد تسجيلها.
// keep = 're': تبقى المُعاد تسجيلها كما هي، وتُحذف الأصلية.
// لا يتغير أي مبلغ؛ ينقص صافي المصروفات بمبلغ العملية المحذوفة فقط.
export function resolveReentry(month, origId, reId, keep = 'orig', now = Date.now(), links = {}) {
  const o = month.transactions.find((t) => t.id === origId), n = month.transactions.find((t) => t.id === reId);
  if (!o || !n || o.id === n.id) return fail(month, 'لم تعد إحدى العمليتين موجودة.');
  if (txType(o) !== txType(n) || toBaisa(o.amount) !== toBaisa(n.amount)) return fail(month, 'العمليتان مختلفتان في النوع أو المبلغ.');
  if (keep === 're') return { month: { ...month, transactions: month.transactions.filter((t) => t.id !== o.id) }, ok: true, kept: n.id, removed: o.id };
  const linkPatch = {};
  if (o.debtId === undefined && o.goalId === undefined && (n.debtId !== undefined || n.goalId !== undefined)) { linkPatch.debtId = n.debtId ?? null; linkPatch.goalId = n.goalId ?? null; }
  const r = editTx({ ...month, transactions: month.transactions.filter((t) => t.id !== n.id) }, o.id, { catId: n.catId, ...linkPatch }, now, links);
  if (!r.ok) return r;
  return { month: r.month, ok: true, kept: o.id, removed: n.id };
}

// ---------- فحص سلامة البيانات لشهر (قراءة فقط، لا يغيّر شيئاً) ----------
// similar: عمليات بنفس المبلغ على البند نفسه أو بالملاحظة نفسها داخل الدورة — للمراجعة فقط، ولا تُعدّ تكراراً مؤكداً
export function monthHealth(month, settings = {}, dismissed = []) {
  const known = new Map(month.categories.map((c) => [c.id, c]));
  const real = month.transactions.filter((t) => txType(t) !== 'transfer');
  const orphans = real.filter((t) => !known.has(t.catId));
  const archived = month.categories.filter((c) => c.archived).map((c) => {
    const txs = real.filter((t) => t.catId === c.id);
    return { item: c, count: txs.length, total: fromB(txs.reduce((a, t) => a + toBaisa(t.amount), 0)) };
  }).filter((x) => x.count > 0);
  const range = month.period ? cycleRange(month.period, settings) : null;
  const outside = range ? month.transactions.filter((t) => t.date < range.start || t.date > range.end) : [];
  const groups = new Map();
  for (const t of real) {
    const k = `${txType(t)}|${toBaisa(t.amount)}|${t.catId}`;
    groups.set(k, [...(groups.get(k) || []), t]);
    const note = (t.note || '').trim();
    if (note) { const kn = `${txType(t)}|${toBaisa(t.amount)}|n:${note}`; groups.set(kn, [...(groups.get(kn) || []), t]); }
  }
  const seen = new Set();
  const similar = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sig = list.map((t) => t.id).sort().join(',');
    if (seen.has(sig)) continue;
    seen.add(sig);
    similar.push([...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created || 0) - (b.created || 0))));
  }
  return { orphans, archived, outside, range, similar, reentries: findReentries(month, dismissed) };
}

// توقيع ثابت لمحتوى شهر (لاكتشاف تغيّره قبل التراجع)
// تسلسل ثابت بمفاتيح مرتبة، فلا يتغير التوقيع بإعادة ترتيب الحقول عند التحميل
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]` : v && typeof v === 'object'
  ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));
export function monthSig(m) {
  const s = stable(m);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${s.length}:${(h >>> 0).toString(36)}`;
}
