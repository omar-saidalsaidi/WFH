// مركز التنبيهات — منطق صافٍ (بلا واجهة)، مغطى باختبارات في tests/notifications.test.mjs
//
// كل تنبيه ينشأ من «حالة مالية» لها مفتاح ثابت (مثل spend:2026-11 أو over:2026-11:food).
// - ما دامت الحالة قائمة لا يُنشأ لها تنبيه جديد (حتى لو أُعيد فتح التطبيق أو تغيّر الشهر أو حُذف التنبيه).
// - إذا زالت الحالة ثم عادت، يُنشأ تنبيه جديد بمعرّف جديد.
// - قراءة التنبيه أو حذفه لا يمسان البيانات المالية ولا التحذيرات الظاهرة في اللوحة.
// يُحفظ في مفتاح مستقل عن البيانات المالية، وبحد أقصى للسجل.
import { monthAlerts, monthSummary, spendWarning, currentCycle, checkSummary, txType } from './finance.js';
import { salaryCountdown, cycleRange } from './schedule.js';
import { danglingLinks } from './integrity.js';
import { findReentries } from './ledger.js';
import { REVIEWED_KEY } from './audit.js';
const loadReviewedSafe = () => { try { const v = JSON.parse(localStorage.getItem(REVIEWED_KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
import { findDuplicates } from './ledger.js';

export const NOTIF_KEY = 'salary-tracker-omr-notifications';
export const MAX_ITEMS = 60;
export const SALARY_SOON_DAYS = 3;
export const SAVING_CHECK_DAYS = 5; // تذكير مخصص الادخار غير المنفذ قبل الراتب القادم بخمسة أيام
export { DUP_WINDOW_MS } from './ledger.js';

// كشف العمليات المكررة في ledger.js (يُعاد تصديره هنا للتوافق)
export { findDuplicates } from './ledger.js';

export const emptyNotifState = () => ({ v: 1, items: [], active: {}, seq: 0, peak: {}, hidden: {} });

export function normalizeNotifState(x) {
  if (!x || typeof x !== 'object' || !Array.isArray(x.items)) return emptyNotifState();
  return {
    v: 1,
    items: x.items.filter((i) => i && typeof i.id === 'string' && typeof i.key === 'string').slice(0, MAX_ITEMS),
    active: x.active && typeof x.active === 'object' ? { ...x.active } : {},
    seq: Number.isInteger(x.seq) && x.seq >= 0 ? x.seq : 0,
    peak: x.peak && typeof x.peak === 'object' ? { ...x.peak } : {},
    hidden: x.hidden && typeof x.hidden === 'object' ? { ...x.hidden } : {},
  };
}

const f3 = (n) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n);
const f = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(n);
const arDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Intl.DateTimeFormat('ar-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))); };
const pad = (n) => String(n).padStart(2, '0');

// الحالات المالية الحالية — للشهر الفعلي الجاري فقط (لا تُعالَج الأشهر السابقة)
// today: { y, m, d } بتوقيت مسقط
export function computeConditions(store, today) {
  const out = [];
  const iso = `${today.y}-${pad(today.m)}-${pad(today.d)}`;
  // الدورة المالية الجارية (قد تمتد بين شهرين ميلاديين)، لا الشهر الميلادي فقط
  const month = currentCycle(store, iso);
  const period = month ? month.period : iso.slice(0, 7);
  if (month) {
    const s = monthSummary(month, iso, { current: true, cycle: month.period ? cycleRange(month.period, store.settings || {}) : null });
    const limit = store.settings?.spendLimit ?? 650;
    const sw = spendWarning(s.paid, limit);
    if (store.settings?.spendAlert && sw.over) out.push({ key: `spend:${period}`, kind: 'spend', level: 'bad', title: 'تجاوز حد الإنفاق', desc: `المصروف الفعلي ${f3(s.paid)} ر.ع تجاوز الحد ${f3(limit)} بمقدار ${f3(sw.excess)} ر.ع.` });
    if (s.balance < 0) out.push({ key: `deficit:${period}`, kind: 'deficit', level: 'bad', title: 'عجز نقدي في الرصيد', desc: `صافي المصروفات ${f3(s.paid)} ر.ع تجاوز الأموال المتاحة ${f3(s.available)} ر.ع بمقدار ${f3(-s.balance)} ر.ع.` });
    // تنبيهات المراجعة المالية (غير مزعجة: مستوى «تنبيه» أو «معلومة»)
    if (s.overAllocated) out.push({ key: `alloc:${period}`, kind: 'alloc', level: 'warn', title: 'عجز في الميزانية المخططة', desc: `إجمالي المخصصات ${f3(s.planned)} ر.ع يتجاوز الأموال المتاحة ${f3(s.available)} ر.ع بمقدار ${f3(-s.afterAllocations)} ر.ع (التغطية ${f(Math.round(s.coverage * 10000) / 100)}٪).` });
    const safe = store.settings?.safeBalance || 0;
    if (safe > 0 && s.balance < safe) out.push({ key: `liquidity:${period}`, kind: 'liquidity', level: 'warn', title: 'الرصيد أقل من حد السيولة الآمنة', desc: `الرصيد الفعلي المتاح ${f3(s.balance)} ر.ع أقل من الحد الآمن ${f3(safe)} ر.ع.` });
    const cd = salaryCountdown(today, store.settings || {});
    if (cd.daysLeft <= SAVING_CHECK_DAYS) {
      for (const i of s.items) {
        if (i.fund === 'expense' || i.archived || !(i.planned > 0) || i.paid >= i.planned) continue;
        out.push({ key: `saveMiss:${period}:${i.id}`, kind: 'saveMiss', level: 'info', title: `مخصص «${i.name}» لم يُنفَّذ بالكامل`, desc: `حُوِّل ${f3(i.paid)} من ${f3(i.planned)} ر.ع، والمتبقي ${f3(i.planned - i.paid)} ر.ع قبل الراتب القادم.` });
      }
    }
    for (const [a, b] of findDuplicates(month)) {
      const name = month.categories.find((c) => c.id === b.catId)?.name || 'تحويل داخلي';
      out.push({ key: `dup:${period}:${a.id}:${b.id}`, kind: 'dup', level: 'warn', title: 'عملية مكررة محتملة', desc: `«${name}» ${f3(b.amount)} ر.ع بتاريخ ${arDate(b.date)} سُجّلت مرتين متتاليتين. احذف المكررة من «السجل» إن لم تكن مقصودة.` });
    }
    // سلامة البيانات بعد تعديل البنود: عمليات بلا بند في الدورة الجارية، وروابط معلّقة (دين/هدف/تنبيه حرج على بند محذوف)
    const known = new Set(month.categories.map((c) => c.id));
    const orphans = month.transactions.filter((t) => txType(t) !== 'transfer' && !known.has(t.catId)).length;
    const links = danglingLinks(store, iso);
    const reent = findReentries(month, loadReviewedSafe()).length;
    if (orphans || links.length || reent) {
      const parts = [reent ? `${reent} عملية محسوبة مرتين محتملة بعد إعادة التصنيف` : '', orphans ? `${orphans} عملية بلا بند` : '', ...links.map((l) => `${l.label} مرتبط ببند ${l.archived ? 'مؤرشف' : 'محذوف'}`)].filter(Boolean);
      out.push({ key: `integrity:${period}:${reent}:${orphans}:${links.map((l) => l.kind + l.ownerId).join(',')}`, kind: 'integrity', level: 'warn', title: 'بيانات تحتاج مراجعة بعد تعديل البنود', desc: `${parts.join('، ')}. راجعها من «الأدوات ← فحص سلامة البيانات». لم يُغيَّر شيء.` });
    }
    const bad = checkSummary(s);
    if (bad.length) out.push({ key: `mismatch:${period}`, kind: 'mismatch', level: 'bad', title: 'عدم تطابق في المؤشرات المالية', desc: `تعذّر التحقق من: ${bad.join('، ')}. لم تُعدَّل أي بيانات.` });
    for (const a of monthAlerts(month, store, iso)) {
      if (a.kind === 'over') out.push({ key: `over:${period}:${a.itemId}`, kind: 'over', level: 'bad', title: `«${a.name}» تجاوز ميزانيته`, desc: a.pct != null ? `تجاوز المخصص بمقدار ${f(a.amount)} ر.ع.` : `صُرف ${f(a.amount)} ر.ع دون مخصص.` });
      else if (a.kind === 'near') out.push({ key: `near:${period}:${a.itemId}`, kind: 'near', level: 'warn', title: `«${a.name}» قارب على النفاد`, desc: `صُرف ${Math.round(a.pct * 100)}٪ من المخصص، والمتبقي ${f(a.amount)} ر.ع.` });
      else if (a.kind === 'due') out.push({ key: `due:${a.itemId}:${a.date}`, kind: 'due', level: 'warn', title: 'موعد دفع قريب', desc: `«${a.name}» ${f(a.amount)} ر.ع يستحق ${a.days === 0 ? 'اليوم' : `في ${arDate(a.date)}`}.` });
      else if (a.kind === 'overdue') out.push({ key: `overdue:${a.itemId}:${a.date}`, kind: 'overdue', level: 'bad', title: 'دفعة متأخرة', desc: `«${a.name}» ${f(a.amount)} ر.ع كان مستحقاً في ${arDate(a.date)}.` });
      else if (a.kind === 'debtDue') out.push({ key: `debtDue:${a.debtId}:${a.date}`, kind: 'due', level: 'warn', title: 'قسط قريب', desc: `قسط «${a.name}» ${f(a.amount)} ر.ع في ${arDate(a.date)}.` });
      else if (a.kind === 'debtOverdue') out.push({ key: `debtOverdue:${a.debtId}:${a.date}`, kind: 'overdue', level: 'bad', title: 'قسط متأخر', desc: `قسط «${a.name}» كان مستحقاً في ${arDate(a.date)}.` });
    }
  }
  // موعد الراتب المجدول (ليس تأكيداً للإيداع)
  const c = salaryCountdown(today, store.settings || {});
  if (c.daysLeft <= SALARY_SOON_DAYS) {
    const next = `${c.next.y}-${pad(c.next.m)}-${pad(c.next.d)}`;
    out.push({ key: `salary:${next}`, kind: 'salary', level: 'info', title: c.isToday ? 'اليوم موعد الراتب المجدول' : 'موعد الراتب قريب',
      desc: c.isToday ? `موعد الراتب المجدول اليوم (${arDate(next)}). هذا موعد مجدول وليس تأكيداً للإيداع.` : `الراتب المجدول بعد ${c.daysLeft} ${c.daysLeft === 1 ? 'يوم' : c.daysLeft === 2 ? 'يومين' : 'أيام'} (${arDate(next)}).` });
  }
  return out;
}

// مزامنة السجل مع الحالات الحالية. يعيد الحالة نفسها (نفس المرجع) إذا لم يتغير شيء.
// الحالات الحرجة تحمل escalate (مقدار التجاوز بالبيسة): إذا زاد التجاوز بعد التنبيه يُنشأ تنبيه جديد بالمقدار الجديد
// (أو يُحدَّث التنبيه السابق إن لم يُقرأ بعد، فلا يتكرر)؛ ونقص التجاوز لا يُنشئ شيئاً.
const toItem = (c, id, nowIso) => {
  const it = { id, key: c.key, kind: c.kind, level: c.level, title: c.title, desc: c.desc, at: nowIso, read: false };
  if (c.level === 'critical') Object.assign(it, { advice: c.advice, itemId: c.itemId, monthId: c.monthId, excess: c.excess });
  return it;
};
export function syncNotifications(state, conditions, nowIso) {
  const live = new Set(conditions.map((c) => c.key));
  let changed = false;
  const active = { ...state.active };
  const peak = { ...(state.peak || {}) };
  const hidden = { ...(state.hidden || {}) };
  let seq = state.seq;
  let items = state.items;
  const added = [];
  for (const c of conditions) {
    if (active[c.key]) {
      if (c.escalate == null) continue; // قائمة مسبقاً: لا تكرار
      if (peak[c.key] == null) { peak[c.key] = c.escalate; changed = true; continue; }
      if (c.escalate <= peak[c.key]) continue;
      peak[c.key] = c.escalate; changed = true;
      const prev = items.find((i) => i.key === c.key && !i.read);
      if (prev) { items = items.filter((i) => i !== prev); added.push({ ...toItem(c, prev.id, nowIso) }); continue; }
      seq += 1; active[c.key] = seq;
      added.push(toItem(c, `${c.key}#${seq}`, nowIso));
      continue;
    }
    seq += 1;
    active[c.key] = seq;
    if (c.escalate != null) peak[c.key] = c.escalate;
    added.push(toItem(c, `${c.key}#${seq}`, nowIso));
    changed = true;
  }
  for (const k of Object.keys(active)) {
    if (!live.has(k)) { delete active[k]; delete peak[k]; delete hidden[k]; changed = true; } // زالت الحالة: يمكن أن تُنشئ تنبيهاً جديداً إذا عادت
  }
  if (!changed) return state;
  // الأحدث أولاً، والسجل محدود الحجم (يُحذف الأقدم أولاً)
  items = [...added.reverse(), ...items].slice(0, MAX_ITEMS);
  return { ...state, items, active, seq, peak, hidden };
}

// ترتيب العرض: التنبيهات الحرجة القائمة أولاً، ثم الباقي (الأحدث أولاً في كل مجموعة)
export const displayOrder = (state) => {
  const top = (i) => (i.level === 'critical' && state.active[i.key] ? 0 : 1);
  return [...state.items].sort((a, b) => top(a) - top(b));
};
export const unreadCritical = (state) => state.items.some((i) => !i.read && i.level === 'critical');
// إخفاء شريط التحذير لحالة قائمة؛ يظهر من جديد إذا زاد التجاوز أو عادت الحالة بعد زوالها
export const hideBanner = (state, key) => (state.active[key] ? { ...state, hidden: { ...state.hidden, [key]: (state.peak || {})[key] ?? 0 } } : state);
export const bannerHidden = (state, c) => state.hidden?.[c.key] != null && state.hidden[c.key] >= (c.escalate ?? 0);

export const unreadCount = (state) => state.items.reduce((a, i) => a + (i.read ? 0 : 1), 0);
export const markAllRead = (state) => (unreadCount(state) ? { ...state, items: state.items.map((i) => (i.read ? i : { ...i, read: true })) } : state);
// الحذف يزيل التنبيه من السجل فقط؛ يبقى مفتاح الحالة نشطاً فلا يُعاد إنشاؤه ما دامت الحالة قائمة
export const deleteNotification = (state, id) => ({ ...state, items: state.items.filter((i) => i.id !== id) });
export const clearNotifications = (state) => ({ ...state, items: [] });

export function loadNotifState() {
  try { return normalizeNotifState(JSON.parse(localStorage.getItem(NOTIF_KEY))); } catch (e) { return emptyNotifState(); }
}
export function saveNotifState(state) {
  try { localStorage.setItem(NOTIF_KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
}
