// التسجيل الصوتي الذكي: اضغط الميكروفون ← تحدّث ← راجع ← أكّد الحفظ.
// - التعرف على الكلام: Web Speech API في المتصفح (Safari/Chrome). الخدمة تعالج الصوت لدى مزوّد المتصفح (Apple أو Google)
//   وتحتاج إلى الإنترنت عادةً. المنصة لا تسجّل الصوت ولا تحفظه، والميكروفون يُغلق عند انتهاء الكلام أو الإلغاء أو إغلاق النافذة.
// - البديل: حقل نصي يُحلَّل بالطريقة نفسها (يعمل معه ميكروفون لوحة مفاتيح الآيفون).
// - التحليل محلي (voiceParse.js)، ولا يُحفظ شيء قبل «تأكيد وحفظ». الحفظ بمسارات المنصة نفسها (addTxTo / buildIncome).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, X, RotateCcw, Check, Keyboard } from 'lucide-react';
import { useModal } from './ui.jsx';
import { fmt3, fmtShort, dateLabel } from './data.js';
import { toBaisa, itemFund, TX_TYPES } from './finance.js';
import { cycleRange, allowedRange } from './schedule.js';
import { hiddenItemIds, DUP_WINDOW_MS } from './ledger.js';
import { itemLinks } from './links.js';
import { parsePhrase } from './voiceParse.js';
import { buildIncome } from './incomeView.jsx';

const KINDS = { expense: TX_TYPES.expense, refund: TX_TYPES.refund, withdrawal: TX_TYPES.withdrawal, income: 'دخل إضافي', loan: 'سلفة (مبلغ مقترض)' };
const SR = () => (typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null);
export const voiceSupported = () => !!SR();

// النتيجة النهائية فقط تُحلَّل؛ النص الجزئي يُعرض أثناء الاستماع ولا يُستخدم أبداً
function useRecognizer({ onFinal, onFail }) {
  const rec = useRef(null);
  const [interim, setInterim] = useState('');
  const [on, setOn] = useState(false);
  const stop = () => { try { rec.current?.abort(); } catch (e) { /* */ } rec.current = null; setOn(false); };
  const start = (lang = 'ar-OM') => {
    const C = SR();
    if (!C) return onFail('unsupported');
    stop();
    let done = false;
    const r = new C();
    r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 3;
    r.onresult = (e) => {
      let text = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) {
          done = true;
          const alts = Array.from({ length: res.length }, (_, k) => res[k].transcript.trim()).filter(Boolean);
          stop(); onFinal(alts); return;
        }
        text += res[0].transcript;
      }
      setInterim(text);
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      if (e.error === 'language-not-supported' && lang !== 'ar-SA') { done = true; start('ar-SA'); return; }
      done = true; stop(); onFail(e.error || 'error');
    };
    r.onend = () => { if (!done) { stop(); onFail('no-speech'); } };
    rec.current = r; setInterim(''); setOn(true);
    try { r.start(); } catch (e) { done = true; stop(); onFail('not-allowed'); }
  };
  useEffect(() => stop, []); // إغلاق الميكروفون عند إغلاق النافذة
  return { start, stop, interim, on };
}

const FAIL = {
  unsupported: 'التعرف على الكلام غير متاح في هذا المتصفح أو داخل هذا العرض.',
  'not-allowed': 'لم يُسمح باستخدام الميكروفون.',
  'service-not-allowed': 'خدمة التعرف على الكلام غير مسموحة هنا.',
  network: 'التعرف على الكلام يحتاج إلى الإنترنت.',
  offline: 'لا يوجد اتصال بالإنترنت، والتعرف على الكلام يحتاج إليه.',
  'no-speech': 'لم يُلتقط أي كلام.',
  'audio-capture': 'تعذّر الوصول إلى الميكروفون.',
  error: 'تعذّر التعرف على الكلام.',
};

export function VoiceSheet({ store, month, cats, cards = [], today, onClose, onSave }) {
  useModal(onClose);
  const live = useMemo(() => {
    const hidden = hiddenItemIds(month);
    return cats.filter((c) => !c.archived && !hidden(c.id));
  }, [cats, month]);
  const ctx = useMemo(() => ({ items: live.map((c) => ({ id: c.id, name: c.name, fund: itemFund(c) })), today, cards }), [live, today, cards]);
  const [phase, setPhase] = useState('listen'); // listen | type | review
  const [fail, setFail] = useState('');
  const [typed, setTyped] = useState('');
  const [p, setP] = useState(null); // نتيجة التحليل القابلة للتعديل
  const analyse = (alts) => {
    const list = Array.isArray(alts) ? alts : [alts];
    const parsed = list.map((t) => parsePhrase(t, ctx));
    const best = parsed.find((x) => x.amountB && !x.missing.length) || parsed.find((x) => x.amountB) || parsed[0];
    setP({ ...best, amount: best.amountB ? (best.amountB / 1000).toFixed(3) : '' });
    setPhase('review');
  };
  const rec = useRecognizer({ onFinal: analyse, onFail: (why) => { setFail(FAIL[why] || FAIL.error); setPhase('type'); } });
  const listen = () => {
    setFail(''); setP(null);
    if (!voiceSupported()) { setFail(FAIL.unsupported); setPhase('type'); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setFail(FAIL.offline); setPhase('type'); return; }
    setPhase('listen'); rec.start();
  };
  useEffect(() => { listen(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cancel = () => { rec.stop(); onClose(); };

  return (
    <div className="no-print backdrop-in fixed inset-0 z-40 flex items-end justify-center bg-hero/40" onClick={cancel}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="voice-title" id="voice-sheet"
        className="sheet-in gutter flex max-h-[92vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-3xl bg-surface pt-3" style={{ paddingBottom: 'calc(18px + env(safe-area-inset-bottom, 0px))' }}>
        <span className="mx-auto h-1.5 w-10 rounded-full bg-line" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <h2 id="voice-title" className="text-xl font-extrabold">{phase === 'review' ? 'راجع العملية' : 'تسجيل صوتي'}</h2>
          <button type="button" onClick={cancel} aria-label="إغلاق" className="grid h-10 w-10 place-items-center rounded-full bg-surface2 text-muted"><X size={20} /></button>
        </div>

        {phase === 'listen' && (
          <div className="flex flex-col items-center gap-4 py-4 text-center" id="voice-listen">
            <span className={`voice-dot grid h-20 w-20 place-items-center rounded-full bg-accent text-white ${rec.on ? 'voice-on' : ''}`}><Mic size={34} /></span>
            <p className="text-lg font-bold">{rec.on ? 'أستمع… تحدّث الآن' : 'جارٍ التشغيل…'}</p>
            <p className="min-h-[1.5em] text-sm text-muted" aria-live="polite">{rec.interim || 'مثال: «سبعة ريال بنزين» أو «ريال ونص عشاء»'}</p>
            <div className="grid w-full grid-cols-2 gap-2">
              <button type="button" onClick={() => { rec.stop(); setPhase('type'); }} className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line font-bold text-muted"><Keyboard size={17} />كتابة بدلاً من ذلك</button>
              <button type="button" onClick={cancel} id="voice-cancel" className="h-12 rounded-2xl bg-surface2 font-bold text-muted">إلغاء</button>
            </div>
            <p className="text-[11px] text-muted">يتوقف الاستماع تلقائياً عند انتهاء كلامك. يعالج المتصفح الصوت عبر خدمته (Apple أو Google) ويحتاج إلى الإنترنت؛ المنصة لا تحفظ أي تسجيل.</p>
          </div>
        )}

        {phase === 'type' && (
          <form className="flex flex-col gap-3" id="voice-type" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) analyse(typed.trim()); }}>
            {fail && <p className="rounded-xl bg-warn/10 px-3 py-2 text-sm font-bold text-warn" role="status">{fail} اكتب العبارة هنا، أو استخدم ميكروفون لوحة المفاتيح في الآيفون.</p>}
            <label htmlFor="voice-text" className="text-sm font-bold text-muted">العبارة</label>
            <input id="voice-text" value={typed} onChange={(e) => setTyped(e.target.value)} className="input text-lg" placeholder="مثال: عبيت السيارة بخمسة ريال" autoFocus enterKeyHint="done" />
            <div className="grid grid-cols-2 gap-2">
              <button type="submit" disabled={!typed.trim()} className="h-12 rounded-2xl bg-accent font-bold text-white disabled:opacity-40">تحليل</button>
              {voiceSupported() ? <button type="button" onClick={listen} className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line font-bold text-accent"><Mic size={17} />التحدث</button>
                : <button type="button" onClick={cancel} className="h-12 rounded-2xl bg-surface2 font-bold text-muted">إلغاء</button>}
            </div>
          </form>
        )}

        {phase === 'review' && p && (
          <Review p={p} setP={setP} store={store} month={month} live={live} cards={cards}
            onAgain={() => { setTyped(p.text); if (voiceSupported() && !fail) listen(); else setPhase('type'); }}
            onCancel={cancel} onSave={onSave} />
        )}
      </div>
    </div>
  );
}

// السجل الذي تقع فيه دورة تاريخ معيّن (إن وُجد)، وإلا السجل المعروض
function monthFor(store, date, fallback) {
  const hit = store.months.find((m) => m.period && (() => { const r = cycleRange(m.period, store.settings); return date >= r.start && date <= r.end; })());
  return { target: hit || fallback, found: !!hit };
}

function Review({ p, setP, store, month, live, cards, onAgain, onCancel, onSave }) {
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => { setP({ ...p, [k]: v, missing: p.missing.filter((m) => !(k === 'catId' && m === 'item') && !(k === 'amount' && (m === 'amount' || m === 'unit'))) }); setErr(''); };
  const isTx = ['expense', 'refund', 'withdrawal'].includes(p.kind);
  const opts = p.kind === 'withdrawal' ? live.filter((c) => itemFund(c) !== 'expense') : live;
  const cat = live.find((c) => c.id === p.catId);
  const amt = parseFloat(p.amount);
  const amountB = !isNaN(amt) && amt > 0 ? toBaisa(amt) : 0;
  const { target, found } = monthFor(store, p.date || '', month);
  const links = useMemo(() => itemLinks(store), [store]);
  const debts = store.debts || [], goals = store.goals || [];
  const defLink = cat && links[cat.id] ? (links[cat.id].debtId ? `d:${links[cat.id].debtId}` : links[cat.id].goalId ? `g:${links[cat.id].goalId}` : 'none') : 'none';
  const link = p.link ?? defLink;
  // منع التكرار: نفس المبلغ على بند مؤرشف/محذوف، أو عملية مطابقة سُجّلت قبل دقائق
  const dupNow = isTx && cat && amountB ? target.transactions.find((t) => t.catId === cat.id && toBaisa(t.amount) === amountB && t.date === p.date && Date.now() - (t.created || 0) <= DUP_WINDOW_MS) : null;
  const hidden = hiddenItemIds(target);
  const reentry = isTx && amountB ? target.transactions.filter((t) => hidden(t.catId) && toBaisa(t.amount) === amountB) : [];
  const unitAsk = p.missing.includes('unit') && p.unitChoices;
  const range = p.kind === 'income' || p.kind === 'loan' ? allowedRange(target.period, store.settings) : null;
  const missing = [];
  if (!amountB || unitAsk) missing.push('amount');
  if (isTx && !cat) missing.push('item');
  if ((p.kind === 'income' || p.kind === 'loan') && !String(p.incomeName || '').trim()) missing.push('name');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) missing.push('date');

  const save = () => {
    if (saving.current || missing.length) return; // ضغطة واحدة فقط تُحفظ
    if (range && (p.date < range.min || p.date > range.max)) return setErr(`اختر تاريخاً بين ${dateLabel(range.min)} و${dateLabel(range.max)} (دورة «${target.label}»).`);
    saving.current = true; setBusy(true);
    const amount = amountB / 1000;
    const note = String(p.note || '').trim().slice(0, 80);
    if (isTx) {
      const lf = link === 'none' ? (defLink !== 'none' ? { debtId: null, goalId: null } : {}) : link[0] === 'd' ? { debtId: link.slice(2) } : { goalId: link.slice(2) };
      onSave({ kind: 'tx', monthId: target.id, tx: { ...(p.kind === 'expense' ? {} : { type: p.kind }), catId: cat.id, account: cat.account, amount, date: p.date, note, ...lf }, label: cat.name, amount, monthLabel: target.label, other: target.id !== month.id });
    } else {
      const { entry, debt } = buildIncome({ name: p.incomeName, amount, date: p.date, note, loan: p.kind === 'loan', track: true }, { debts, hasDebtItem: target.categories.some((c) => c.id === 'debt' && !c.archived) });
      onSave({ kind: 'income', monthId: target.id, entry, debt, label: entry.name, amount, monthLabel: target.label, other: target.id !== month.id });
    }
  };
  const ask = (f) => missing.includes(f);
  const ring = (f) => (ask(f) ? 'ring-2 ring-warn' : '');

  return (
    <div className="flex flex-col gap-3" id="voice-review">
      <p className="rounded-xl bg-surface2 px-3 py-2 text-sm" id="voice-heard">«{p.text}»</p>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="v-kind" className="text-sm font-bold text-muted">نوع العملية</label>
        <select id="v-kind" value={p.kind} onChange={(e) => set('kind', e.target.value)} className="input font-bold">
          {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        {(p.kind === 'income' || p.kind === 'loan') && <p className="text-[11px] text-muted">{p.kind === 'loan' ? 'السلفة تزيد الأموال المتاحة ولا تُحسب دخلاً، وتُضاف إلى «الديون» لمتابعة سدادها.' : 'يُضاف إلى الدخل الإضافي لهذه الدورة.'}</p>}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="v-amount" className="text-sm font-bold text-muted">المبلغ {ask('amount') && <span className="text-warn">— {unitAsk ? 'ريال أم بيسة؟' : 'حدّد المبلغ'}</span>}</label>
        {unitAsk && (
          <div className="grid grid-cols-2 gap-2" id="v-unit">
            {p.unitChoices.map((b, i) => (
              <button key={b} type="button" onClick={() => setP({ ...p, amount: (b / 1000).toFixed(3), missing: p.missing.filter((m) => m !== 'unit' && m !== 'amount') })} className="h-11 rounded-xl border border-warn/50 bg-warn/10 text-sm font-bold">
                {i === 0 ? `${fmtShort(b / 1000)} ريال` : `${fmt3(b / 1000)} (${fmtShort(b)} بيسة)`}
              </button>
            ))}
          </div>
        )}
        <div className="relative">
          <input id="v-amount" type="number" inputMode="decimal" step="0.001" min="0" value={unitAsk ? '' : p.amount} disabled={!!unitAsk}
            onChange={(e) => set('amount', e.target.value)} className={`input num h-14 pe-4 ps-14 text-2xl font-extrabold ${ring('amount')}`} placeholder="0.000" />
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-bold text-muted">ر.ع</span>
        </div>
      </div>

      {isTx && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="v-cat" className="text-sm font-bold text-muted">البند {ask('item') && <span className="text-warn">— اختر البند</span>}</label>
          {!cat && p.candidates.length > 1 && (
            <div className="flex flex-wrap gap-1.5" id="v-cands">
              {p.candidates.map((id) => live.find((c) => c.id === id)).filter(Boolean).map((c) => (
                <button key={c.id} type="button" onClick={() => set('catId', c.id)} className="h-10 rounded-xl border border-warn/50 bg-warn/10 px-3 text-sm font-bold">{c.name}</button>
              ))}
            </div>
          )}
          <select id="v-cat" value={p.catId || ''} onChange={(e) => set('catId', e.target.value || null)} className={`input font-bold ${ring('item')}`}>
            <option value="">اختر البند…</option>
            {opts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      )}
      {(p.kind === 'income' || p.kind === 'loan') && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="v-name" className="text-sm font-bold text-muted">اسم الدخل</label>
          <input id="v-name" value={p.incomeName || ''} onChange={(e) => set('incomeName', e.target.value)} className={`input ${ring('name')}`} maxLength={40} />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="v-date" className="text-sm font-bold text-muted">التاريخ</label>
          <input id="v-date" type="date" value={p.date} onChange={(e) => set('date', e.target.value)} className={`input num ${ring('date')}`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="v-note" className="text-sm font-bold text-muted">الوصف</label>
          <input id="v-note" value={p.note} onChange={(e) => set('note', e.target.value)} className="input" maxLength={80} />
        </div>
      </div>
      <p className="-mt-1 text-[11px] text-muted" id="v-cycle">
        {found ? (target.id === month.id ? `في دورة «${target.label}»` : `تاريخها في دورة «${target.label}»، فتُسجَّل هناك.`) : `لا يوجد سجل لدورة هذا التاريخ؛ تُسجَّل في «${month.label}».`}
      </p>

      {isTx && (debts.length > 0 || goals.length > 0) && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="v-link" className="text-sm font-bold text-muted">ارتباط العملية</label>
          <select id="v-link" value={link} onChange={(e) => setP({ ...p, link: e.target.value })} className="input">
            <option value="none">بلا ربط بدين أو هدف</option>
            {debts.length > 0 && <optgroup label="سداد دين">{debts.map((d) => <option key={d.id} value={`d:${d.id}`}>{d.name}</option>)}</optgroup>}
            {goals.length > 0 && <optgroup label="مساهمة في هدف ادخار">{goals.map((g) => <option key={g.id} value={`g:${g.id}`}>{g.name}</option>)}</optgroup>}
          </select>
        </div>
      )}

      {dupNow && <p id="v-dup" className="rounded-xl bg-warn/10 px-3 py-2 text-[12px] font-bold text-warn">سُجّلت عملية مطابقة على «{cat.name}» قبل دقائق. احفظ فقط إن كانت دفعة ثانية فعلاً.</p>}
      {reentry.length > 0 && <p id="v-reentry" className="rounded-xl bg-warn/10 px-3 py-2 text-[12px] font-bold text-warn">المبلغ نفسه مسجل على بند مؤرشف أو محذوف وما زال محسوباً. إن كنت تعيد تصنيفه فانقله من «السجل» بدل تسجيله مرة ثانية.</p>}
      {err && <p className="text-sm font-bold text-bad" role="alert">{err}</p>}

      <button type="button" id="v-save" onClick={save} disabled={busy || missing.length > 0} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-accent text-lg font-extrabold text-white disabled:opacity-40">
        <Check size={21} strokeWidth={2.8} />تأكيد وحفظ
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" id="v-again" onClick={onAgain} className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line font-bold text-accent"><RotateCcw size={16} />إعادة التسجيل</button>
        <button type="button" id="v-cancel" onClick={onCancel} className="h-12 rounded-2xl bg-surface2 font-bold text-muted">إلغاء</button>
      </div>
    </div>
  );
}
