// العد التنازلي للراتب القادم — حساب بالأيام التقويمية بتوقيت مسقط (Asia/Muscat)
// الموعد مجدول فقط: لا يعني إيداع الراتب، ولا يضيف أي عملية أو يغيّر أي بيانات.

export const TZ = 'Asia/Muscat';
export const DEFAULT_PAY_DAY = 23;

const pad = (n) => String(n).padStart(2, '0');
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1..12
// يوم الصرف في شهر معين؛ إن لم يوجد (مثل 31 في نوفمبر) فآخر يوم في الشهر
export const payDateIn = (y, m, day) => ({ y, m, d: Math.min(Math.max(1, day), daysInMonth(y, m)) });
const shift = (y, m, k) => { const t = y * 12 + (m - 1) + k; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };
const serial = ({ y, m, d }) => Date.UTC(y, m - 1, d) / 86400000; // رقم اليوم: فرق تقويمي دقيق
export const iso = ({ y, m, d }) => `${y}-${pad(m)}-${pad(d)}`;

// تاريخ اليوم في مسقط لأي لحظة زمنية
export function todayIn(now = new Date(), tz = TZ) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return { y: parts.year, m: parts.month, d: parts.day };
}

// الملّي ثانية حتى منتصف الليل القادم في مسقط (لتحديث العد عند تغيّر اليوم)
export function msUntilMidnight(now = new Date(), tz = TZ) {
  const t = todayIn(now, tz);
  for (let h = 0; h < 30; h++) {
    const probe = new Date(now.getTime() + h * 3600000);
    const p = todayIn(probe, tz);
    if (p.d !== t.d || p.m !== t.m || p.y !== t.y) {
      // ابحث بدقة الدقيقة داخل الساعة التي تغيّر فيها اليوم
      let lo = now.getTime() + (h - 1) * 3600000, hi = probe.getTime();
      while (hi - lo > 1000) { const mid = Math.floor((lo + hi) / 2); const q = todayIn(new Date(mid), tz); if (q.d === t.d && q.m === t.m && q.y === t.y) lo = mid; else hi = mid; }
      return Math.max(1000, hi - now.getTime() + 500);
    }
  }
  return 3600000;
}

// ---------- دورة الراتب (من يوم الصرف إلى اليوم السابق لصرف الراتب التالي) ----------
// العطلة الأسبوعية في عُمان: الجمعة (5) والسبت (6). إذا صادف يوم الصرف عطلة أسبوعية أو رسمية:
// payShift = 'before' (افتراضي): يُقدَّم إلى آخر يوم عمل قبله؛ 'after': يؤجَّل إلى أول يوم عمل بعده؛ 'none': بلا تعديل.
export const WEEKEND = [5, 6];
export const PAY_SHIFTS = { before: 'يُقدَّم إلى يوم العمل السابق', after: 'يؤجَّل إلى يوم العمل التالي', none: 'بلا تعديل' };
const fromSerial = (s) => { const d = new Date(s * 86400000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
const parseIso = (x) => { const [y, m, d] = String(x).split('-').map(Number); return { y, m, d }; };
export const isoSerial = (x) => serial(parseIso(x));
// يقبل رقم يوم الصرف (للتوافق مع الإصدارات السابقة) أو كائن الإعدادات { payDay, payShift, holidays }
export function payOpts(x) {
  const o = x && typeof x === 'object' ? x : { payDay: x };
  const day = Number.isInteger(o.payDay) && o.payDay >= 1 && o.payDay <= 31 ? o.payDay : DEFAULT_PAY_DAY;
  return { payDay: day, payShift: PAY_SHIFTS[o.payShift] ? o.payShift : 'before', holidays: Array.isArray(o.holidays) ? o.holidays : [] };
}
export const isOffDay = (dt, holidays = []) => WEEKEND.includes(new Date(serial(dt) * 86400000).getUTCDay()) || holidays.includes(iso(dt));
// موعد الصرف الفعلي في شهر ميلادي بعد تطبيق قاعدة العطل
export function payDateFor(y, m, x) {
  const o = payOpts(x);
  const base = payDateIn(y, m, o.payDay);
  if (o.payShift === 'none') return base;
  const step = o.payShift === 'after' ? 1 : -1;
  let s = serial(base);
  for (let k = 0; k < 31 && isOffDay(fromSerial(s), o.holidays); k++) s += step;
  return fromSerial(s);
}
// نطاق دورة راتب شهر (period = 'YYYY-MM'): من موعد صرفه إلى اليوم السابق لموعد الصرف التالي
export function cycleRange(period, x) {
  const [y, m] = period.split('-').map(Number);
  const start = payDateFor(y, m, x);
  const n = shift(y, m, 1);
  const next = payDateFor(n.y, n.m, x);
  return { start: iso(start), end: iso(fromSerial(serial(next) - 1)), next: iso(next), days: serial(next) - serial(start) };
}
// دورة الراتب التي يقع فيها تاريخ معين: 14 ديسمبر ⇐ «راتب نوفمبر» (23 نوفمبر – 22 ديسمبر)
export function cyclePeriodOf(isoDate, x) {
  const t = parseIso(isoDate);
  const p = (yy, mm) => `${yy}-${pad(mm)}`;
  if (serial(t) >= serial(payDateFor(t.y, t.m, x))) {
    // موعد الشهر التالي قد يُقدَّم إلى آخر أيام هذا الشهر (مثل يوم صرف 1)
    const n = shift(t.y, t.m, 1);
    return serial(t) >= serial(payDateFor(n.y, n.m, x)) ? p(n.y, n.m) : p(t.y, t.m);
  }
  const b = shift(t.y, t.m, -1);
  return p(b.y, b.m);
}
// تاريخ استحقاق يوم شهري (مثل قسط يوم 5) داخل دورة راتب: يوم 5 في دورة نوفمبر (23 نوفمبر – 22 ديسمبر) = 5 ديسمبر
export function dueInCycle(period, dueDay, x) {
  const r = cycleRange(period, x);
  const [y, m] = period.split('-').map(Number);
  const a = iso(payDateIn(y, m, dueDay));
  if (a >= r.start && a <= r.end) return a;
  const n = shift(y, m, 1);
  const b = iso(payDateIn(n.y, n.m, dueDay));
  if (b >= r.start && b <= r.end) return b;
  return a < r.start ? b : a;
}
// أول وآخر تاريخ مسموح لعمليات سجل راتب: يشمل الشهر الميلادي ودورة الراتب معاً (لا يرفض بيانات سابقة)
export function allowedRange(period, x) {
  const r = cycleRange(period, x);
  const [y, m] = period.split('-').map(Number);
  const calStart = `${period}-01`, calEnd = `${period}-${pad(daysInMonth(y, m))}`;
  return { min: r.start < calStart ? r.start : calStart, max: r.end > calEnd ? r.end : calEnd, cycle: r };
}

export function salaryCountdown(today, x = DEFAULT_PAY_DAY) {
  const o = payOpts(x);
  const thisPay = payDateFor(today.y, today.m, o);
  let next, prev;
  if (serial(today) <= serial(thisPay)) {
    next = thisPay;
    const p = shift(today.y, today.m, -1); prev = payDateFor(p.y, p.m, o);
  } else {
    const n = shift(today.y, today.m, 1); next = payDateFor(n.y, n.m, o);
    prev = thisPay;
  }
  const daysLeft = serial(next) - serial(today);
  const cycle = serial(next) - serial(prev);
  const elapsed = serial(today) - serial(prev);
  return { today, next, prev, daysLeft, isToday: daysLeft === 0, cycle, progress: cycle > 0 ? Math.min(1, elapsed / cycle) : 1, payDay: o.payDay, shifted: next.d !== payDateIn(next.y, next.m, o.payDay).d };
}
