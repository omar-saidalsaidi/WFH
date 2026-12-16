// تصدير الملفات: Excel، ومشاركة/تنزيل أي ملف على الآيفون
import { loadDeferred } from './deferred.js';
import { monthSummary, annualSeries, pctLabel, txType, txSignedB, TX_TYPES } from './finance.js';

// مشاركة الملف عبر قائمة المشاركة في iOS، أو تنزيله مباشرة
export async function shareOrDownload(blob, fileName, title) {
  const file = new File([blob], fileName, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url; a.download = fileName; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
  } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
  return 'downloaded';
}

const pct = (x) => (x == null ? '' : Math.round(x * 1000) / 10);
let XLSX = null; // تُحمَّل عند أول تصدير
const sheet = (rows, widths) => {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((w) => ({ wch: w }));
  return ws;
};
const book = () => { const wb = XLSX.utils.book_new(); wb.Workbook = { Views: [{ RTL: true }] }; return wb; };
const toBlob = (wb) => new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

// summary: الملخص نفسه المعروض في اللوحة والتقرير (المصدر الوحيد)؛ يُحسب هنا فقط إن لم يُمرَّر
export async function monthWorkbook(month, cardName, sectionName, today, summary = null) {
  XLSX = await loadDeferred('xlsx');
  const s = summary || monthSummary(month, today);
  const wb = book();
  XLSX.utils.book_append_sheet(wb, sheet([
    ['تقرير مصاريف الراتب', month.label],
    [],
    ['الراتب الأساسي', s.salary],
    ['إجمالي الدخل الإضافي', s.extraIncome],
    ['إجمالي الدخل', s.totalIncome],
    ['مبالغ مقترضة (سلف، ليست دخلاً)', s.borrowed || 0],
    ['الرصيد المرحّل', s.carryIn],
    ['إجمالي الأموال المتاحة', s.available],
    ['إجمالي المخصصات', s.planned],
    ['المصروفات والتحويلات (صافي)', s.paid],
    ['نسبة التنفيذ ٪', pct(s.exec)],
    ['الرصيد الفعلي المتاح للصرف', s.balance],
    ['المتبقي بعد المخصصات (المتاح − المخصصات)', s.afterAllocations],
    ['صافي المتبقي من المخصصات', s.allocRemaining],
    ['نسبة تغطية المخصصات ٪', s.coverage == null ? '' : Math.round(s.coverage * 10000) / 100],
    ['غير المدفوع من المخطط', s.unpaid],
    ['المتوقع نهاية الدورة إن صُرفت بقية المخصصات', s.forecast],
    ['المتوقع حسب وتيرة الصرف الحالية', s.paceForecast],
    [],
    ['الادخار الفعلي', s.saving],
    ['صندوق الطوارئ', s.emergency],
    ['إجمالي المدخر والمحتجز', s.held],
    ['نسبة الادخار الشاملة من الدخل ٪', s.savingRate == null ? '' : Math.round(s.savingRate * 10000) / 100],
    ['المصروفات الفعلية باستثناء الادخار والطوارئ', s.consumption],
    ['السحوبات من الادخار والطوارئ', s.withdrawals],
    ['الاسترجاعات', s.refunds],
    ['التحويلات الداخلية (لا تُحتسب)', s.transfers],
  ], [30, 20]), 'الملخص');
  const rows = [['الفئة', 'البند', 'البطاقة', 'المخصص', 'المصروف', 'المتبقي', 'النسبة المتبقية ٪', 'العجز']];
  const remPct = (r) => (r.pct == null ? 'بلا مخصص' : Math.round(r.pct * 10) / 10);
  for (const sec of month.sections) {
    for (const i of s.items.filter((x) => x.group === sec.id)) {
      rows.push([sectionName(i.group), `${i.name}${i.archived ? ' (مؤرشف)' : ''}`, cardName(i.account), i.planned, i.paid, i.remaining, remPct(i.rem), i.remaining < 0 ? -i.remaining : 0]);
    }
  }
  rows.push(['', 'الإجمالي', '', s.planned, s.paid, s.rem.remaining, remPct(s.rem), '']);
  XLSX.utils.book_append_sheet(wb, sheet(rows, [24, 18, 14, 10, 10, 10, 16, 10]), 'المخطط والفعلي');
  const inc = [['التاريخ', 'الاسم', 'المبلغ', 'متكرر', 'النوع', 'ملاحظة']];
  for (const i of [...s.incomes].sort((a, b) => (a.date < b.date ? -1 : 1))) inc.push([i.date, i.name, i.amount, i.recurring ? 'نعم' : 'لا', i.kind === 'loan' ? 'سلفة (ليست دخلاً)' : 'دخل', i.note || '']);
  inc.push(['', 'إجمالي الدخل الإضافي', s.extraIncome, '', '', '']);
  if (s.borrowed) inc.push(['', 'إجمالي السلف', s.borrowed, '', '', '']);
  XLSX.utils.book_append_sheet(wb, sheet(inc, [12, 20, 10, 8, 16, 30]), 'الدخل الإضافي');
  const names = Object.fromEntries(month.categories.map((c) => [c.id, c.name]));
  const tx = [['التاريخ', 'النوع', 'البند', 'البطاقة', 'المبلغ', 'الأثر على الرصيد', 'ملاحظة']];
  for (const t of [...month.transactions].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const k = txType(t);
    tx.push([t.date, TX_TYPES[k], k === 'transfer' ? `${cardName(t.account)} ← ${cardName(t.to)}` : names[t.catId] || 'بند محذوف', cardName(t.account), t.amount, -txSignedB(t) / 1000, t.note || '']);
  }
  XLSX.utils.book_append_sheet(wb, sheet(tx, [12, 18, 18, 14, 10, 12, 30]), 'العمليات');
  return toBlob(wb);
}

export async function annualWorkbook(store, endPeriod) {
  XLSX = await loadDeferred('xlsx');
  const a = annualSeries(store, endPeriod);
  const wb = book();
  const rows = [['الفترة', 'الشهر', 'الراتب الأساسي', 'الدخل الإضافي', 'المخطط', 'المدفوع', 'الفائض/العجز', 'الادخار']];
  for (const r of a.rows) rows.push([r.period, r.empty ? 'لا بيانات' : r.label, r.salary, r.extra, r.planned, r.paid, r.surplus, r.saved]);
  rows.push(['', 'الإجمالي', a.totals.salary, a.totals.extra, a.totals.planned, a.totals.paid, a.totals.surplus, a.totals.saved]);
  XLSX.utils.book_append_sheet(wb, sheet(rows, [10, 24, 12, 12, 10, 10, 12, 10]), 'المقارنة السنوية');
  const top = [['البند', 'المدفوع خلال الفترة']];
  for (const t of a.top) top.push([t.name, t.paid]);
  XLSX.utils.book_append_sheet(wb, sheet(top, [24, 18]), 'أكثر البنود');
  return toBlob(wb);
}
