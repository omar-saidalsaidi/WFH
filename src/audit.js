// سجل تدقيق التعديلات المالية مع إمكانية التراجع (مستقل عن البيانات المالية، مفتاح تخزين خاص)
// كل قيد يحفظ نسخة الشهر قبل التعديل وتوقيعه بعده. التراجع مسموح فقط إن لم يتغير الشهر منذ ذلك التعديل،
// حتى لا يمحو التراجع تعديلات لاحقة.
import { monthSig } from './ledger.js';

export const AUDIT_KEY = 'salary-tracker-omr-audit';
export const AUDIT_MAX = 30; // كل قيد يحمل نسخة الشهر قبل التعديل، فيُحدّ العدد حفاظاً على مساحة التخزين

export function loadAudit() {
  try { const v = JSON.parse(localStorage.getItem(AUDIT_KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function saveAudit(list) {
  try { localStorage.setItem(AUDIT_KEY, JSON.stringify(list)); } catch (e) { /* المساحة ممتلئة: السجل اختياري */ }
}

// قيد جديد (الأحدث أولاً)
export function entryFor(label, before, after, at = Date.now()) {
  return { id: `a${at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at, label, monthId: before.id, monthLabel: before.label, before, afterSig: monthSig(after) };
}
export const addEntry = (list, e) => [e, ...list].slice(0, AUDIT_MAX);
export function pushAudit(e) { const list = addEntry(loadAudit(), e); saveAudit(list); return list; }
export function markUndone(id) { const list = loadAudit().map((x) => (x.id === id ? { ...x, undone: Date.now() } : x)); saveAudit(list); return list; }

// يعيد { store, ok, note }
export function undoEntry(store, e) {
  const m = store.months.find((x) => x.id === e.monthId);
  if (!m) return { store, ok: false, note: 'الشهر لم يعد موجوداً.' };
  if (e.noUndo) return { store, ok: false, note: 'هذا التعديل يمس أكثر من شهر؛ أعده بالنقل العكسي.' };
  if (e.undone) return { store, ok: false, note: 'تم التراجع عن هذا التعديل مسبقاً.' };
  if (monthSig(m) !== e.afterSig) return { store, ok: false, note: 'تغيّر الشهر بعد هذا التعديل؛ تراجع عن التعديلات الأحدث أولاً.' };
  return { store: { ...store, months: store.months.map((x) => (x.id === e.monthId ? e.before : x)) }, ok: true };
}

// أزواج «إعادة تسجيل» أكّد المستخدم أنها عمليات مستقلة (ليست تكراراً): تُحفظ منفصلة عن البيانات المالية
export const REVIEWED_KEY = 'salary-tracker-omr-reviewed';
export function loadReviewed() {
  try { const v = JSON.parse(localStorage.getItem(REVIEWED_KEY)); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
export function addReviewed(key) {
  const list = [...new Set([...loadReviewed(), key])];
  try { localStorage.setItem(REVIEWED_KEY, JSON.stringify(list)); } catch (e) { /* اختياري */ }
  return list;
}
