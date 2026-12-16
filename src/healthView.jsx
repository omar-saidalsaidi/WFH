// «فحص سلامة البيانات وسجل التعديلات»: يعرض المعادلات وقيمها من المصدر نفسه، وما يحتاج مراجعة المستخدم،
// وسجل التعديلات المالية مع التراجع. لا يغيّر أي بيانات إلا بضغطة صريحة من المستخدم.
import React, { useMemo, useState } from 'react';
import { CircleCheck, TriangleAlert, Undo2 } from 'lucide-react';
import { Card } from './ui.jsx';
import { fmt3, dateLabel, todayISO } from './data.js';
import { monthSummary, cycleOpts, checkSummary, pct2, txType, TX_TYPES, toBaisa, isLoan } from './finance.js';
import { monthHealth, resolveReentry } from './ledger.js';
import { cycleRange } from './schedule.js';
import { loadAudit, loadReviewed, addReviewed } from './audit.js';
import { runAudit } from './integrity.js';

const when = (ms) => (ms ? new Date(ms).toLocaleString('ar-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : 'غير معروف');

export function DataHealth({ store, month, act, notify }) {
  const s = useMemo(() => monthSummary(month, todayISO(), cycleOpts(store, month, todayISO())), [month, store]);
  const [reviewed, setReviewed] = useState(loadReviewed);
  const h = useMemo(() => monthHealth(month, store.settings, reviewed), [month, store.settings, reviewed]);
  const bad = checkSummary(s);
  const [audit, setAudit] = useState(loadAudit);
  const names = Object.fromEntries(month.categories.map((c) => [c.id, c.name]));
  const live = month.categories.filter((c) => !c.archived);
  const [orphanTo, setOrphanTo] = useState('');
  const [askDel, setAskDel] = useState(null);
  // كل الدورات والروابط (يُحسب عند فتح هذه الأداة فقط)
  const [runN, setRunN] = useState(0);
  const all = useMemo(() => runAudit(store, todayISO(), reviewed), [store, runN, reviewed]);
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
  const issues = h.reentries.length + h.orphans.length + h.archived.length + h.outside.length + h.similar.length + bad.length;

  return (
    <>
      <p className="-mt-2 text-sm text-muted">لـ<b className="text-ink">{month.label}</b> · الدورة <span className="num">{h.range ? `${dateLabel(h.range.start)} – ${dateLabel(h.range.end)}` : '—'}</span>. الفحص للقراءة فقط؛ لا يتغير شيء إلا بضغطة منك.</p>

      <Card className={`flex items-center gap-2 p-4 text-sm font-bold ${bad.length ? 'text-bad' : 'text-good'}`} id="health-status">
        {bad.length ? <TriangleAlert size={18} /> : <CircleCheck size={18} />}
        {bad.length ? `عدم تطابق في: ${bad.join('، ')}` : `كل المعادلات متطابقة (${issues ? `${issues} ملاحظة للمراجعة أدناه` : 'لا ملاحظات'})`}
      </Card>

      <Reentries month={month} store={store} pairs={h.reentries} balance={s.balance} act={act} notify={notify}
        onDone={() => setAudit(loadAudit())} onDismiss={(k) => { setReviewed(addReviewed(k)); notify('سُجّلتا كعمليتين مستقلتين ولن تُعرضا مجدداً'); }} />

      <Reconcile month={month} s={s} />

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

// ---------- عمليات محسوبة مرتين بعد إعادة التصنيف ----------
// لكل زوج: العمليتان بمعرّفيهما وتواريخ إدخالهما ونقلهما، وأثر التصحيح على الرصيد (محسوب بالمحرك نفسه)،
// واختيار العملية التي تبقى، ثم تأكيد صريح. تُؤخذ نسخة احتياطية كاملة قبل التصحيح، ويمكن التراجع من سجل التعديلات.
function Reentries({ month, store, pairs, balance, act, notify, onDone, onDismiss }) {
  const [keep, setKeep] = useState({});
  const [ask, setAsk] = useState(null);
  const nameOf = (id) => { const c = month.categories.find((x) => x.id === id); return c ? `${c.name}${c.archived ? ' (مؤرشف)' : ''}` : 'بند محذوف'; };
  const plain = (id) => month.categories.find((x) => x.id === id)?.name || 'بند محذوف';
  if (!pairs.length) return null;
  const row = (t, tag) => (
    <div className="rounded-lg bg-surface2 px-2.5 py-1.5" data-tx={t.id}>
      <p><b>{tag}</b> · <span className="num">{dateLabel(t.date)}</span> · «{nameOf(t.catId)}» · <b className="num">{fmt3(t.amount)}</b> ر.ع{t.note ? ` · ${t.note}` : ''}</p>
      <p className="text-[10px] text-muted">المعرّف <span className="num" dir="ltr">{t.id}</span> · أُدخلت: {when(t.created)}{t.edited ? ` · عُدّلت: ${when(t.edited)}` : ''}{t.movedFrom || t.reclassFrom ? ` · نُقلت من «${plain(t.movedFrom || t.reclassFrom)}»${t.movedAt ? ` في ${when(t.movedAt)}` : ''}` : ''}</p>
    </div>
  );
  return (
    <Card className="flex flex-col gap-2 border-bad/40 p-4" id="health-reentry">
      <p className="font-extrabold text-bad">عمليات محسوبة مرتين بعد إعادة التصنيف <span className="num">({pairs.length})</span></p>
      <p className="text-xs text-muted">مصروف سُجّل على بند ثم أُعيد تسجيله على بند آخر، وبقيت العملية الأصلية محسوبة لأن بندها مؤرشف أو محذوف. اختر العملية التي تبقى؛ لا يُحذف شيء قبل تأكيدك، وتُؤخذ نسخة احتياطية كاملة قبل التصحيح.</p>
      {pairs.map((p) => {
        const k = keep[p.key] || 'orig';
        const after = resolveReentry(month, p.orig.id, p.re.id, k);
        const nb = after.ok ? monthSummary(after.month, todayISO(), cycleOpts(store, after.month, todayISO())).balance : null;
        const drop = k === 'orig' ? p.re : p.orig;
        return (
          <div key={p.key} data-pair={p.key} data-kind={p.kind} className="flex flex-col gap-1.5 rounded-xl border border-line p-2.5 text-[12px]">
            {row(p.orig, 'الأصلية')}
            {row(p.re, p.kind === 'moved' ? 'المسجلة قبل النقل' : 'المُعاد تسجيلها')}
            <div className="flex flex-col gap-1">
              {[['orig', `إبقاء الأصلية (${dateLabel(p.orig.date)}) على «${plain(p.re.catId)}» وحذف الأخرى`], ['re', `إبقاء المسجلة بتاريخ ${dateLabel(p.re.date)} وحذف الأصلية`]].map(([v, l]) => (
                <label key={v} className="flex items-center gap-2"><input type="radio" name={`keep-${p.key}`} value={v} checked={k === v} onChange={() => { setKeep({ ...keep, [p.key]: v }); setAsk(null); }} className="h-4 w-4 accent-[rgb(var(--accent))]" />{l}</label>
              ))}
            </div>
            {nb != null && <p className="reentry-effect rounded-lg bg-good/10 px-2.5 py-1.5 font-bold text-good">بعد التصحيح: الرصيد الفعلي من <span className="num" dir="ltr">{fmt3(balance)}</span> إلى <span className="num" dir="ltr">{fmt3(nb)}</span> ر.ع</p>}
            {!after.ok && <p className="font-bold text-bad">{after.note}</p>}
            {ask === p.key ? (
              <div className="flex flex-col gap-1.5 rounded-lg border border-bad/40 bg-bad/5 p-2">
                <p className="font-bold text-bad">سيُحذف: <span className="num">{dateLabel(drop.date)}</span> · «{plain(drop.catId)}» · <span className="num">{fmt3(drop.amount)}</span> ر.ع (المعرّف <span className="num" dir="ltr">{drop.id}</span>)</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="reentry-confirm h-10 rounded-lg bg-bad text-[12px] font-bold text-white" onClick={() => {
                    const r = act.resolveReentry(p.orig.id, p.re.id, k, `تصحيح عملية محسوبة مرتين: ${fmt3(drop.amount)} ر.ع («${plain(drop.catId)}» ${drop.date})`);
                    setAsk(null); onDone();
                    notify(r.ok ? 'صُحّحت: بقيت عملية واحدة (يمكن التراجع من سجل التعديلات)' : r.note);
                  }}>تأكيد التصحيح</button>
                  <button type="button" onClick={() => setAsk(null)} className="h-10 rounded-lg bg-surface2 text-[12px] font-bold text-muted">إلغاء</button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" disabled={!after.ok} onClick={() => setAsk(p.key)} className="reentry-fix h-10 rounded-lg bg-accent text-[12px] font-bold text-white disabled:opacity-40">مراجعة التصحيح</button>
                <button type="button" onClick={() => onDismiss(p.key)} className="reentry-dismiss h-10 rounded-lg border border-line text-[12px] font-bold text-muted">ليستا تكراراً</button>
              </div>
            )}
          </div>
        );
      })}
    </Card>
  );
}

// ---------- مطابقة الرصيد مع حسابك الشخصي ----------
// يُظهر مكوّنات الرصيد، والفرق عن الرصيد الذي تتوقعه، والعمليات أو الإيرادات التي يساوي مبلغها الفرق (منفردة أو كل اثنتين معاً).
// للقراءة فقط: لا يضيف تسوية ولا يغيّر أي مبلغ.
function Reconcile({ month, s }) {
  const [mine, setMine] = useState('');
  const v = parseFloat(mine);
  const has = mine.trim() !== '' && !isNaN(v);
  const diff = has ? toBaisa(s.balance) - toBaisa(v) : 0;
  const names = Object.fromEntries(month.categories.map((c) => [c.id, c.name]));
  const entries = useMemo(() => [
    ...month.transactions.filter((t) => txType(t) !== 'transfer').map((t) => ({ id: t.id, b: toBaisa(t.amount), label: `${TX_TYPES[txType(t)]} · ${dateLabel(t.date)} · «${names[t.catId] || 'بند محذوف'}»${t.note ? ` · ${t.note}` : ''}` })),
    ...(month.incomes || []).map((i) => ({ id: i.id, b: toBaisa(i.amount), label: `${isLoan(i) ? 'سلفة' : 'دخل'} · ${dateLabel(i.date)} · ${i.name}` })),
    ...(month.carryIn ? [{ id: 'carry', b: Math.abs(toBaisa(month.carryIn)), label: 'الرصيد المرحّل' }] : []),
  ], [month]);
  const matches = useMemo(() => {
    if (!has || diff === 0) return { one: [], two: [] };
    const d = Math.abs(diff);
    const one = entries.filter((e) => e.b === d);
    const two = [];
    for (let i = 0; i < entries.length && two.length < 8; i++) for (let j = i + 1; j < entries.length && two.length < 8; j++) {
      if (entries[i].b + entries[j].b === d || Math.abs(entries[i].b - entries[j].b) === d) two.push([entries[i], entries[j], entries[i].b + entries[j].b === d ? '+' : '−']);
    }
    return { one, two };
  }, [entries, diff, has]);
  return (
    <Card className="flex flex-col gap-2 p-4" id="health-reconcile">
      <p className="font-extrabold">مطابقة الرصيد مع حسابك</p>
      <dl className="num grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-muted">إجمالي الدخل</dt><dd dir="ltr" className="text-left">{fmt3(s.totalIncome)}</dd>
        <dt className="text-muted">+ المبالغ المقترضة</dt><dd dir="ltr" className="text-left">{fmt3(s.borrowed)}</dd>
        <dt className="text-muted">+ الرصيد المرحّل</dt><dd dir="ltr" className="text-left">{fmt3(s.carryIn)}</dd>
        <dt className="text-muted">− صافي المصروفات</dt><dd dir="ltr" className="text-left">{fmt3(s.paid)}</dd>
        <dt className="font-bold">= الرصيد الفعلي</dt><dd dir="ltr" className="text-left font-extrabold">{fmt3(s.balance)}</dd>
      </dl>
      <label htmlFor="rec-mine" className="text-sm font-bold text-muted">الرصيد حسب حسابك الشخصي</label>
      <input id="rec-mine" type="number" inputMode="decimal" step="0.001" value={mine} onChange={(e) => setMine(e.target.value)} placeholder="0.000" className="input num" />
      {has && (
        <div id="rec-result" className="flex flex-col gap-1 text-[12px]">
          {diff === 0 ? <p className="font-bold text-good">مطابق تماماً.</p> : (
            <>
              <p className="font-bold">الفرق: <span className="num" dir="ltr">{fmt3(Math.abs(diff) / 1000)}</span> ر.ع — رصيد المنصة {diff > 0 ? 'أعلى' : 'أقل'} من حسابك.</p>
              <p className="text-muted">{diff > 0
                ? 'أي أن مصروفاً بهذا المبلغ في حسابك غير مسجل هنا، أو أن دخلاً أو سلفة أو استرجاعاً مسجلاً هنا لا يدخل في حسابك.'
                : 'أي أن مصروفاً مسجلاً هنا غير موجود في حسابك (ربما مكرر)، أو أن دخلاً في حسابك غير مسجل هنا.'}</p>
              {matches.one.length > 0 && <><p className="font-bold">مبالغ تساوي الفرق:</p>{matches.one.map((e) => <p key={e.id} className="rec-match rounded-lg bg-surface2 px-2 py-1">{e.label} · <span className="num">{fmt3(e.b / 1000)}</span></p>)}</>}
              {matches.two.length > 0 && <><p className="font-bold">مبلغان مجموعهما أو فرقهما يساوي الفرق:</p>{matches.two.map(([a, b, op]) => <p key={a.id + b.id} className="rec-match rounded-lg bg-surface2 px-2 py-1">{a.label} ({fmt3(a.b / 1000)}) {op} {b.label} ({fmt3(b.b / 1000)})</p>)}</>}
              {!matches.one.length && !matches.two.length && <p className="text-muted">لا توجد عملية أو دخل بمبلغ الفرق نفسه. راجع مصروفات لم تُسجَّل بعد، أو تقريب مبالغ في حسابك.</p>}
            </>
          )}
        </div>
      )}
    </Card>
  );
}
