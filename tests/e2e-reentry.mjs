// عملية محسوبة مرتين بعد إعادة التصنيف — في المتصفح، ببيانات معزولة وساعة افتراضية (16 ديسمبر 2026، مسقط).
// القيم المتوقعة يدوية (انظر tests/reentry.test.mjs): بالتكرار −86.433، بعد التصحيح −36.433.
import { createRequire } from 'node:module';
import path from 'node:path';
import { novStore, novMonth } from './fixtures/nov2026.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const URL = `file://${path.resolve('index.html')}`;

// الواجهة المبسّطة: البنود والمؤشرات التفصيلية انتقلت من «الرئيسية» إلى «التفاصيل» (دون تغيير محتواها)
const toDetails = async (p) => { const b = p.getByRole('navigation').getByText('التفاصيل', { exact: true }); if (await b.count()) { await b.click(); await p.waitForTimeout(30); } };
let failed = 0, passed = 0;
const check = (name, cond, extra = '') => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${extra}`); } };
const flat = (s) => s.replace(/\s+/g, ' ').replace(/,/g, '');

const T = Date.UTC(2026, 10, 29, 8);
const meals = { id: 'meals', name: 'الوجبات الصحية', group: 'temp', budget: 50, account: 'card1' };
const orig = { id: 'm1', catId: 'meals', amount: 50, date: '2026-11-29', note: 'اشتراك', account: 'card1', created: T };
const re = { id: 'm2', catId: 'food', amount: 50, date: '2026-12-16', note: '', account: 'applepay', created: T + 17 * 86400000 };
const seed = ({ withRe = true, extraIncome = null } = {}) => {
  const st = novStore();
  const m = novMonth();
  m.categories = [...m.categories, { ...meals, archived: true }];
  m.transactions = [...m.transactions, { ...orig }, ...(withRe ? [{ ...re }] : [])];
  if (extraIncome) m.incomes = [...m.incomes, extraIncome];
  st.months = [m];
  return st;
};

const b = await chromium.launch();
const errs = [];
async function open(data, ctx0) {
  const ctx = ctx0 || await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.clock.install({ time: new Date('2026-12-16T10:00:00+04:00') });
  await ctx.addInitScript((v) => { if (localStorage.getItem('seeded')) return; localStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', v); localStorage.setItem('seeded', '1'); /* علامة في localStorage: sessionStorage لصفحات file:// قد لا يبقى بعد إعادة التحميل */ }, JSON.stringify(data));
  await p.goto(URL); await p.clock.runFor(600);
  await toDetails(p);
  return p;
}
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));
const ls = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), k);
const nav = async (p, t) => { await p.getByRole('navigation').getByText(t, { exact: true }).click(); await p.clock.runFor(250); };
const tool = async (p, name) => { await nav(p, 'الأدوات'); if (await p.getByRole('button', { name: 'رجوع للأدوات' }).count()) { await p.getByRole('button', { name: 'رجوع للأدوات' }).click(); await p.clock.runFor(150); } await p.getByRole('button', { name }).click(); await p.clock.runFor(300); };
const balance = async (p) => { await nav(p, 'التفاصيل'); return flat(await p.locator('.balance-card').innerText()); };

console.log('1) الكشف والتصحيح بعد موافقة صريحة');
let p = await open(seed());
check('قبل التصحيح: الرصيد −86.433 (50 محسوبة مرتين)', (await balance(p)).includes('86.433'), await balance(p));
await p.locator('.notif-bell').click(); await p.clock.runFor(300);
check('مركز التنبيهات ينبّه إلى عملية محسوبة مرتين', flat(await p.getByRole('dialog', { name: 'التنبيهات' }).innerText()).includes('محسوبة مرتين'));
await p.locator('.notif-bell').click(); await p.clock.runFor(300);
await tool(p, /فحص سلامة البيانات/);
const card = p.locator('#health-reentry');
const ct = flat(await card.innerText());
check('بطاقة التصحيح تعرض العمليتين بمعرّفيهما وبنديهما وتاريخيهما', ct.includes('m1') && ct.includes('m2') && ct.includes('الوجبات الصحية (مؤرشف)') && ct.includes('أكل') && ct.includes('29 نوفمبر') && ct.includes('16 ديسمبر'), ct.slice(0, 300));
check('أثر التصحيح محسوب مسبقاً: من −86.433 إلى −36.433', flat(await card.locator('.reentry-effect').innerText()).includes('86.433') && flat(await card.locator('.reentry-effect').innerText()).includes('36.433'));
check('الفحص الشامل: خطأ «reentry» في راتب نوفمبر', (await p.locator('#health-all [data-code="reentry"][data-level="error"]').count()) === 1);
const before = await store(p);
await card.locator('.reentry-fix').click(); await p.clock.runFor(100);
check('خطوة التأكيد تسمّي العملية التي ستُحذف (m2)', flat(await card.innerText()).includes('سيُحذف') && flat(await card.innerText()).includes('m2'));
check('لا تغيير قبل التأكيد', JSON.stringify((await store(p)).months) === JSON.stringify(before.months));
await card.locator('.reentry-confirm').click(); await p.clock.runFor(400);
let nov = (await store(p)).months[0];
check('بقيت الأصلية m1 بتاريخها ونُقلت إلى «أكل»، وحُذفت m2', nov.transactions.find((t) => t.id === 'm1')?.catId === 'food' && nov.transactions.find((t) => t.id === 'm1')?.date === '2026-11-29' && !nov.transactions.some((t) => t.id === 'm2'));
check('لم يتغير أي مبلغ آخر', nov.transactions.length === before.months[0].transactions.length - 1 && nov.salary === 763 && JSON.stringify(nov.incomes) === JSON.stringify(before.months[0].incomes));
const snaps = await ls(p, 'salary-tracker-omr-snapshots');
check('نسخة احتياطية كاملة قبل التصحيح', snaps?.[0]?.reason === 'قبل تصحيح عملية محسوبة مرتين' && snaps[0].store.months[0].transactions.some((t) => t.id === 'm2'));
check('اختفت بطاقة التصحيح', (await p.locator('#health-reentry').count()) === 0);
check('بعد التصحيح: الرصيد −36.433', (await balance(p)).includes('36.433'), await balance(p));
await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).click(); await p.clock.runFor(400);
const rep = flat(await p.locator('article').innerText());
check('التقرير يطابق اللوحة: صافي المصروفات 828.332 والرصيد −36.433', rep.includes('828.332') && rep.includes('36.433'), rep.slice(0, 200));
await p.keyboard.press('Escape'); await p.clock.runFor(200);
await tool(p, /فحص سلامة البيانات/);
await p.locator('#audit-log').getByRole('button', { name: /تراجع: تصحيح عملية محسوبة مرتين/ }).click(); await p.clock.runFor(300);
check('التراجع يعيد الحالة السابقة كما كانت', JSON.stringify((await store(p)).months) === JSON.stringify(before.months));
await p.locator('#health-reentry .reentry-fix').click(); await p.clock.runFor(100);
await p.locator('#health-reentry .reentry-confirm').click(); await p.clock.runFor(400);
await p.reload(); await p.clock.runFor(600);
check('التصحيح محفوظ بعد إعادة التحميل', (await balance(p)).includes('36.433') && !(await store(p)).months[0].transactions.some((t) => t.id === 'm2'));
await p.context().close();

console.log('2) إبقاء المُعاد تسجيلها بدلاً من الأصلية');
p = await open(seed());
await tool(p, /فحص سلامة البيانات/);
await p.locator('#health-reentry input[value="re"]').check(); await p.clock.runFor(100);
await p.locator('#health-reentry .reentry-fix').click(); await p.locator('#health-reentry .reentry-confirm').click(); await p.clock.runFor(400);
nov = (await store(p)).months[0];
check('حُذفت m1 وبقيت m2 على «أكل» والرصيد −36.433', !nov.transactions.some((t) => t.id === 'm1') && nov.transactions.find((t) => t.id === 'm2')?.catId === 'food' && (await balance(p)).includes('36.433'));
await p.context().close();

console.log('3) «ليستا تكراراً»: لا يُحذف شيء ولا تُعرض مجدداً');
p = await open(seed());
const s0 = await store(p);
await tool(p, /فحص سلامة البيانات/);
await p.locator('#health-reentry .reentry-dismiss').click(); await p.clock.runFor(300);
check('اختفت البطاقة والبيانات كما هي', (await p.locator('#health-reentry').count()) === 0 && JSON.stringify((await store(p)).months) === JSON.stringify(s0.months));
await p.reload(); await p.clock.runFor(600);
await tool(p, /فحص سلامة البيانات/);
check('القرار محفوظ بعد إعادة التحميل', (await p.locator('#health-reentry').count()) === 0 && (await p.locator('[data-code="reentry"]').count()) === 0);
await p.context().close();

console.log('4) منع التكرار عند التسجيل: نقل العملية الموجودة بدل تسجيلها مرة ثانية');
p = await open(seed({ withRe: false }));
const b0 = await balance(p);
await p.getByRole('button', { name: 'تسجيل مصروف على أكل' }).first().click(); await p.clock.runFor(300);
await p.fill('#f-amount', '50'); await p.clock.runFor(100);
const w = p.locator('#f-reentry-warn');
check('تحذير يظهر مع العملية الموجودة على «الوجبات الصحية»', (await w.count()) === 1 && flat(await w.innerText()).includes('الوجبات الصحية'));
await w.getByRole('button', { name: /نقلها إلى «أكل»/ }).click(); await p.clock.runFor(400);
nov = (await store(p)).months[0];
check('نُقلت m1 إلى «أكل» دون عملية جديدة', nov.transactions.find((t) => t.id === 'm1')?.catId === 'food' && nov.transactions.length === s0.months[0].transactions.length - 1);
const bal = (t) => t.match(/ر\.ع(-?[\d.]+) إجمالي الدخل/)?.[1];
const b1 = await balance(p);
check('الرصيد الفعلي والمصروفات لم تتغير بالنقل (−36.433 / 828.332)', bal(b0) === '-36.433' && bal(b1) === '-36.433' && b1.includes('828.332'), `${bal(b0)} | ${bal(b1)}`);
// البند المؤرشف يُحسب في المخصصات بقدر ما صُرف منه، فبعد نقل عمليته تعود المخصصات إلى 881 (المتبقي بعد المخصصات −89.101)
check('المتبقي بعد المخصصات يعود إلى القيمة المرجعية −89.101', b0.includes('-139.101') && b1.includes('-89.101'));
await p.getByRole('button', { name: 'تسجيل مصروف على أكل' }).first().click(); await p.clock.runFor(300);
await p.fill('#f-amount', '50'); await p.clock.runFor(100);
check('لا تحذير بعد النقل (لا شيء مخفي بالمبلغ نفسه)', (await p.locator('#f-reentry-warn').count()) === 0);
await p.fill('#f-amount', '7'); await p.clock.runFor(100);
check('لا تحذير لمبلغ مختلف', (await p.locator('#f-reentry-warn').count()) === 0);
await p.keyboard.press('Escape'); await p.clock.runFor(200);
await p.context().close();

console.log('5) مطابقة الرصيد مع حسابك');
p = await open(seed({ withRe: false, extraIncome: { id: 'div', name: 'أرباح الأسهم', amount: 1.001, date: '2026-12-10' } }));
await tool(p, /فحص سلامة البيانات/);
// الرصيد: 791.899 + 1.001 − (778.332 + 50) = −35.432 ؛ حساب افتراضي −36.433 ⇒ الفرق 1.001
await p.fill('#rec-mine', '-36.433'); await p.clock.runFor(100);
const rr = flat(await p.locator('#rec-result').innerText());
check('الفرق 1.001 ورصيد المنصة أعلى', rr.includes('1.001') && rr.includes('أعلى'), rr);
check('يقترح «أرباح الأسهم» لأن مبلغها يساوي الفرق', (await p.locator('#rec-result .rec-match').first().innerText()).includes('أرباح الأسهم'));
await p.fill('#rec-mine', '-35.432'); await p.clock.runFor(100);
check('مطابق تماماً عند الرصيد الصحيح', flat(await p.locator('#rec-result').innerText()).includes('مطابق'));
await p.context().close();

check('لا أخطاء في الوحدة', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
