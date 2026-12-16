// «فحص سلامة البيانات وسجل التعديلات»: يعرض المعادلات وقيمها من المصدر نفسه، وما يحتاج مراجعة المستخدم،
// وسجل التعديلات المالية مع التراجع. لا يغيّر أي بيانات إلا بضغطة صريحة من المستخدم.
import React, { useMemo, useState } from 'react';
import { CircleCheck, TriangleAlert, Undo2 } from 'lucide-react';
import { Card } from './ui.jsx';
import { fmt3, dateLabel, todayISO } from './data.js';
import { monthSummary, cycleOpts, checkSummary, pct2, txType, TX_TYPES } from './finance.js';
import { monthHealth } from './ledger.js';
import { cycleRange } from './schedule.js';
import { loadAudit } from './audit.js';
import { runAudit } from './integrity.js';

const when = (ms) => (ms ? new Date(ms).toLocaleString('ar-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : 'غير معروف');

export function DataHealth({ store, month, act, notify }) {
  const s = useMemo(() => monthSummary(month, todayISO(), cycleOpts(store, month, todayISO())), [month, store]);
  const h = useMemo(() => monthHealth(month, store.settings), [month, store.settings]);
  const bad = checkSummary(s);
  const [audit, setAudit] = useState(loadAudit);
  const names = Object.fromEntries(month.categories.map((c) => [c.id, c.name]));
  const live = month.categories.filter((c) => !c.archived);
  const [orphanTo, setOrphanTo] = useState('');
  const [askDel, setAskDel] = useState(null);
  // كل الدورات والروابط (يُحسب عند فتح هذه الأداة فقط)
  const [runN, setRunN] = useState(0);
  const all = useMemo(() => runAudit(store, todayISO()), [store, runN]);
  const [relink, setRelink] = useState({});
  const doRelink = (l) => {
    const to = relink[l.kind + l.ownerId];
    if (!to) return notify('اختر البند الجديد أولاً.');
    if (l.kind === 'debt') act.saveDebt({ ...store.debts.find((d) => d.id === l.ownerId), linkedCatId: to });
    else if (l.kind === 'goal') act.saveGoal({ ...store.goals.find((g) => g.id === l.ownerId), linkedCatId: to });
    else act.setSettings({ critical: { ...store.settings.critical, [l.kind === 'food' ? 'foodItem' : 'fuelItem']: to } });
    notify(`رُبط ${l.label} بـ«${names[to]}»`);
  };
  // الدورة التي يقع فيها تاريخ عملية خارج نطاق هذه الدورة (إن وُجد سجلها)
  const homeOf = (date) => store.months.find((m) => m.id !== month.id && m.period && (() => { const r = cycleRange(m.period, store.settings); return date >= r.start && date <= r.end; })());

  const F = [
    ['إجمالي الدخل', 'الراتب الأساسي + الدخل الإضافي (بلا سلف)', s.totalIncome],
    ['المبالغ المقترضة', 'السلف المستلمة (ليست دخلاً)', s.borrowed],
    ['الرصيد المرحّل', 'من الدورة السابقة', s.carryIn],
    ['إجمالي الأموال المتاحة', 'الدخل + السلف + المرحّل', s.available],
    ['إجمالي المخصصات', 'مجموع مخصصات البنود (المؤرشف: بقدر ما صُرف منه)', s.planned],
    ['صافي المصروفات والتحويلات', 'المصروفات والإيداعات − السحوبات والاسترجاعات (التحويل الداخلي لا يُحتسب)', s.paid],
    ['الرصيد الفعلي المتاح للصرف', 'الأموال المتاحة − صافي المصروفات', s.balance],
    ['المتبقي بعد المخصصات', 'الأموال المتاحة − إجمالي المخصصات (تخطيط)', s.afterAllocations],
    ['صافي المتبقي من المخصصات', 'المخصصات − المدفوع على البنود', s.allocRemaining],
    ['ما لم يُصرف من المخصصات', 'مجموع (المخصص − المدفوع) للبنود التي لم تبلغ مخصصها', s.unpaid],
    ['تجاوزات البنود', 'مجموع (المدفوع − المخصص) للبنود المتجاوزة', s.overspend],
    ['المتوقع نهاية الدورة', 'الرصيد الفعلي − ما لم يُصرف من المخصصات', s.forecast],
    ['الادخار والطوارئ', 'المدفوع على بنود الادخار وصندوق الطوارئ', s.held],
    ['المصروفات الاستهلاكية', 'صافي المصروفات − الادخار والطوارئ', s.consumption],
  ];
  const undo = (e) => {
    const r = act.undoAudit(e);
    if (!r.ok) return notify(r.note);
    setAudit(loadAudit()); notify(`تم التراجع: ${e.label}`);
  };
  const issues = h.orphans.length + h.archived.length + h.outside.length + h.similar.length + bad.length;

  return (
    <>
      <p className="-mt-2 text-sm text-muted">لـ<b className="text-ink">{month.label}</b> · الدورة <span className="num">{h.range ? `${dateLabel(h.range.start)} – ${dateLabel(h.range.end)}` : '—'}</span>. الفحص للقراءة فقط؛ لا يتغير شيء إلا بضغطة منك.</p>

      <Card className={`flex items-center gap-2 p-4 text-sm font-bold ${bad.length ? 'text-bad' : 'text-good'}`} id="health-status">
        {bad.length ? <TriangleAlert size={18} /> : <CircleCheck size={18} />}
        {bad.length ? `عدم تطابق في: ${bad.join('، ')}` : `كل المعادلات متطابقة (${issues ? `${issues} ملاحظة للمراجعة أدناه` : 'لا ملاحظات'})`}
      </Card>

      <Card className="flex flex-col gap-2 p-4" id="health-all">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 font-extrabold">الفحص الشامل لكل الدورات</p>
          <button type="button" id="audit-run" onClick={() => setRunN((n) => n + 1)} className="h-9 shrink-0 rounded-lg border border-accent/40 px-2.5 text-xs font-bold text-accent">إعادة الفحص</button>
        </div>
        <p className="text-xs text-muted">يعمل على بياناتك داخل جهازك فقط ولا يرسلها لأي جهة. يكشف التناقضات، واختلاف المؤشرات عن الحساب المرجعي المباشر من العمليات، والعمليات المكررة واليتيمة وخارج الدورة، والمخصصات المؤرشفة، وأخطاء ربط الديون والأهداف. لا يُعدَّل شيء إلا بضغطة منك.</p>
        <p id="audit-summary" className={`rounded-xl px-3 py-2 text-sm font-bold ${all.errors ? 'bg-bad/10 text-bad' : all.warns ? 'bg-warn/10 text-warn' : 'bg-good/10 text-good'}`}>
          {all.errors || all.warns ? `${all.errors} خطأ · ${all.warns} تنبيه · ${all.infos} ملاحظة` : `لا أخطاء ولا تنبيهات${all.infos ? ` · ${all.infos} ملاحظة للاطلاع` : ''}`} <span className="font-normal">({all.months.length} دورة)</span>
        </p>
        {all.issues.map((x, k) => (
          <div key={k} data-code={x.code} data-level={x.level} className={`flex flex-col gap-1 rounded-xl border p-2.5 text-[12px] ${x.level === 'error' ? 'border-bad/40 bg-bad/5' : x.level === 'warn' ? 'border-warn/40 bg-warn/5' : 'border-line'}`}>
            <p className="font-extrabold"><span className={x.level === 'error' ? 'text-bad' : x.level === 'warn' ? 'text-warn' : 'text-muted'}>{x.level === 'error' ? 'خطأ' : x.level === 'warn' ? 'تنبيه' : 'ملاحظة'}:</span> {x.title}{x.monthLabel ? <span className="font-normal text-muted"> · {x.monthLabel}</span> : null}</p>
            <p><b>السبب:</b> {x.cause}</p>
            <p><b>الحل المقترح:</b> {x.fix}</p>
            {x.monthId && x.monthId !== month.id && <button type="button" onClick={() => act.switchMonth(x.monthId)} className="h-8 self-start rounded-lg border border-line px-2.5 text-[11px] font-bold text-accent">فتح «{x.monthLabel}» للمراجعة</button>}
            {x.link && (
              <div className="flex gap-2">
                <select value={relink[x.link.kind + x.link.ownerId] || ''} onChange={(e) => setRelink({ ...relink, [x.link.kind + x.link.ownerId]: e.target.value })} className="input min-w-0 flex-1" aria-label={`البند الجديد لـ${x.link.label}`}>
                  <option value="">اختر البند المخصص…</option>
                  {live.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <button onClick={() => doRelink(x.link)} className="h-12 shrink-0 rounded-2xl bg-accent px-4 text-sm font-bold text-white">ربط</button>
              </div>
            )}
          </div>
        ))}
        <div className="flex flex-col divide-y divide-line text-[12px]">
          {all.months.map((m) => {
            const bad = m.mismatches.length + m.orphans;
            const notes = m.archived + m.outside + m.similar;
            return (
              <div key={m.id} className="flex items-center gap-2 py-1.5" data-month={m.period}>
                <span className="min-w-0 flex-1"><b>{m.label}</b><span className="block text-[10px] text-muted">المصروفات <span className="num">{fmt3(m.paid)}</span> · الرصيد <span className="num" dir="ltr">{fmt3(m.balance)}</span></span></span>
                <span className={`shrink-0 font-bold ${bad ? 'text-bad' : notes ? 'text-warn' : 'text-good'}`}>
                  {bad ? `${m.mismatches.length ? 'عدم تطابق' : ''}${m.mismatches.length && m.orphans ? ' · ' : ''}${m.orphans ? `${m.orphans} بلا بند` : ''}` : notes ? `${notes} للمراجعة` : 'سليمة'}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="p-4">
        <p className="mb-2 font-extrabold">المؤشرات ومعادلاتها</p>
        <dl className="flex flex-col divide-y divide-line text-[13px]" id="health-formulas">
          {F.map(([k, f, v]) => (
            <div key={k} className="flex items-start gap-2 py-1.5">
              <dt className="min-w-0 flex-1"><b>{k}</b><span className="block text-[11px] text-muted">{f}</span></dt>
              <dd className={`num shrink-0 font-extrabold ${v < 0 ? 'text-bad' : ''}`} dir="ltr">{fmt3(v)}</dd>
            </div>
          ))}
          <div className="flex items-start gap-2 py-1.5"><dt className="min-w-0 flex-1"><b>نسبة تغطية المخصصات</b><span className="block text-[11px] text-muted">الأموال المتاحة ÷ المخصصات</span></dt><dd className="num font-extrabold">{s.coverage == null ? '—' : pct2(s.coverage)}</dd></div>
        </dl>
      </Card>

      <Card className="flex flex-col gap-2 p-4" id="health-archived">
        <p className="font-extrabold">بنود مؤرشفة لها عمليات محسوبة <span className="num text-muted">({h.archived.length})</span></p>
        <p className="text-xs text-muted">عملياتها جزء من صافي المصروفات رغم أن البند لا يظهر في القوائم. إن أعدت تسجيل هذه المصروفات على بند جديد فقد تُحسب مرتين.</p>
        {h.archived.map(({ item, count, total }) => (
          <div key={item.id} className="flex items-center gap-2 rounded-xl bg-surface2 px-3 py-2 text-[13px]">
            <span className="min-w-0 flex-1"><b>{item.name}</b> · <span className="num">{count}</span> عملية · <span className="num">{fmt3(total)}</span> ر.ع</span>
            <button onClick={() => { act.sectionOp({ type: 'archiveItem', id: item.id, archived: false }, 'current'); notify(`أُعيد «${item.name}» إلى القوائم`); }} className="h-9 shrink-0 rounded-lg border border-accent/40 px-2.5 text-xs font-bold text-accent">إظهار البند</button>
          </div>
        ))}
      </Card>

      {h.orphans.length > 0 && (
        <Card className="flex flex-col gap-2 p-4" id="health-orphans">
          <p className="font-extrabold text-bad">عمليات بلا بند <span className="num">({h.orphans.length})</span></p>
          <p className="text-xs text-muted">بقيت من بنود حُذفت في إصدار سابق. محسوبة في صافي المصروفات؛ أسندها إلى بند لتظهر في الجداول.</p>
          <div className="flex gap-2">
            <select value={orphanTo} onChange={(e) => setOrphanTo(e.target.value)} className="input min-w-0 flex-1" aria-label="البند الذي تُسند إليه">
              <option value="">اختر البند…</option>
              {live.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button onClick={() => { const r = act.assignOrphans(orphanTo, `إسناد ${h.orphans.length} عملية بلا بند إلى «${names[orphanTo]}»`); notify(r.ok ? `أُسندت ${r.count} عملية` : r.note); setAudit(loadAudit()); }} className="h-12 shrink-0 rounded-2xl bg-accent px-4 text-sm font-bold text-white">إسناد</button>
          </div>
        </Card>
      )}

      <Card className="flex flex-col gap-2 p-4" id="health-outside">
        <p className="font-extrabold">عمليات خارج نطاق الدورة <span className="num text-muted">({h.outside.length})</span></p>
        <p className="text-xs text-muted">كل عملية محسوبة في السجل الذي سُجّلت فيه، مهما كان تاريخها. هذه تواريخها قبل بداية الدورة أو بعد نهايتها؛ انقلها إن كانت تخص دورة أخرى.</p>
        {h.outside.map((t) => {
          const home = homeOf(t.date);
          return (
            <div key={t.id} className="flex items-center gap-2 rounded-xl bg-surface2 px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1"><span className="num">{dateLabel(t.date)}</span> · {names[t.catId] || TX_TYPES[txType(t)]} · <span className="num">{fmt3(t.amount)}</span></span>
              {home
                ? <button onClick={() => { const r = act.moveTxToMonth(t.id, home.id); notify(r.ok ? `نُقلت إلى «${home.label}»` : r.note); setAudit(loadAudit()); }} className="h-9 shrink-0 rounded-lg border border-accent/40 px-2.5 text-xs font-bold text-accent">نقل إلى {home.label.replace(/^راتب شهر /, '')}</button>
                : <span className="shrink-0 text-[11px] text-muted">لا يوجد سجل لدورتها</span>}
            </div>
          );
        })}
      </Card>

      <Card className="flex flex-col gap-2 p-4" id="health-similar">
        <p className="font-extrabold">عمليات متشابهة للمراجعة <span className="num text-muted">({h.similar.length})</span></p>
        <p className="text-xs text-muted">نفس المبلغ على البند نفسه أو بالملاحظة نفسها. قد تكون مستقلة (اشتراك متكرر) أو مكررة بعد إعادة تصنيف. لا يُحذف شيء تلقائياً؛ قارن «وقت الإدخال» وقرّر.</p>
        {h.similar.map((g) => (
          <div key={g.map((t) => t.id).join()} className="flex flex-col gap-1 rounded-xl border border-line p-2">
            {g.map((t) => (
              <div key={t.id} className="flex items-center gap-2 text-[12px]">
                <span className="min-w-0 flex-1">
                  <b className="num">{dateLabel(t.date)}</b> · {names[t.catId] || 'بند محذوف'}{month.categories.find((c) => c.id === t.catId)?.archived ? ' (مؤرشف)' : ''} · <span className="num">{fmt3(t.amount)}</span>{t.note ? ` · ${t.note}` : ''}
                  <span className="block text-[10px] text-muted">أُدخلت: {when(t.created)}{t.movedFrom ? ' · نُقلت من بند آخر' : ''}</span>
                </span>
                {askDel === t.id
                  ? <button onClick={() => { act.delTx(t.id); setAskDel(null); setAudit(loadAudit()); notify('حُذفت العملية (يمكن التراجع من السجل)'); }} className="h-8 shrink-0 rounded-lg bg-bad px-2 text-[11px] font-bold text-white">تأكيد الحذف</button>
                  : <button onClick={() => setAskDel(t.id)} className="h-8 shrink-0 rounded-lg border border-bad/30 px-2 text-[11px] font-bold text-bad">حذف هذه</button>}
              </div>
            ))}
          </div>
        ))}
      </Card>

      <Card className="flex flex-col gap-2 p-4" id="audit-log">
        <p className="font-extrabold">سجل التعديلات المالية <span className="num text-muted">({audit.length})</span></p>
        <p className="text-xs text-muted">آخر {audit.length ? audit.length : ''} تعديل: حذف وتعديل ونقل العمليات، وتعديل المخصصات، وحذف البنود ودمجها. التراجع متاح إن لم يتغير الشهر بعد التعديل.</p>
        {audit.length === 0 && <p className="rounded-xl bg-surface2 px-3 py-2 text-sm text-muted">لا توجد تعديلات مسجلة بعد.</p>}
        {audit.map((e) => (
          <div key={e.id} className={`flex items-center gap-2 rounded-xl bg-surface2 px-3 py-2 text-[12px] ${e.undone ? 'opacity-60' : ''}`}>
            <span className="min-w-0 flex-1"><b>{e.label}</b><span className="block text-[10px] text-muted">{when(e.at)} · {e.monthLabel}{e.undone ? ' · تم التراجع' : ''}</span></span>
            {!e.undone && !e.noUndo && <button onClick={() => undo(e)} aria-label={`تراجع: ${e.label}`} className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line px-2 text-[11px] font-bold text-accent"><Undo2 size={12} />تراجع</button>}
          </div>
        ))}
      </Card>
    </>
  );
}
