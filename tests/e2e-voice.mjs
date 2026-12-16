// التسجيل الصوتي الذكي في المتصفح — بيانات نوفمبر المرجعية، 16 ديسمبر 2026 بتوقيت مسقط، بيانات معزولة.
// التعرف على الكلام نفسه (Apple/Google) لا يمكن اختباره هنا؛ يُستبدل SpeechRecognition بمحاكي يطلق الأحداث نفسها
// (نتائج جزئية، نتيجة نهائية، أخطاء) لاختبار تعامل المنصة معها. القيم المتوقعة يدوية: الرصيد المرجعي 13.567.
import { createRequire } from 'node:module';
import path from 'node:path';
import { novStore, novMonth } from './fixtures/nov2026.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const URL = `file://${path.resolve('index.html')}`;
let failed = 0, passed = 0;
const check = (name, cond, extra = '') => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${extra}`); } };
const flat = (s) => s.replace(/\s+/g, ' ').replace(/,/g, '');

// محاكي التعرف على الكلام (استماع متواصل حتى stop()): window.__say = {
//   interim: [...]، final: [...بدائل]، finalOnStop: النهائي يصل بعد رفع الإصبع، stopDelay، error، autoEnd، lateFinal }
const MOCK = () => {
  window.__mic = { starts: 0, stops: 0, aborts: 0, active: false };
  class FakeRec {
    start() {
      window.__mic.starts++; window.__mic.active = true; window.__mic.cont = this.continuous;
      const s = (this._s = window.__say || {});
      setTimeout(() => {
        if (!window.__mic.active) return;
        if (s.error) { this.onerror?.({ error: s.error }); window.__mic.active = false; this.onend?.(); return; }
        for (const t of s.interim || []) this.onresult?.(this._ev([t], false));
        if (s.final && !s.finalOnStop) this.onresult?.(this._ev(s.final, true));
        if (s.autoEnd) { window.__mic.active = false; this.onend?.(); }
      }, s.delay || 150);
    }
    _ev(alts, isFinal) { const r = alts.map((t) => ({ transcript: t, confidence: 0.9 })); r.isFinal = isFinal; return { resultIndex: 0, results: [r] }; }
    stop() {
      window.__mic.stops++;
      const s = this._s || {};
      if (!window.__mic.active) return;
      window.__mic.active = false;
      setTimeout(() => {
        if (s.finalOnStop && s.final) this.onresult?.(this._ev(s.final, true));
        if (s.errorOnStop) this.onerror?.({ error: s.errorOnStop });
        this.onend?.();
      }, s.stopDelay ?? 100);
    }
    abort() { window.__mic.aborts++; window.__mic.active = false; }
  }
  window.SpeechRecognition = FakeRec; window.webkitSpeechRecognition = FakeRec;
};

const b = await chromium.launch();
const errs = [];
async function open({ data = novStore(), mock = true, offline = false, width, noApi = false } = {}) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], ...(width ? { viewport: { width, height: 760 } } : {}), deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
  if (mock) await p.addInitScript(MOCK);
  if (noApi) await p.addInitScript(() => { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; });
  await p.clock.install({ time: new Date('2026-12-16T10:00:00+04:00') });
  await p.goto(URL);
  await p.evaluate((v) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', JSON.stringify(v)); }, data);
  await p.reload(); await p.clock.runFor(600);
  return p;
}
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));
const nov = async (p) => (await store(p)).months.find((m) => m.id === 'nov');
const homeBal = async (p) => flat(await p.locator('.home-balance').innerText());
const mic = (p, scope = '') => p.locator(`${scope} .hold-mic`.trim()).first();
const press = async (p, sel) => { await sel.scrollIntoViewIfNeeded(); const bb = await sel.boundingBox(); await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); };
// ضغط مطوّل: اضغط ← تكلّم (ms) ← ارفع الإصبع ← انتظر التحليل
const hold = async (p, s, { ms = 900, scope = '' } = {}) => { await p.evaluate((x) => { window.__say = x; }, s); await press(p, mic(p, scope)); await p.clock.runFor(ms); await p.mouse.up(); await p.clock.runFor(2000); };
const say = (p, s) => hold(p, { finalOnStop: true, ...s });
const N0 = novMonth().transactions.length;

console.log('1) اضغط ← تحدّث ← راجع ← أكّد');
let p = await open();
check('زر ميكروفون واحد بجانب زر التسجيل اليدوي', (await p.locator('.hold-mic').count()) === 1 && Math.abs((await mic(p).boundingBox()).y - (await p.locator('.home-manual').boundingBox()).y) < 2);
const idleBg = await mic(p).evaluate((e) => getComputedStyle(e).backgroundColor);
await p.evaluate(() => { window.__say = { interim: ['سبعة', 'سبعة ريال'], final: ['سبعة ريال بنزين'], finalOnStop: true }; });
await press(p, mic(p)); await p.clock.runFor(700); await p.waitForTimeout(400); // انتقال اللون بالوقت الحقيقي
const recBg = await mic(p).evaluate((e) => getComputedStyle(e).backgroundColor);
check('الضغط المطوّل بالفأرة: استماع متواصل حتى رفع الإصبع', (await p.evaluate(() => window.__mic.cont)) === true);
check('أثناء الضغط: الزر أحمر وينبض ونصه «ارفع إصبعك للإنهاء»', (await mic(p).getAttribute('data-state')) === 'rec' && recBg !== idleBg && /220, 38, 38/.test(recBg) && (await mic(p).getAttribute('class')).includes('voice-rec') && (await mic(p).innerText()).includes('ارفع إصبعك للإنهاء'), recBg);
check('النص يظهر حياً أثناء الكلام', flat(await p.locator('#voice-live').innerText()).includes('سبعة ريال'));
check('لا نافذة ولا حفظ أثناء الضغط', (await p.locator('#voice-sheet').count()) === 0 && (await nov(p)).transactions.length === N0);
await p.mouse.up(); await p.clock.runFor(50);
check('رفع الإصبع يوقف الاستماع (stop)', (await p.evaluate(() => window.__mic.stops)) === 1 && !(await p.evaluate(() => window.__mic.active)));
await p.clock.runFor(1500); await p.waitForTimeout(400);
check('الزر يعود إلى شكله الطبيعي', (await mic(p).getAttribute('data-state')) === 'idle' && (await mic(p).evaluate((e) => getComputedStyle(e).backgroundColor)) === idleBg);
check('بطاقة المراجعة: النص والمبلغ والبند والنوع والتاريخ والوصف', flat(await p.locator('#voice-heard').innerText()).includes('سبعة ريال بنزين') && (await p.inputValue('#v-amount')) === '7.000' && (await p.inputValue('#v-cat')) === 'fuel' && (await p.inputValue('#v-kind')) === 'expense' && (await p.inputValue('#v-date')) === '2026-12-16' && (await p.inputValue('#v-note')) === 'سبعة ريال بنزين');
check('لا شيء محفوظ قبل التأكيد', (await nov(p)).transactions.length === N0);
check('التحليل تلقائي دون زر إضافي: النتيجة معروضة مباشرة', await p.locator('#voice-review').isVisible() && (await p.locator('#voice-type').count()) === 0);
await p.locator('#v-save').dblclick(); await p.locator('#v-save').click({ force: true }).catch(() => {}); await p.clock.runFor(400);
let m = await nov(p);
const t = m.transactions[m.transactions.length - 1];
check('ضغط متكرر على الحفظ: عملية واحدة فقط', m.transactions.length === N0 + 1, String(m.transactions.length - N0));
check('العملية بمعرّف فريد ووقت إدخال وبطاقة البند', t.catId === 'fuel' && t.amount === 7 && t.date === '2026-12-16' && t.id && t.created && t.account === 'applepay' && !t.type);
check('العودة إلى الرئيسية والرصيد محدّث فوراً: 13.567 − 7 = 6.567', await p.locator('.minimal-home').isVisible() && (await homeBal(p)).includes('6.567'), await homeBal(p));
await p.getByRole('navigation').getByText('التفاصيل', { exact: true }).click(); await p.clock.runFor(250);
check('التفاصيل: مصروف «بنزين» 95.312 + 7 = 102.312', flat(await p.getByRole('button', { name: 'تسجيل مصروف على بنزين' }).innerText()).includes('102.312'));
await p.locator('button[aria-label="تصدير / طباعة التقرير"]').click(); await p.clock.runFor(400);
check('التقرير يطابق: صافي المصروفات 785.332 والرصيد 6.567', flat(await p.locator('article').innerText()).includes('785.332') && flat(await p.locator('article').innerText()).includes('6.567'));
await p.context().close();

console.log('2) ما يُلتقط لا يضيع، والتحليل مرة واحدة');
p = await open();
await hold(p, { interim: ['ريال', 'ريال ونص عشاء'] });
check('Safari لا يعلّم النتيجة نهائية: يُستخدم آخر نص ملتقط، ولا رسالة «لم يُلتقط»', (await p.inputValue('#v-amount')) === '1.500' && (await p.inputValue('#v-cat')) === 'food' && !flat(await p.locator('#voice-sheet').innerText()).includes('لم يُلتقط'));
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
check('الإلغاء من المراجعة: لا عملية', (await nov(p)).transactions.length === N0 && (await p.locator('#voice-sheet').count()) === 0);
await hold(p, { interim: ['خمس مية بيسة شاي'], errorOnStop: 'no-speech' });
check('خطأ «no-speech» بعد التقاط نص: يُحلَّل النص', (await p.inputValue('#v-amount')) === '0.500');
await p.locator('#v-cancel').click();
await hold(p, { interim: ['سبعة ريال بنزين'], final: ['سبعة ريال بنزين'], finalOnStop: true, stopDelay: 4000 });
check('تأخّر المتصفح بعد رفع الإصبع: تُعرض النتيجة بعد 1.5 ثانية على الأكثر', await p.locator('#voice-review').isVisible() && (await p.inputValue('#v-amount')) === '7.000');
await p.clock.runFor(3000);
check('النتيجة المتأخرة لا تُحلَّل مرة ثانية ولا تفتح نافذة أخرى', (await p.locator('#voice-sheet').count()) === 1 && (await p.locator('#voice-review').count()) === 1);
await p.locator('#v-cancel').click();
await hold(p, {});
check('لا كلام إطلاقاً: تلميح خفيف على الزر «لم أسمع شيئاً» دون نافذة خطأ', (await p.locator('#voice-sheet').count()) === 0 && (await mic(p).innerText()).includes('لم أسمع شيئاً'));
await p.clock.runFor(4500);
check('التلميح يزول وحده', !(await mic(p).innerText()).includes('لم أسمع'));
await hold(p, { error: 'network' });
check('خطأ اتصال: نافذة بالسبب والرمز، مع الميكروفون والحقل النصي', flat(await p.locator('#voice-type').innerText()).includes('يحتاج إلى الإنترنت') && (await p.locator('#voice-code').innerText()).includes('network') && await mic(p, '#voice-sheet').isVisible() && await p.locator('#voice-text').isVisible());
await hold(p, { interim: ['ريالين بنزين'] }, { scope: '#voice-sheet' });
check('الضغط المطوّل داخل النافذة يعيد المحاولة مباشرة', (await p.inputValue('#v-amount')) === '2.000' && (await p.inputValue('#v-cat')) === 'fuel');
await hold(p, { interim: ['خمسة ريال اكل'] }, { scope: '#v-again' });
check('«اضغط مطولاً لإعادة التسجيل» يستبدل النتيجة', (await p.inputValue('#v-amount')) === '5.000' && (await p.inputValue('#v-cat')) === 'food' && (await nov(p)).transactions.length === N0);
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
// لمسة قصيرة (احتياط): تبدأ الاستماع، ولمسة ثانية تنهيه
await p.evaluate(() => { window.__say = { interim: ['عشرة ريال بنزين'] }; });
await mic(p).click(); await p.clock.runFor(600);
check('لمسة قصيرة: يستمر الاستماع والنص «المس للإنهاء»', (await mic(p).getAttribute('data-state')) === 'rec' && (await mic(p).innerText()).includes('المس للإنهاء'));
await mic(p).click(); await p.clock.runFor(2000);
check('لمسة ثانية: تحليل مباشر', (await p.inputValue('#v-amount')) === '10.000');
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
// لمس حقيقي (Touch events كما في الآيفون): المتصفح يسمح بتشغيل الميكروفون عند رفع الإصبع فقط
check('على شاشة اللمس: التلميح «المس وتكلّم»', (await mic(p).innerText()).includes('المس وتكلّم'));
const cdp = await p.context().newCDPSession(p);
const tap = async (scope = '') => { const bb = await mic(p, scope).boundingBox(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }] }); await p.clock.runFor(120); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
await p.evaluate(() => { window.__say = { interim: ['ثلاثة ريال بنزين'], delay: 800, autoEnd: true }; });
const s0 = await p.evaluate(() => window.__mic.starts);
const bb = await mic(p).boundingBox();
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }] }); await p.clock.runFor(300);
check('لمس: لا تشغيل للميكروفون عند بدء اللمس (كما يشترط iOS)', (await p.evaluate(() => window.__mic.starts)) === s0);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.clock.runFor(100);
check('لمس: يبدأ الاستماع عند رفع الإصبع، بعبارة واحدة (غير متواصل)، والزر أحمر «يتوقف عند سكوتك»', (await p.evaluate(() => window.__mic.cont)) === false && (await p.evaluate(() => window.__mic.starts)) === s0 + 1 && (await mic(p).getAttribute('data-state')) === 'rec' && (await mic(p).innerText()).includes('يتوقف عند سكوتك'));
await p.clock.runFor(2500);
check('لمس: عند سكوت المتحدث تُحلَّل العبارة تلقائياً (3.000 بنزين)', (await p.inputValue('#v-amount')) === '3.000' && (await p.inputValue('#v-cat')) === 'fuel');
check('لمس: لا نقرة مكررة ولا جلسة ثانية', (await p.evaluate(() => window.__mic.starts)) === s0 + 1 && (await p.locator('#voice-sheet').count()) === 1);
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
await p.evaluate(() => { window.__say = { interim: ['اربعة ريال اكل'], delay: 200 }; });
await tap(); await p.clock.runFor(600);
await tap(); await p.clock.runFor(2000);
check('لمس: لمسة ثانية تنهي الاستماع وتحلّل', (await p.inputValue('#v-amount')) === '4.000' && (await p.inputValue('#v-cat')) === 'food');
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
const vis = (v) => p.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { value: x, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
// نافذة إذن الميكروفون في iOS قد تُخفي الصفحة لحظة: لا يُغلق الاستماع
await p.evaluate(() => { window.__say = { interim: ['سبعة ريال بنزين'] }; });
const a0 = await p.evaluate(() => window.__mic.aborts);
await press(p, mic(p)); await p.clock.runFor(300);
await vis('hidden'); await p.clock.runFor(400); await vis('visible'); await p.clock.runFor(600);
await p.mouse.up(); await p.clock.runFor(2000);
check('إخفاء لحظي (نافذة الإذن): يستمر الاستماع ويُحلَّل الكلام', (await p.evaluate(() => window.__mic.aborts)) === a0 + 1 && (await p.inputValue('#v-amount')) === '7.000');
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
await p.evaluate(() => { window.__say = { interim: ['سبعة ريال'] }; });
await press(p, mic(p)); await p.clock.runFor(500);
await vis('hidden'); await p.clock.runFor(2000);
await p.mouse.up(); await p.clock.runFor(2000);
check('مغادرة الصفحة أثناء الاستماع: يُغلق الميكروفون ولا يُفتح شيء', (await p.evaluate(() => window.__mic.aborts)) >= 1 && (await p.locator('#voice-sheet').count()) === 0 && (await nov(p)).transactions.length === N0);
await p.context().close();

console.log('3) طلب الحقل الناقص فقط، والتعديل قبل الحفظ');
p = await open();
await say(p, { final: ['ستمية وثمانطعش بيسة'] });
check('المبلغ 0.618 والبند مطلوب، والحفظ معطّل', (await p.inputValue('#v-amount')) === '0.618' && await p.locator('#v-save').isDisabled() && flat(await p.locator('#voice-review').innerText()).includes('اختر البند'));
await p.selectOption('#v-cat', 'fuel'); await p.clock.runFor(50);
check('بعد اختيار البند فقط يصبح الحفظ متاحاً (المبلغ لم يُطلب مجدداً)', await p.locator('#v-save').isEnabled() && (await p.inputValue('#v-amount')) === '0.618');
await p.fill('#v-amount', '0.75'); await p.selectOption('#v-cat', 'food'); await p.fill('#v-note', 'قهوة');
await p.locator('#v-save').click(); await p.clock.runFor(400);
m = await nov(p);
const t2 = m.transactions[m.transactions.length - 1];
check('حُفظ ما عُدّل: 0.750 على «أكل» بوصف «قهوة»', t2.amount === 0.75 && t2.catId === 'food' && t2.note === 'قهوة' && (await homeBal(p)).includes('12.817'), await homeBal(p));
await say(p, { final: ['500 شاي'] });
check('عدد بلا وحدة: سؤال «ريال أم بيسة؟» والحفظ معطّل حتى الاختيار', await p.locator('#v-unit').isVisible() && await p.locator('#v-save').isDisabled());
await p.locator('#v-unit button').nth(1).click(); await p.clock.runFor(50);
check('اختيار «بيسة» ⇒ 0.500', (await p.inputValue('#v-amount')) === '0.500' && await p.locator('#v-save').isEnabled());
await p.locator('#v-cancel').click();
await p.context().close();
// بند «الأطفال» يُضاف هنا فقط: مع «ترفيه» تصبح «ملاهي مع العيال» محتملة للبندين
const kids = () => { const s = novStore(); const n = novMonth(); n.categories = [...n.categories, { id: 'kids', name: 'الأطفال', group: 'temp', budget: 20, account: 'applepay' }]; s.months = [n]; return s; };
p = await open({ data: kids() });
await say(p, { final: ['ملاهي مع العيال خمسة ريال'] });
check('احتمالان متقاربان: تُعرض الخيارات ولا يُختار تلقائياً', (await p.inputValue('#v-cat')) === '' && (await p.locator('#v-cands button').count()) === 2, String(await p.locator('#v-cands button').count()));
await p.locator('#v-cancel').click();
await p.context().close();

console.log('4) الدخل والسلفة والتاريخ ودورة الراتب');
p = await open();
await say(p, { final: ['حصلت 28 ريال من الأسهم'] });
check('دخل إضافي باسم «أرباح الأسهم» بلا بند', (await p.inputValue('#v-kind')) === 'income' && (await p.inputValue('#v-name')) === 'أرباح الأسهم' && (await p.locator('#v-cat').count()) === 0);
await p.locator('#v-save').click(); await p.clock.runFor(400);
m = await nov(p);
check('أُضيف إلى الدخل والرصيد 13.567 + 28 = 41.567', m.incomes.some((i) => i.name === 'أرباح الأسهم' && i.amount === 28 && i.date === '2026-12-16' && !i.kind) && (await homeBal(p)).includes('41.567'));
await say(p, { final: ['تسلفت خمسة ريال'] });
await p.locator('#v-save').click(); await p.clock.runFor(400);
let st = await store(p);
m = st.months.find((x) => x.id === 'nov');
const loan = m.incomes.find((i) => i.kind === 'loan');
check('السلفة: مبلغ مقترض لا دخل، وتُضاف إلى الديون (المسار نفسه)', loan && loan.amount === 5 && st.debts.some((d) => d.id === loan.debtId && d.opening === 5 && d.linkedCatId === 'debt') && (await homeBal(p)).includes('46.567'));
await say(p, { final: ['أمس دفعت ريالين بنزين'] });
check('«أمس» ⇒ 15 ديسمبر', (await p.inputValue('#v-date')) === '2026-12-15');
await p.locator('#v-save').click(); await p.clock.runFor(400);
check('حُفظت بتاريخ أمس', (await nov(p)).transactions.some((x) => x.date === '2026-12-15' && x.amount === 2 && x.catId === 'fuel'));
await p.context().close();

const twoCycles = () => { const s = novStore(); const oct = { ...novMonth(), id: 'oct', period: '2026-10', label: 'راتب أكتوبر 2026', transactions: [], incomes: [] }; s.months = [oct, novMonth()]; return s; };
p = await open({ data: twoCycles() });
await say(p, { final: ['بنزين ثلاثة ريال'] });
await p.fill('#v-date', '2026-11-10'); await p.clock.runFor(50);
check('تاريخ في دورة سابقة محفوظة: يُبيَّن أنها تُسجَّل هناك', flat(await p.locator('#v-cycle').innerText()).includes('راتب أكتوبر 2026'));
await p.locator('#v-save').click(); await p.clock.runFor(400);
st = await store(p);
check('سُجّلت في سجل أكتوبر لا نوفمبر، ولم يُنشأ سجل', st.months.length === 2 && st.months[0].transactions.length === 1 && st.months[0].transactions[0].date === '2026-11-10' && st.months[1].transactions.length === N0);
check('الرئيسية تبقى على الدورة الجارية ورصيدها كما هو (13.567)', (await homeBal(p)).includes('13.567'));
await p.context().close();

console.log('5) منع التكرار');
const arch = () => { const s = novStore(); const n = novMonth(); n.categories = [...n.categories, { id: 'meals', name: 'الوجبات الصحية', group: 'temp', budget: 50, account: 'card1', archived: true }]; n.transactions = [...n.transactions, { id: 'm1', catId: 'meals', amount: 50, date: '2026-11-29', account: 'card1', created: Date.UTC(2026, 10, 29) }]; s.months = [n]; return s; };
p = await open({ data: arch() });
await say(p, { final: ['خمسين ريال اكل'] });
check('المبلغ نفسه على بند مؤرشف: تحذير قبل الحفظ', await p.locator('#v-reentry').isVisible());
check('البند المؤرشف لا يُقترح', !(await p.locator('#v-cat option[value="meals"]').count()));
await p.locator('#v-cancel').click();
await say(p, { final: ['سبعة ريال بنزين'] });
await p.locator('#v-save').click(); await p.clock.runFor(300);
await say(p, { final: ['سبعة ريال بنزين'] });
check('العبارة نفسها بعد دقائق: تحذير «عملية مطابقة»', await p.locator('#v-dup').isVisible());
await p.locator('#v-cancel').click();
await p.context().close();

console.log('6) البدائل: رفض الصلاحية، دون اتصال، متصفح بلا دعم');
p = await open();
await hold(p, { error: 'not-allowed' });
check('رفض الميكروفون: رسالة واضحة وحقل نصي (دون زر ميكروفون)', flat(await p.locator('#voice-type').innerText()).includes('لم يُسمح باستخدام الميكروفون') && (await p.locator('#voice-sheet .hold-mic').count()) === 0);
check('رمز الخطأ ظاهر للتشخيص', (await p.locator('#voice-code').innerText()).includes('not-allowed'));
await p.fill('#voice-text', 'عبيت السيارة'); await p.clock.runFor(2000);
check('إملاء ناقص (بلا مبلغ): لا تحليل تلقائي', await p.locator('#voice-text').isVisible());
await p.fill('#voice-text', 'عبيت السيارة بخمسة ريال'); await p.clock.runFor(1000);
check('لا تحليل قبل توقف الإملاء', await p.locator('#voice-text').isVisible());
await p.clock.runFor(800);
check('بعد توقف الإملاء تُحلَّل العبارة تلقائياً دون زر', (await p.inputValue('#v-amount')) === '5.000' && (await p.inputValue('#v-cat')) === 'fuel');
await p.locator('#v-save').click(); await p.clock.runFor(300);
check('حُفظت والرصيد 8.567', (await homeBal(p)).includes('8.567'));
await p.context().close();
p = await open({ offline: true });
await hold(p, { final: ['سبعة ريال بنزين'] });
check('دون اتصال: لا تشغيل للميكروفون، والإدخال النصي يعمل', (await p.evaluate(() => window.__mic.starts)) === 0 && flat(await p.locator('#voice-type').innerText()).includes('الإنترنت'));
await p.fill('#voice-text', 'ريال ونص عشاء'); await p.keyboard.press('Enter'); await p.clock.runFor(100);
await p.locator('#v-save').click(); await p.clock.runFor(300);
check('حُفظت دون اتصال: 13.567 − 1.5 = 12.067', (await homeBal(p)).includes('12.067'));
await p.context().close();
p = await open({ mock: false, noApi: true });
await mic(p).click(); await p.clock.runFor(200);
check('متصفح بلا Web Speech API: الإدخال النصي مباشرة', flat(await p.locator('#voice-type').innerText()).includes('غير متاح'));
await p.context().close();

console.log('7) التعطيل والعرض');
p = await open();
await p.getByRole('navigation').getByText('الأدوات', { exact: true }).click(); await p.clock.runFor(250);
await p.getByRole('button', { name: /إعدادات الراتب والمظهر/ }).click(); await p.clock.runFor(300);
await p.locator('#set-voice').uncheck(); await p.clock.runFor(100);
await p.getByRole('navigation').getByText('الرئيسية', { exact: true }).click(); await p.clock.runFor(250);
check('إيقاف الميزة يخفي الزر فقط', (await p.locator('.hold-mic').count()) === 0 && await p.locator('.home-manual').isVisible() && (await nov(p)).transactions.length === N0);
await p.context().close();
p = await open({ width: 320 });
const mb = await mic(p).boundingBox();
check('320px: الزران في الرئيسية داخل الشاشة', mb.x >= 0 && mb.x + mb.width <= 320);
await say(p, { final: ['ستمية وثمانطعش بيسة'] });
check('320px: المراجعة بلا تمرير أفقي', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 320);
await p.context().close();

check('لا أخطاء في الوحدة', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
