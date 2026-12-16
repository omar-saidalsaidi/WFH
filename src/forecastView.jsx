// تفاصيل «المتوقع نهاية الدورة إن صُرفت بقية المخصصات»: المعادلة ومصدر كل مبلغ والبنود المكونة
// تُعرض في التقرير (وتُطبع في PDF) وفي بطاقة التوقع؛ القيم من forecastBreakdown (المصدر نفسه للوحة والتقرير)
import React from 'react';
import { fmt3 } from './data.js';
import { forecastBreakdown } from './finance.js';

const sg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt3(Math.abs(v))}`;
function Line({ k, v, strong, signed }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-0.5 ${strong ? 'font-extrabold' : ''}`}>
      <dt className={strong ? '' : 'text-muted'}>{k}</dt>
      <dd className={`num shrink-0 ${v < 0 ? 'text-bad' : ''}`} dir="ltr">{signed ? sg(v) : fmt3(v)}</dd>
    </div>
  );
}

export function ForecastDetails({ s, id }) {
  const f = forecastBreakdown(s);
  if (f.isPast) {
    return (
      <div id={id} className="pdf-avoid rounded-xl border border-line p-3 text-[12px]">
        <p className="mb-1 font-extrabold">رصيد نهاية الدورة</p>
        <p className="text-muted">الدورة منتهية، فلا مصروفات قادمة: رصيد نهاية الدورة = الرصيد الفعلي <span className="num" dir="ltr">{fmt3(f.balance)}</span>.</p>
      </div>
    );
  }
  return (
    <div id={id} className="pdf-avoid flex flex-col gap-2 rounded-xl border border-line p-3 text-[12px]">
      <p className="font-extrabold">كيف حُسب «المتوقع نهاية الدورة إن صُرفت بقية المخصصات»</p>
      <p className="rounded-lg bg-surface2 px-2 py-1.5 font-bold">المتوقع = الرصيد الفعلي − Σ (مخصص البند − المدفوع عليه) للبنود التي لم تبلغ مخصصها</p>
      <dl>
        <Line k="إجمالي الدخل (الراتب + الدخل الإضافي)" v={f.totalIncome} />
        {f.borrowed ? <Line k="المبالغ المقترضة (سلف)" v={f.borrowed} signed /> : null}
        {f.carryIn ? <Line k="الرصيد المرحّل" v={f.carryIn} signed /> : null}
        <Line k="صافي المصروفات والتحويلات (كل عملية مرة واحدة)" v={-f.paid} signed />
        <Line k="= الرصيد الفعلي" v={f.balance} strong />
        <Line k={`ما لم يُصرف بعد من مخصصات البنود (${f.rows.length} بند)`} v={-f.unpaid} signed />
        <Line k="= المتوقع نهاية الدورة" v={f.forecast} strong />
      </dl>
      {f.rows.length > 0 && (
        <table className="rtable">
          <thead><tr><th>البند</th><th>المخصص</th><th>المدفوع</th><th>لم يُصرف</th></tr></thead>
          <tbody>
            {f.rows.map((r) => <tr key={r.id}><td>{r.name}</td><td className="num">{fmt3(r.planned)}</td><td className="num">{fmt3(r.paid)}</td><td className="num font-bold">{fmt3(r.unpaid)}</td></tr>)}
            <tr><td className="font-extrabold">المجموع</td><td /><td /><td className="num font-extrabold">{fmt3(f.unpaid)}</td></tr>
          </tbody>
        </table>
      )}
      <p className="text-muted">البنود التي بلغت مخصصها أو تجاوزته لا يُطرح لها شيء (تجاوزها داخل في الرصيد الفعلي مرة واحدة). البند المؤرشف مخصصه بقدر ما صُرف منه.</p>
      {f.pace.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-line pt-2">
          <p className="font-extrabold">تقدير منفصل: حسب وتيرة الصرف اليومية الحالية</p>
          <p className="text-muted">إن استمر الصرف اليومي الحالي (اليوم <span className="num">{f.paceDay}</span> من <span className="num">{f.paceLen}</span> يوماً في الدورة) على البنود اليومية، فقد تتجاوز مخصصاتها بـ:</p>
          <dl>
            {f.pace.map((r) => <Line key={r.id} k={`${r.name}: ${fmt3(r.paid)} حتى الآن ← ${fmt3(r.projected)} متوقعة (المخصص ${fmt3(r.planned)})`} v={-r.paceOver} signed />)}
            <Line k="= المتوقع حسب وتيرة الصرف الحالية" v={f.paceForecast} strong />
          </dl>
          <p className="text-muted">التقارير قبل 16 ديسمبر 2026 كانت تطرح هذا التقدير أيضاً تحت اسم «إن صُرفت بقية المخصصات»، فكانت القيمة <span className="num" dir="ltr">{fmt3(f.legacy)}</span> بدل <span className="num" dir="ltr">{fmt3(f.forecast)}</span>. الفرق <span className="num">{fmt3(f.paceOver)}</span> هو تقدير الوتيرة وحده.</p>
        </div>
      )}
    </div>
  );
}
