// «إدارة الراتب والدخل» (صفحة الأدوات): الراتب الأساسي والدخل الإضافي للشهر المالي المفتوح.
// منطق الحساب نفسه في finance.js؛ هنا الإدخال والتعديل فقط.
import React, { useEffect, useState } from 'react';
import { Check, Pencil, Trash2, Repeat, Plus } from 'lucide-react';
import { Field, PrimaryButton, Card } from './ui.jsx';
import { fmt, fmtShort, dateLabel, todayISO, uid } from './data.js';
import { sumOMR, toBaisa, isLoan } from './finance.js';
import { allowedRange } from './schedule.js';
import { SalaryCard } from './salaryCard.jsx';
import { ColorPicker } from './colorView.jsx';

const SUGGESTED = ['مكافأة', 'بدل سفر', 'عمل إضافي', 'عائد استثمار', 'دخل جانبي', 'مبلغ مسترد', 'سلفة', 'مبلغ آخر'];
const LOAN_NAMES = /سلف|قرض|دين|اقتراض|استلاف/;
const monthName = (l) => (l || '').replace(/^راتب شهر /, '');

// بناء قيد الدخل أو السلفة (مسار واحد للتسجيل اليدوي والصوتي):
// السلفة الجديدة تُضاف إلى «الديون» لمتابعة سدادها، ومرتبطة ببند «الدين» إن وُجد ولم يكن مرتبطاً بدين آخر.
export function buildIncome(f, { debts = [], hasDebtItem = false } = {}) {
  const entry = { id: f.id || `inc${uid()}`, name: String(f.name).trim(), amount: toBaisa(f.amount) / 1000, date: f.date, note: String(f.note || '').trim(), recurring: f.loan ? false : !!f.recurring };
  if (f.loan) entry.kind = 'loan';
  let debt = null;
  if (f.loan && !f.id && f.track) {
    const linked = hasDebtItem && !debts.some((d) => d.linkedCatId === 'debt');
    debt = { id: `d${uid()}`, payments: [], name: entry.name, opening: entry.amount, asOf: entry.date, installment: 0, dueDay: null, linkedCatId: linked ? 'debt' : null, fromIncomeId: entry.id };
    entry.debtId = debt.id;
  }
  return { entry, debt };
}

export function SalaryIncomeManager({ month, store, act, notify }) {
  const [picker, setPicker] = useState(false);
  const list = [...(month.incomes || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  const extra = sumOMR(list.filter((i) => !isLoan(i)), (i) => i.amount); // السلف ليست دخلاً
  const total = (toBaisa(month.salary) + toBaisa(extra)) / 1000;
  return (
    <>
      <p className="-mt-2 text-sm text-muted">للشهر المالي المفتوح: <b className="text-ink">{monthName(month.label)}</b>. لكل شهر راتبه ودخله المستقل؛ لتعديل شهر آخر افتحه من اسم الشهر أعلى الصفحة.</p>
      <SalaryCard salary={month.salary} extra={extra} total={total} count={list.length} color={store.settings.cardColors.salary} onColor={() => setPicker(true)} />
      {picker && (
        <ColorPicker store={store} notify={notify} onClose={() => setPicker(false)}
          target={{ kind: 'summary', id: 'salary', name: 'بطاقة الراتب الأساسي', color: store.settings.cardColors.salary }}
          onApply={(color) => { act.setSettings({ cardColors: { ...store.settings.cardColors, salary: color } }); notify(color ? 'تم تطبيق اللون على كل الأشهر' : 'استُعيد اللون الافتراضي'); }} />
      )}
      <SalaryEditor key={`${month.id}-${month.salary}`} month={month} act={act} notify={notify} />
      <IncomeManager key={month.id} month={month} list={list} total={extra} act={act} notify={notify} settings={store.settings} hasDebtItem={month.categories.some((c) => c.id === 'debt' && !c.archived)} debts={store.debts} />
    </>
  );
}

function SalaryEditor({ month, act, notify }) {
  const [v, setV] = useState(String(month.salary));
  const [err, setErr] = useState('');
  const save = (e) => {
    e.preventDefault();
    const n = parseFloat(v);
    if (isNaN(n) || n <= 0) return setErr('أدخل مبلغاً أكبر من صفر.');
    act.setSalary(toBaisa(n) / 1000); setErr('');
    notify(`الراتب الأساسي لـ ${monthName(month.label)}: ${fmtShort(n)} ر.ع`);
  };
  return (
    <Card className="p-4">
      <form noValidate onSubmit={save} className="flex flex-col gap-2">
        <label htmlFor="salary-input" className="text-sm font-extrabold">الراتب الأساسي</label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <input id="salary-input" type="number" inputMode="decimal" step="0.001" min="0" value={v} onChange={(e) => { setV(e.target.value); setErr(''); }}
              className="input num h-12 pe-4 ps-12 text-xl font-extrabold" />
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">ر.ع</span>
          </div>
          <button type="submit" className="h-12 shrink-0 rounded-2xl bg-accent px-5 font-bold text-white">حفظ الراتب</button>
        </div>
        {err && <p className="text-sm font-bold text-bad" role="alert">{err}</p>}
        <p className="text-xs text-muted">العلاوات والمكافآت تُسجَّل في الدخل الإضافي أدناه، ولا تغيّر الراتب الأساسي.</p>
      </form>
    </Card>
  );
}

function IncomeManager({ month, list, total, act, notify, settings, hasDebtItem, debts }) {
  // التواريخ المسموحة: الشهر الميلادي ودورة الراتب معاً (مثل 23 نوفمبر – 22 ديسمبر لراتب نوفمبر)
  const range = allowedRange(month.period, settings);
  const today = todayISO();
  const defDate = today >= range.min && today <= range.max ? today : range.cycle.start;
  const empty = { id: null, name: '', amount: '', date: defDate, note: '', recurring: false, loan: false, track: true };
  const [f, setF] = useState(empty);
  const [del, setDel] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { setF(empty); setDel(null); setErr(''); }, [month.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    const next = { ...f, [k]: v };
    if (k === 'name' && !f.id && LOAN_NAMES.test(v) && !LOAN_NAMES.test(f.name)) next.loan = true; // اقتراح: الاسم يدل على سلفة
    if (k === 'loan' && v) next.recurring = false;
    setF(next); setErr('');
  };
  const pick = (n) => { setF({ ...f, name: n, ...(LOAN_NAMES.test(n) && !f.id ? { loan: true, recurring: false } : {}) }); setErr(''); };

  const save = (e) => {
    e.preventDefault();
    const amount = parseFloat(f.amount);
    if (!f.name.trim()) return setErr('اكتب اسماً للدخل، مثل «مكافأة».');
    if (isNaN(amount) || amount <= 0) return setErr('أدخل مبلغاً أكبر من صفر.');
    if (!f.date || f.date < range.min || f.date > range.max) return setErr(`اختر تاريخاً بين ${dateLabel(range.min)} و${dateLabel(range.max)} (دورة هذا الراتب).`);
    const { entry, debt } = buildIncome({ ...f, amount }, { debts, hasDebtItem });
    if (debt) act.saveDebt(debt);
    act.saveIncome(entry);
    notify(f.id ? 'تم تعديل الدخل' : f.loan ? `سُجّلت السلفة ${fmtShort(entry.amount)} ر.ع${entry.debtId ? ' وأُضيفت إلى الديون' : ''}` : `أُضيف ${fmtShort(entry.amount)} ر.ع: ${entry.name}`);
    setF(empty);
  };

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-extrabold">الدخل الإضافي والسلف</p>
        <p className="text-sm">الدخل <b className="num">{fmt(total)}</b> ر.ع</p>
      </div>
      {list.some(isLoan) && <p className="-mt-1 text-xs text-muted">سلف مستلمة: <b className="num text-warn">{fmt(sumOMR(list.filter(isLoan), (i) => i.amount))}</b> ر.ع — تُضاف إلى الرصيد المتاح ولا تُحسب دخلاً.</p>}
      <p className="-mt-1 text-[11px] text-muted">دورة هذا الراتب: <span className="num">{dateLabel(range.cycle.start)}</span> – <span className="num">{dateLabel(range.cycle.end)}</span></p>
      {list.length > 0 ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {list.map((i) => (
            <li key={i.id} className="flex items-center gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 font-bold"><span className="truncate">{i.name}</span>{i.recurring && <Repeat size={13} className="shrink-0 text-accent" aria-label="متكرر" />}{isLoan(i) && <span className="shrink-0 rounded-md bg-warn/15 px-1.5 py-0.5 text-[10px] font-extrabold text-warn">سلفة</span>}</p>
                <p className="truncate text-[11px] text-muted">{dateLabel(i.date)}{i.note ? ` · ${i.note}` : ''}</p>
              </div>
              <span className={`num font-extrabold ${isLoan(i) ? 'text-warn' : 'text-good'}`} dir="ltr">+{fmt(i.amount)}</span>
              {del === i.id ? (
                <button type="button" onClick={() => { act.deleteIncome(i.id); const d = i.debtId && debts.find((x) => x.id === i.debtId); if (d) act.delDebt(d.id); setDel(null); notify(d ? 'حُذفت السلفة والدين المرتبط بها' : 'حُذف الدخل'); if (f.id === i.id) setF(empty); }} className="h-9 rounded-lg bg-bad px-2.5 text-xs font-bold text-white">تأكيد الحذف</button>
              ) : (
                <>
                  <button type="button" onClick={() => setF({ ...i, amount: String(i.amount), note: i.note || '', loan: isLoan(i), track: false })} aria-label={`تعديل ${i.name}`} className="grid h-9 w-9 place-items-center rounded-lg text-muted"><Pencil size={15} /></button>
                  <button type="button" onClick={() => setDel(i.id)} aria-label={`حذف ${i.name}`} className="grid h-9 w-9 place-items-center rounded-lg text-bad"><Trash2 size={15} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="rounded-xl bg-surface2 px-3 py-2.5 text-sm text-muted">لا يوجد دخل إضافي لهذا الشهر.</p>}

      <form noValidate onSubmit={save} className="flex flex-col gap-3 border-t border-line pt-3">
        <p className="text-sm font-extrabold">{f.id ? 'تعديل الدخل' : 'إضافة دخل أو سلفة'}</p>
        <Field label="الاسم" htmlFor="inc-name">
          <input id="inc-name" value={f.name} onChange={set('name')} className="input" placeholder="مثال: مكافأة" maxLength={40} />
        </Field>
        <div className="no-scrollbar -mx-4 -mt-1 flex shrink-0 gap-1.5 overflow-x-auto px-4 py-0.5" aria-label="أسماء مقترحة">
          {SUGGESTED.map((n) => <button key={n} type="button" onClick={() => pick(n)} className={`pill text-xs ${f.name === n ? 'pill-on' : 'pill-off'}`}>{n}</button>)}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="المبلغ (ر.ع)" htmlFor="inc-amount">
            <input id="inc-amount" type="number" inputMode="decimal" step="0.001" min="0" value={f.amount} onChange={set('amount')} className="input num text-lg font-bold" placeholder="0.000" />
          </Field>
          <Field label="تاريخ الاستلام" htmlFor="inc-date">
            <input id="inc-date" type="date" value={f.date} min={range.min} max={range.max} onChange={set('date')} className="input num" />
          </Field>
        </div>
        <Field label="ملاحظة (اختياري)" htmlFor="inc-note">
          <input id="inc-note" value={f.note} onChange={set('note')} className="input" maxLength={80} />
        </Field>
        <label htmlFor="inc-loan" className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[13px] ${f.loan ? 'border-warn/50 bg-warn/5' : 'border-line'}`}>
          <input id="inc-loan" type="checkbox" checked={!!f.loan} onChange={set('loan')} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
          <span><b>مبلغ مقترض (سلفة أو قرض)</b><span className="block text-xs text-muted">يزيد رصيدك المتاح للصرف، لكنه ليس دخلاً: لا يدخل في إجمالي الدخل ولا في نسبة الادخار.</span></span>
        </label>
        {f.loan && !f.id && (
          <label htmlFor="inc-track" className="flex items-start gap-2 rounded-xl border border-line px-3 py-2.5 text-[13px]">
            <input id="inc-track" type="checkbox" checked={!!f.track} onChange={set('track')} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
            <span><b>أضفها إلى «الديون» لمتابعة السداد</b><span className="block text-xs text-muted">{hasDebtItem && !debts.some((d) => d.linkedCatId === 'debt') ? 'تُربط ببند «الدين»: كل مبلغ تسجله عليه يُخصم منها تلقائياً.' : 'سجّل السداد من «الأدوات ← الديون والالتزامات» أو اربطها ببند من هناك.'}</span></span>
          </label>
        )}
        {!f.loan && <label htmlFor="inc-rec" className="flex items-start gap-2 rounded-xl border border-line px-3 py-2.5 text-[13px]">
          <input id="inc-rec" type="checkbox" checked={!!f.recurring} onChange={set('recurring')} className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent))]" />
          <span><b>دخل متكرر</b><span className="block text-xs text-muted">يُنسخ تلقائياً عند بدء شهر جديد. غير المتكرر يبقى لهذا الشهر فقط.</span></span>
        </label>}
        {err && <p className="text-sm font-bold text-bad" role="alert">{err}</p>}
        <PrimaryButton type="submit">{f.id ? <><Check size={20} />حفظ التعديل</> : <><Plus size={20} />إضافة الدخل</>}</PrimaryButton>
        {f.id && <button type="button" onClick={() => setF(empty)} className="h-10 text-sm font-bold text-muted">إلغاء التعديل</button>}
      </form>
    </Card>
  );
}
