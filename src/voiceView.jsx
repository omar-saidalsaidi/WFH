// التسجيل الصوتي الذكي: اضغط مطولاً ← تكلّم ← ارفع إصبعك ← تُحلَّل العبارة تلقائياً ← راجع وأكّد الحفظ.
// - زر واحد (HoldMic): الضغط المطوّل يبدأ الاستماع ورفع الإصبع ينهيه. لمسة قصيرة تبدأ الاستماع ولمسة ثانية تنهيه (احتياط).
// - التعرف على الكلام: Web Speech API في المتصفح (Safari/Chrome). الخدمة تعالج الصوت لدى مزوّد المتصفح (Apple أو Google)
//   وتحتاج إلى الإنترنت عادةً. المنصة لا تسجّل الصوت ولا تحفظه، والميكروفون يُغلق برفع الإصبع أو الإلغاء أو مغادرة الصفحة.
// - عند رفع الإصبع يُستخدم كل ما التُقط (النهائي، وإلا آخر نص جزئي): المستخدم أنهى كلامه بنفسه، والنتيجة تُعرض للمراجعة ولا تُحفظ.
// - البديل: حقل نصي يُحلَّل بالطريقة نفسها (يعمل معه ميكروفون لوحة مفاتيح الآيفون).
// - التحليل محلي (voiceParse.js)، ولا يُحفظ شيء قبل «تأكيد وحفظ». الحفظ بمسارات المنصة نفسها (addTxTo / buildIncome).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, X, Check, ArrowUp } from 'lucide-react';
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
const TAP_MS = 400; // أقصر من هذا = لمسة (وضع التبديل)، وأطول = ضغط مطوّل
const END_WAIT_MS = 1500; // أقصى انتظار للنتيجة بعد رفع الإصبع
const HIDE_MS = 1500; // صفحة مخفية أطول من هذا = مغادرة فعلية
const AUTO_MS = 1500; // توقف الكتابة/الإملاء قبل التحليل التلقائي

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

// جلسة استماع واحدة تبدأ وتنتهي بأمر المستخدم، وتُسلّم النص مرة واحدة فقط (onText أو onFail)
export function usePushToTalk({ onText, onFail }) {
  const s = useRef(null); // { r, finals, alts, interim, done, timer }
  const cb = useRef({ onText, onFail }); cb.current = { onText, onFail };
  const [state, setState] = useState('idle'); // idle | rec | wait
  const [live, setLive] = useState('');
  const text = (x) => [...x.finals, x.interim].join(' ').replace(/\s+/g, ' ').trim();
  const finish = (x, why) => {
    if (!x || x.done) return; // تسليم واحد فقط مهما تعددت الأحداث
    x.done = true; clearTimeout(x.timer);
    try { x.r.abort(); } catch (e) { /* */ }
    if (s.current === x) s.current = null;
    setState('idle'); setLive('');
    const t = text(x);
    if (t) cb.current.onText(x.finals.length === 1 && !x.interim && x.alts.length > 1 ? x.alts : [t]);
    else cb.current.onFail(why || 'no-speech');
  };
  // continuous: للضغط المطوّل بالفأرة (يستمر حتى رفع الإصبع). على اللمس عبارة واحدة تنتهي بالسكوت — أكثر ثباتاً في Safari على الآيفون
  const begin = (lang = 'ar-OM', continuous = true) => {
    const C = SR();
    if (!C) return cb.current.onFail('unsupported');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return cb.current.onFail('offline');
    const r = new C();
    const x = { r, finals: [], alts: [], interim: '', done: false, timer: 0, ended: false, lang };
    r.lang = lang; r.interimResults = true; r.continuous = continuous; r.maxAlternatives = 3;
    r.onresult = (e) => {
      if (x.done) return;
      const finals = [], alts = []; let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) { finals.push(res[0].transcript.trim()); if (i === e.results.length - 1 || !alts.length) alts.splice(0, alts.length, ...Array.from({ length: res.length }, (_, k) => res[k].transcript.trim()).filter(Boolean)); }
        else interim += res[0].transcript;
      }
      // بعض المتصفحات ترسل النتائج الجديدة فقط (resultIndex)؛ نحتفظ بالنهائي السابق
      if (e.resultIndex > 0 && finals.length < x.finals.length) finals.unshift(...x.finals.slice(0, x.finals.length - finals.length));
      x.finals = finals.filter(Boolean); x.alts = alts; x.interim = interim.trim();
      setLive(text(x));
    };
    r.onerror = (e) => {
      if (x.done || e.error === 'aborted') return;
      if (e.error === 'language-not-supported' && lang !== 'ar-SA') { x.done = true; s.current = null; begin('ar-SA', continuous); return; }
      if (e.error === 'no-speech') return; // يُحسم عند رفع الإصبع بما التُقط
      finish(x, e.error || 'error');
    };
    // توقّف المتصفح من تلقاء نفسه: إن كان المستخدم ما زال ضاغطاً ننتظر رفع إصبعه، وإلا نُسلّم ما التُقط
    r.onend = () => { x.ended = true; if (x.stopping || x.toggle === 'auto') finish(x); };
    s.current = x; setLive(''); setState('rec');
    try { r.start(); } catch (e) { finish(x, 'not-allowed'); }
    return x;
  };
  const stop = () => { // رفع الإصبع: أوقف الاستماع وانتظر آخر نتيجة لحظة قصيرة
    const x = s.current;
    if (!x || x.done) return;
    x.stopping = true; setState('wait');
    if (x.ended) return finish(x);
    try { x.r.stop(); } catch (e) { return finish(x); }
    x.timer = setTimeout(() => finish(x), END_WAIT_MS);
  };
  const cancel = () => { const x = s.current; if (x) { x.done = true; clearTimeout(x.timer); try { x.r.abort(); } catch (e) { /* */ } } s.current = null; setState('idle'); setLive(''); };
  useEffect(() => {
    // لا ميكروفون في الخلفية. نافذة إذن الميكروفون في iOS قد تُخفي الصفحة لحظياً، فلا نُغلق إلا إن بقيت مخفية
    let t = 0;
    const hide = () => { clearTimeout(t); if (document.visibilityState === 'hidden') t = setTimeout(() => { if (document.visibilityState === 'hidden') cancel(); }, HIDE_MS); };
    document.addEventListener('visibilitychange', hide);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', hide); cancel(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { begin, stop, cancel, state, live, session: s };
}

// زر الميكروفون الوحيد: اضغط مطولاً وتكلّم ثم ارفع إصبعك. يتحول إلى الأحمر وينبض أثناء الاستماع.
// شاشات اللمس (الآيفون): المتصفح لا يسمح بتشغيل الميكروفون إلا عند رفع الإصبع (touchend)، لا عند بدء الضغط،
// فالضغط المطوّل لا يمكن أن يبدأ الاستماع. لذلك على اللمس: المس وتكلّم، وينتهي الاستماع تلقائياً عند سكوتك أو بلمسة ثانية.
// بالفأرة يبقى الضغط المطوّل.
const coarse = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } };
export function HoldMic({ onText, onFail, className = '', idleLabel = 'تسجيل صوتي', idleHint, big = false }) {
  // لم يُسمع شيء: تلميح خفيف على الزر بدل نافذة خطأ؛ الأخطاء الأخرى (الإذن، الاتصال) تفتح البديل النصي
  const [miss, setMiss] = useState(false);
  useEffect(() => { if (!miss) return undefined; const t = setTimeout(() => setMiss(false), 4000); return () => clearTimeout(t); }, [miss]);
  const ptt = usePushToTalk({ onText: (a) => { setMiss(false); onText(a); }, onFail: (why) => (why === 'no-speech' ? setMiss(true) : onFail(why)) });
  const touch = useMemo(coarse, []);
  if (idleHint == null) idleHint = touch ? 'المس وتكلّم' : 'اضغط مطولاً وتكلّم';
  const down = useRef(0);
  const toggled = useRef(false);
  const [tg, setTg] = useState(''); // لإظهار «المس للإنهاء»
  const onTouchEnd = (e) => { // تفعيل المستخدم في iOS يقع هنا
    e.preventDefault(); // لا نقرة لاحقة مكررة
    if (ptt.state === 'rec') { toggled.current = false; ptt.stop(); return; }
    if (ptt.state !== 'idle') return;
    toggled.current = true; setTg('touch');
    setMiss(false);
    const x = ptt.begin('ar-OM', false);
    if (x) x.toggle = 'auto'; // ينتهي عند سكوت المتحدث
  };
  const onDown = (e) => {
    if (e.pointerType === 'touch' || e.button > 0) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) { /* */ }
    if (ptt.state === 'rec' && toggled.current) { toggled.current = false; ptt.stop(); down.current = 0; return; } // لمسة ثانية تنهي وضع التبديل
    if (ptt.state !== 'idle') return;
    down.current = Date.now(); toggled.current = false; setTg('');
    setMiss(false);
    ptt.begin();
  };
  const onUp = (e) => {
    if (e?.pointerType === 'touch' || !down.current) return;
    const held = Date.now() - down.current; down.current = 0;
    const x = ptt.session.current;
    if (held < TAP_MS && x && !x.done) { toggled.current = true; setTg('tap'); x.toggle = 'auto'; if (x.ended) ptt.stop(); return; } // لمسة قصيرة: استمر حتى اللمسة التالية أو صمت المتحدث
    ptt.stop();
  };
  const rec = ptt.state === 'rec', wait = ptt.state === 'wait';
  // نص قصير يتسع لنصف عرض الشاشة: عنوان + تلميح صغير
  const label = rec ? 'أستمع…' : wait ? 'جارٍ التحليل…' : miss ? 'لم أسمع شيئاً' : idleLabel;
  const hint = rec ? (toggled.current ? (tg === 'touch' ? 'يتوقف عند سكوتك' : 'المس للإنهاء') : 'ارفع إصبعك للإنهاء') : wait ? '' : miss ? (touch ? 'المس مرة أخرى وتكلّم' : 'اضغط مطولاً وتكلّم') : idleHint;
  return (
    <div className="relative">
      {(rec || wait) && (
        <p className="voice-live pointer-events-none fixed inset-x-4 top-[76px] z-30 mx-auto max-w-sm rounded-2xl bg-hero px-4 py-3 text-center text-[15px] font-bold text-white shadow-lg" aria-live="polite" id="voice-live">
          {ptt.live || (rec ? 'تكلّم الآن…' : '…')}
        </p>
      )}
      <button type="button" aria-label={`تسجيل صوتي: ${idleHint}`} aria-pressed={rec} data-state={ptt.state}
        onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onTouchEnd={onTouchEnd} onContextMenu={(e) => e.preventDefault()}
        className={`home-voice hold-mic flex w-full items-center justify-center gap-2 rounded-2xl border-2 font-extrabold transition-colors ${big ? 'h-16 text-[16px]' : 'h-14 text-[15px]'} ${rec ? 'voice-rec border-bad bg-bad text-white' : wait ? 'border-bad/60 bg-bad/10 text-bad' : 'border-accent bg-surface text-accent'} ${className}`}>
        <Mic size={21} strokeWidth={2.5} className="shrink-0" />
        <span className="flex min-w-0 flex-col items-start leading-tight"><span className="truncate">{label}</span>{hint && <span className="hold-hint truncate text-[11px] font-bold opacity-80">{hint}</span>}</span>
      </button>
    </div>
  );
}

// start: { alts } نتيجة الاستماع، أو { fail } لفتح الإدخال النصي، أو { typed: true }
export function VoiceSheet({ store, month, cats, cards = [], today, start = { typed: true }, onClose, onSave }) {
  useModal(onClose);
  const live = useMemo(() => {
    const hidden = hiddenItemIds(month);
    return cats.filter((c) => !c.archived && !hidden(c.id));
  }, [cats, month]);
  const ctx = useMemo(() => ({ items: live.map((c) => ({ id: c.id, name: c.name, fund: itemFund(c) })), today, cards }), [live, today, cards]);
  const toP = (alts) => {
    const parsed = alts.map((t) => parsePhrase(t, ctx));
    const best = parsed.find((x) => x.amountB && !x.missing.length) || parsed.find((x) => x.amountB) || parsed[0];
    return { ...best, amount: best.amountB ? (best.amountB / 1000).toFixed(3) : '' };
  };
  const [p, setP] = useState(() => (start.alts ? toP(start.alts) : null));
  const [fail, setFail] = useState(start.fail ? FAIL[start.fail] || FAIL.error : '');
  const [failCode, setFailCode] = useState(start.fail || ''); // يُعرض للتشخيص على الجهاز
  const [typed, setTyped] = useState('');
  const analyse = (alts) => { setFail(''); setFailCode(''); setP(toP(alts)); };
  const failed = (why) => { setFail(FAIL[why] || FAIL.error); setFailCode(why); setP(null); };
  // إملاء لوحة المفاتيح أو الكتابة: تُحلَّل العبارة تلقائياً بعد توقف قصير متى اكتمل المبلغ والبند، دون زر إضافي
  const noAuto = useRef('');
  useEffect(() => {
    const t = typed.trim();
    if (p || !t || t === noAuto.current) return undefined;
    const id = setTimeout(() => {
      const r = parsePhrase(t, ctx);
      if (r.amountB && !r.missing.length && (r.kind !== 'expense' || r.catId)) analyse([t]);
    }, AUTO_MS);
    return () => clearTimeout(id);
  }, [typed, p]); // eslint-disable-line react-hooks/exhaustive-deps
  const canSpeak = voiceSupported() && !['unsupported', 'not-allowed', 'service-not-allowed', 'offline'].includes(start.fail);

  return (
    <div className="no-print backdrop-in fixed inset-0 z-40 flex items-end justify-center bg-hero/40" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="voice-title" id="voice-sheet"
        className="sheet-in gutter flex max-h-[92vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-3xl bg-surface pt-3" style={{ paddingBottom: 'calc(18px + env(safe-area-inset-bottom, 0px))' }}>
        <span className="mx-auto h-1.5 w-10 rounded-full bg-line" aria-hidden="true" />
        <div className="flex items-center justify-between">
          <h2 id="voice-title" className="text-xl font-extrabold">{p ? 'راجع العملية' : 'تسجيل صوتي'}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="grid h-10 w-10 place-items-center rounded-full bg-surface2 text-muted"><X size={20} /></button>
        </div>

        {!p && (
          <form className="flex flex-col gap-3" id="voice-type" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) analyse([typed.trim()]); }}>
            {fail && <p className="rounded-xl bg-warn/10 px-3 py-2 text-sm font-bold text-warn" role="status">{fail} {canSpeak ? 'جرّب الميكروفون مرة أخرى، أو اكتب العبارة.' : 'اكتب العبارة هنا، أو اضغط ميكروفون لوحة المفاتيح في الآيفون وتكلّم؛ تُحلَّل تلقائياً.'}{failCode && <span className="ms-1 text-[11px] font-normal opacity-80" id="voice-code">(رمز: {failCode})</span>}</p>}
            {canSpeak && <HoldMic onText={analyse} onFail={failed} big />}
            <div className="relative">
              <input id="voice-text" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="العبارة مكتوبة" className="input pe-4 ps-14 text-lg" placeholder="أو اكتب: عبيت السيارة بخمسة ريال" autoFocus={!canSpeak} enterKeyHint="go" />
              <button type="submit" disabled={!typed.trim()} aria-label="متابعة" className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl bg-accent text-white disabled:opacity-30"><ArrowUp size={20} /></button>
            </div>
          </form>
        )}

        {p && (
          <Review p={p} setP={setP} store={store} month={month} live={live} cards={cards}
            again={voiceSupported() ? <HoldMic onText={analyse} onFail={failed} idleLabel="إعادة التسجيل" /> : null}
            onType={() => { noAuto.current = p.text.trim(); setTyped(p.text); setP(null); }}
            onCancel={onClose} onSave={onSave} />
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

function Review({ p, setP, store, month, live, cards, again, onType, onCancel, onSave }) {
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
        <button type="button" id="v-retype" onClick={onType} className="h-12 rounded-2xl border border-line font-bold text-accent">تعديل العبارة</button>
        <button type="button" id="v-cancel" onClick={onCancel} className="h-12 rounded-2xl bg-surface2 font-bold text-muted">إلغاء</button>
      </div>
      {again && <div id="v-again">{again}</div>}
    </div>
  );
}
