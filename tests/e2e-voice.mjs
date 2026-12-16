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

// محاكي التعرف على الكلام: window.__say = { interim: [...], final: [...alternatives] } أو { error: 'not-allowed' }
const MOCK = () => {
  window.__mic = { starts: 0, aborts: 0, active: false };
  class FakeRec {
    start() {
      window.__mic.starts++; window.__mic.active = true;
      const s = window.__say || {};
      const ev = (results, idx = 0) => ({ resultIndex: idx, results });
      const R = (alts, isFinal) => { const r = alts.map((t) => ({ transcript: t, confidence: 0.9 })); r.isFinal = isFinal; return r; };
      setTimeout(() => {
        if (!window.__mic.active) return;
        if (s.error) { this.onerror?.({ error: s.error }); window.__mic.active = false; this.onend?.(); return; }
        for (const t of s.interim || []) this.onresult?.(ev([R([t], false)]));
        if (s.final) this.onresult?.(ev([R(s.final, true)]));
        window.__mic.active = false; this.onend?.();
      }, s.delay || 200);
    }
    abort() { window.__mic.aborts++; window.__mic.active = false; }
    stop() { window.__mic.active = false; }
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
const say = async (p, s) => { await p.evaluate((x) => { window.__say = x; }, s); await p.locator('.home-voice').click(); await p.clock.runFor(400); };
const N0 = novMonth().transactions.length;

console.log('1) اضغط ← تحدّث ← راجع ← أكّد');
let p = await open();
check('زر التسجيل الصوتي بجانب زر التسجيل اليدوي', await p.locator('.home-voice').isVisible() && Math.abs((await p.locator('.home-voice').boundingBox()).y - (await p.locator('.home-manual').boundingBox()).y) < 2);
await say(p, { interim: ['سبعة', 'سبعة ريال'], final: ['سبعة ريال بنزين'] });
check('بطاقة المراجعة: النص والمبلغ والبند والنوع والتاريخ والوصف', flat(await p.locator('#voice-heard').innerText()).includes('سبعة ريال بنزين') && (await p.inputValue('#v-amount')) === '7.000' && (await p.inputValue('#v-cat')) === 'fuel' && (await p.inputValue('#v-kind')) === 'expense' && (await p.inputValue('#v-date')) === '2026-12-16' && (await p.inputValue('#v-note')) === 'سبعة ريال بنزين');
check('لا شيء محفوظ قبل التأكيد', (await nov(p)).transactions.length === N0);
check('الميكروفون مغلق بعد انتهاء الكلام', (await p.evaluate(() => window.__mic.active)) === false);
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

console.log('2) الإلغاء والنتائج الجزئية');
p = await open();
await p.evaluate(() => { window.__say = { interim: ['سبعة ريال'], final: ['سبعة ريال بنزين'], delay: 5000 }; });
await p.locator('.home-voice').click(); await p.clock.runFor(600);
await p.locator('#voice-cancel').click(); await p.clock.runFor(400);
check('الإلغاء أثناء الاستماع: لا عملية والميكروفون مغلق', (await nov(p)).transactions.length === N0 && (await p.evaluate(() => window.__mic.aborts)) >= 1 && !(await p.evaluate(() => window.__mic.active)) && (await p.locator('#voice-sheet').count()) === 0);
await say(p, { interim: ['خمسة ريال'], error: 'no-speech' });
check('نتيجة جزئية ثم انقطاع: لا تُستخدم ولا تُحفظ، ويظهر الإدخال النصي', (await p.locator('#voice-type').isVisible()) && (await p.locator('#voice-review').count()) === 0 && (await nov(p)).transactions.length === N0);
await p.locator('#voice-sheet button[aria-label="إغلاق"]').click(); await p.clock.runFor(200);
await say(p, { final: ['ريال ونص عشاء'] });
await p.locator('#v-cancel').click(); await p.clock.runFor(200);
check('الإلغاء من المراجعة: لا عملية', (await nov(p)).transactions.length === N0);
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
await say(p, { error: 'not-allowed' });
check('رفض الميكروفون: رسالة واضحة وحقل نصي', flat(await p.locator('#voice-type').innerText()).includes('لم يُسمح باستخدام الميكروفون'));
await p.fill('#voice-text', 'عبيت السيارة بخمسة ريال'); await p.locator('#voice-type button[type="submit"]').click(); await p.clock.runFor(100);
check('العبارة المكتوبة تُحلَّل بالطريقة نفسها', (await p.inputValue('#v-amount')) === '5.000' && (await p.inputValue('#v-cat')) === 'fuel');
await p.locator('#v-save').click(); await p.clock.runFor(300);
check('حُفظت والرصيد 8.567', (await homeBal(p)).includes('8.567'));
await p.context().close();
p = await open({ offline: true });
await say(p, { final: ['سبعة ريال بنزين'] });
check('دون اتصال: لا تشغيل للميكروفون، والإدخال النصي يعمل', (await p.evaluate(() => window.__mic.starts)) === 0 && flat(await p.locator('#voice-type').innerText()).includes('الإنترنت'));
await p.fill('#voice-text', 'ريال ونص عشاء'); await p.keyboard.press('Enter'); await p.clock.runFor(100);
await p.locator('#v-save').click(); await p.clock.runFor(300);
check('حُفظت دون اتصال: 13.567 − 1.5 = 12.067', (await homeBal(p)).includes('12.067'));
await p.context().close();
p = await open({ mock: false, noApi: true });
await p.locator('.home-voice').click(); await p.clock.runFor(200);
check('متصفح بلا Web Speech API: الإدخال النصي مباشرة', flat(await p.locator('#voice-type').innerText()).includes('غير متاح'));
await p.context().close();

console.log('7) التعطيل والعرض');
p = await open();
await p.getByRole('navigation').getByText('الأدوات', { exact: true }).click(); await p.clock.runFor(250);
await p.getByRole('button', { name: /إعدادات الراتب والمظهر/ }).click(); await p.clock.runFor(300);
await p.locator('#set-voice').uncheck(); await p.clock.runFor(100);
await p.getByRole('navigation').getByText('الرئيسية', { exact: true }).click(); await p.clock.runFor(250);
check('إيقاف الميزة يخفي الزر فقط', (await p.locator('.home-voice').count()) === 0 && await p.locator('.home-manual').isVisible() && (await nov(p)).transactions.length === N0);
await p.context().close();
p = await open({ width: 320 });
await say(p, { final: ['ستمية وثمانطعش بيسة'] });
check('320px: المراجعة بلا تمرير أفقي', (await p.evaluate(() => document.documentElement.scrollWidth)) <= 320);
await p.context().close();

check('لا أخطاء في الوحدة', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
