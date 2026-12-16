// تدقيق السلامة في المتصفح: تعديل العمليات ونقلها، حذف البنود ودمجها ونقل المخصصات، فحص السلامة، سجل التدقيق والتراجع،
// التزامن بين نافذتين، وتطابق اللوحة والتقرير بعد كل تعديل. بيانات معزولة (نوفمبر 2026) وساعة افتراضية (16 ديسمبر 2026).
import { createRequire } from 'node:module';
import path from 'node:path';
import { novStore } from './fixtures/nov2026.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
let URL = `file://${path.resolve('index.html')}`;
import http from 'node:http';
import { readFileSync } from 'node:fs';

// الواجهة المبسّطة: البنود والمؤشرات التفصيلية انتقلت من «الرئيسية» إلى «التفاصيل» (دون تغيير محتواها)
const toDetails = async (p) => { const b = p.getByRole('navigation').getByText('التفاصيل', { exact: true }); if (await b.count()) { await b.click(); await p.waitForTimeout(30); } };
let failed = 0, passed = 0;
const area = {}; let cur = '';
const check = (name, cond, extra = '') => { area[cur] = area[cur] || { ok: 0, fail: 0 }; area[cur][cond ? 'ok' : 'fail']++; if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${extra}`); } };
const section = (t) => { cur = t; console.log(t); };
const flat = (s) => s.replace(/\s+/g, ' ').replace(/,/g, '');

// سيناريو التقرير: بند وجبات أُرشف وله عملية 29 نوفمبر، ثم بند جديد وأُعيد تسجيل 50 يوم 16 ديسمبر
const seed = () => {
  const st = novStore();
  const m = st.months[0];
  m.categories.push({ id: 'meal', name: 'اشتراك الوجبات الصحية', group: 'daily', budget: 50, account: 'applepay', archived: true });
  m.categories.push({ id: 'meal2', name: 'الوجبات الصحية', group: 'daily', budget: 50, account: 'applepay' });
  m.transactions.push({ id: 'meal1', catId: 'meal', account: 'applepay', amount: 50, date: '2026-11-29', note: 'اشتراك الوجبات', created: Date.parse('2026-11-29T10:00:00+04:00') });
  m.transactions.push({ id: 'meal2tx', catId: 'meal2', account: 'applepay', amount: 50, date: '2026-12-16', note: 'اشتراك الوجبات', created: Date.parse('2026-12-16T09:00:00+04:00') });
  m.transactions.push({ id: 'n22', catId: 'fuel', account: 'applepay', amount: 3, date: '2026-11-22', note: '', created: Date.parse('2026-11-22T09:00:00+04:00') });
  return st;
};

const b = await chromium.launch();
const errs = [];
async function open({ data = seed(), width, ctx: given } = {}) {
  const ctx = given || await b.newContext({ ...devices['iPhone 13'], ...(width ? { viewport: { width, height: 800 } } : {}), deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.clock.install({ time: new Date('2026-12-16T12:00:00+04:00') });
  if (!given) {
    await ctx.addInitScript((v) => { if (sessionStorage.getItem('seeded')) return; localStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', v); sessionStorage.setItem('seeded', '1'); }, JSON.stringify(data));
  }
  await p.goto(URL); await p.clock.runFor(600);
  await toDetails(p);
  return p;
}
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));
const nov = async (p) => (await store(p)).months.find((m) => m.id === 'nov');
const nav = async (p, t) => { await p.getByRole('navigation').getByText(t, { exact: true }).click(); await p.clock.runFor(250); };
const tool = async (p, name) => { await nav(p, 'الأدوات'); if (await p.getByRole('button', { name: 'رجوع للأدوات' }).count()) { await p.getByRole('button', { name: 'رجوع للأدوات' }).click(); await p.clock.runFor(150); } await p.getByRole('button', { name }).click(); await p.clock.runFor(300); };
const balanceCard = async (p) => { await nav(p, 'التفاصيل'); return flat(await p.locator('.balance-card').innerText()); };
const tile = async (p, label) => {
  const esc = label.replace(/[()]/g, (c) => `\\${c}`);
  const t = await p.locator('article p.text-muted', { hasText: new RegExp(`^${esc}$`) }).first().locator('xpath=..').innerText();
  return flat(t).replace(label, '').replace('ر.ع', '').trim();
};
const report = async (p) => {
  await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).first().click(); await p.clock.runFor(400);
  const r = { paid: await tile(p, 'المصروفات والتحويلات (صافي)'), balance: await tile(p, 'الرصيد الفعلي المتاح للصرف'), planned: await tile(p, 'إجمالي المخصصات'), forecast: await tile(p, 'المتوقع نهاية الدورة إن صُرفت بقية المخصصات') };
  await p.keyboard.press('Escape'); await p.clock.runFor(200);
  return r;
};
const editTx = async (p, rowText, fill) => {
  await nav(p, 'السجل');
  const row = p.locator('li', { hasText: rowText }).first();
  await row.getByRole('button', { name: 'تعديل العملية' }).click(); await p.clock.runFor(300);
  await fill();
  await p.getByRole('button', { name: 'حفظ التعديل' }).click(); await p.clock.runFor(300);
};

// ================= 1) سيناريو التقرير: الفحص يكشف دون أن يحذف =================
section('1) فحص السلامة على سيناريو نوفمبر');
let p = await open();
const r0 = await report(p);
await tool(p, /فحص سلامة البيانات/);
let h = flat(await p.locator('main').innerText());
check('المعادلات متطابقة', flat(await p.locator('#health-status').innerText()).includes('كل المعادلات متطابقة'), await p.locator('#health-status').innerText());
check('البند المؤرشف وعمليته المحسوبة ظاهران', flat(await p.locator('#health-archived').innerText()).includes('اشتراك الوجبات الصحية · 1 عملية · 50.000'));
const sim = flat(await p.locator('#health-similar').innerText());
check('عمليتا 50 (29 نوفمبر و16 ديسمبر) معروضتان كمتشابهتين مع وقت الإدخال', sim.includes('29 نوفمبر') && sim.includes('16 ديسمبر') && /أُدخلت: .*29/.test(sim) && /أُدخلت: .*16/.test(sim), sim.slice(0, 300));
check('عملية 22 نوفمبر قبل بداية الدورة (23 نوفمبر) مكشوفة', flat(await p.locator('#health-outside').innerText()).includes('22 نوفمبر'));
check('الفحص لم يحذف أو يغيّر شيئاً', (await nov(p)).transactions.length === seed().months[0].transactions.length);
const formulas = flat(await p.locator('#health-formulas').innerText());
check('قيم المعادلات في الفحص = التقرير', formulas.includes(r0.paid) && formulas.includes(r0.balance) && formulas.includes(r0.forecast), JSON.stringify(r0));

// ================= 2) نقل عملية وتعديلها =================
section('2) نقل عملية بين بندين وتعديل قيمتها');
const n0 = (await nov(p)).transactions.length;
await editTx(p, 'الوجبات الصحية', async () => { await p.selectOption('#f-cat', 'food'); });
let m = await nov(p);
const moved = m.transactions.find((t) => t.id === 'meal2tx');
check('النقل يحدّث العملية نفسها (المعرّف ووقت الإدخال) دون تكرار', moved.catId === 'food' && moved.created === Date.parse('2026-12-16T09:00:00+04:00') && m.transactions.length === n0);
let r1 = await report(p);
check('النقل لا يغير صافي المصروفات ولا الرصيد ولا التوقع', r1.paid === r0.paid && r1.balance === r0.balance && r1.planned === r0.planned, JSON.stringify([r0, r1]));
await editTx(p, 'اشتراك الوجبات', async () => { await p.fill('#f-amount', '45.5'); });
r1 = await report(p);
const exp = (x, d) => (Math.round((Number(x) + d) * 1000) / 1000).toFixed(3);
check('تعديل القيمة (50 ← 45.5) ينعكس فوراً على المصروفات والرصيد', r1.paid === exp(r0.paid, -4.5) && r1.balance === exp(r0.balance, 4.5), JSON.stringify(r1));
check('اللوحة تطابق التقرير بعد التعديل', (await balanceCard(p)).includes(r1.balance));

// ================= 3) البنود: حذف بخيارات، دمج، نقل مخصص =================
section('3) حذف البند ودمجه ونقل المخصص');
const openItem = async (name) => { await nav(p, 'التفاصيل'); await p.getByRole('button', { name: `تعديل ${name}` }).first().click(); await p.clock.runFor(300); };
await openItem('ترفيه');
await p.getByRole('button', { name: 'حذف البند' }).click(); await p.clock.runFor(200);
check('بند له عمليات: لوحة خيارات بدل الأرشفة الصامتة', await p.locator('#delete-item-panel').isVisible());
await p.selectOption('#del-target', 'food');
await p.locator('#delete-item-panel').getByRole('button', { name: 'تنفيذ' }).click(); await p.clock.runFor(300);
m = await nov(p);
let r2 = await report(p);
check('نقل العمليات ثم حذف البند: لا عمليات يتيمة ولا تغيّر في المصروفات', !m.categories.some((c) => c.id === 'fun') && !m.transactions.some((t) => t.catId === 'fun') && r2.paid === r1.paid, JSON.stringify(r2));
await openItem('أكل');
await p.getByRole('button', { name: /دمج البند أو نقل جزء من مخصصه/ }).click(); await p.clock.runFor(150);
await p.selectOption('#budget-target', 'fuel'); await p.fill('#budget-amount', '10');
await p.getByRole('button', { name: 'نقل المخصص' }).click(); await p.clock.runFor(300);
let r3 = await report(p);
check('نقل 10 من مخصص «أكل» إلى «بنزين» لا يغير إجمالي المخصصات', r3.planned === r2.planned && r3.paid === r2.paid, JSON.stringify(r3));
await openItem('راشن');
await p.getByRole('button', { name: /دمج البند أو نقل جزء من مخصصه/ }).click(); await p.clock.runFor(150);
await p.selectOption('#merge-target', 'food');
await p.getByRole('button', { name: 'دمج', exact: true }).click(); await p.clock.runFor(300);
const r4 = await report(p);
m = await nov(p);
check('دمج «راشن» في «أكل»: الإجماليات ثابتة والبند حُذف', r4.planned === r3.planned && r4.paid === r3.paid && !m.categories.some((c) => c.id === 'ration'), JSON.stringify(r4));

// ================= 4) سجل التدقيق والتراجع =================
section('4) سجل التدقيق والتراجع');
await tool(p, /فحص سلامة البيانات/);
const log = flat(await p.locator('#audit-log').innerText());
check('السجل يحفظ النقل والتعديل والحذف والدمج ونقل المخصص', ['نقل عملية', 'تعديل عملية', 'حذف «ترفيه»', 'دمج «راشن»', 'نقل 10'].every((k) => log.includes(k)), log.slice(0, 400));
check('المعادلات ما زالت متطابقة بعد كل التعديلات', flat(await p.locator('#health-status').innerText()).includes('كل المعادلات متطابقة'));
await p.locator('#audit-log').getByRole('button', { name: /تراجع: دمج/ }).click(); await p.clock.runFor(100);
const toastTxt = await p.locator('[role=status]').last().innerText().catch(() => '');
await p.clock.runFor(200);
m = await nov(p);
const r5 = await report(p);
check('التراجع عن الدمج يعيد البند ومخصصه والإجماليات كما كانت', m.categories.some((c) => c.id === 'ration') && r5.planned === r3.planned && r5.paid === r3.paid && toastTxt.includes('تم التراجع'), toastTxt);
await p.locator('#audit-log').getByRole('button', { name: /تراجع: نقل عملية/ }).click(); await p.clock.runFor(300);
check('التراجع عن تعديل أقدم مرفوض إن تغيّر الشهر بعده', (await nov(p)).transactions.find((t) => t.id === 'meal2tx').catId === 'food');
const before = (await nov(p)).transactions.length;
await p.reload(); await p.clock.runFor(500);
m = await nov(p);
check('البيانات محفوظة بعد إعادة التحميل دون تكرار أو استعادة المحذوف', m.transactions.length === before && !m.categories.some((c) => c.id === 'fun'), `${before} ${m.transactions.length} ${m.categories.some((c) => c.id === 'fun')} ${await p.locator('[role=status]').allInnerTexts()}`);
await p.context().close();

// ================= 5) التزامن بين نافذتين =================
section('5) التزامن بين نافذتين');
// عبر http: صفحات file:// في Chromium قد تُعطى أحياناً تخزيناً منفصلاً (أصل معتم لكل صفحة)، فلا يوجد ما يُزامَن.
// على claude.ai أو أي خادم، النافذتان من الأصل نفسه وتتشاركان localStorage.
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(readFileSync('index.html')); });
await new Promise((res) => srv.listen(0, '127.0.0.1', res));
const fileURL = URL; URL = `http://127.0.0.1:${srv.address().port}/index.html`;
const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: false });
await ctx.addInitScript((v) => { if (localStorage.getItem('seed-done')) return; localStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', v); localStorage.setItem('seed-done', '1'); }, JSON.stringify(seed()));
const A = await open({ ctx }), B = await open({ ctx });
await A.evaluate(() => {}); // كلتا النافذتين على البيانات نفسها
const bBefore = await balanceCard(B);
await nav(A, 'السجل');
await A.locator('li', { hasText: 'اشتراك الوجبات' }).first().getByRole('button', { name: 'حذف العملية' }).click();
await A.getByRole('button', { name: 'تأكيد', exact: true }).click(); await A.clock.runFor(300);
const aTx = (await store(A)).months[0].transactions.length;
check('الحذف تم في النافذة الأولى', aTx === seed().months[0].transactions.length - 1, String(aTx));
let bAfter = '';
// Chromium ينقل تغيير localStorage إلى نافذة أخرى بتأخير متفاوت (حتى ~ثانيتين في هذه البيئة)؛ ننتظر وصوله
for (let k = 0; k < 30 && !bAfter.includes('-39.433'); k++) { await B.waitForTimeout(100); await B.clock.runFor(100); bAfter = await balanceCard(B); }
const viaEvent = bAfter.includes('-39.433');
// حدث التخزين بين صفحات file:// في Chromium غير مضمون التوقيت؛ العودة إلى النافذة (focus) تحمّل الأحدث احتياطاً
if (!viaEvent) { await B.evaluate(() => window.dispatchEvent(new Event('focus'))); await B.clock.runFor(200); bAfter = await balanceCard(B); }
console.log(`    (التحديث ${viaEvent ? 'عبر حدث التخزين' : 'عند العودة إلى النافذة'})`);
check('حذف في نافذة يظهر في الأخرى دون إعادة تحميل (−89.433 ← −39.433)', bBefore.includes('-89.433') && bAfter.includes('-39.433'), `${bBefore} | ${bAfter}`);
// تعديل في النافذة الثانية بعد التزامن لا يعيد العملية المحذوفة
await nav(B, 'السجل');
await B.locator('li', { hasText: 'الإيجار' }).first().getByRole('button', { name: 'تعديل العملية' }).click(); await B.clock.runFor(200);
await B.fill('#f-note', 'تحقق'); await B.getByRole('button', { name: 'حفظ التعديل' }).click(); await B.clock.runFor(300);
const after = (await store(A)).months[0].transactions;
check('تعديل لاحق في النافذة الأخرى لا يستعيد العملية المحذوفة', after.filter((t) => t.note === 'اشتراك الوجبات').length === 1);
await ctx.close();
srv.close(); URL = fileURL;

// ================= 6) عام =================
section('6) عام');
p = await open({ width: 320 });
await openItemAt320();
async function openItemAt320() { await p.getByRole('button', { name: 'تعديل أكل' }).first().click(); await p.clock.runFor(300); await p.getByRole('button', { name: 'حذف البند' }).click(); await p.clock.runFor(200); }
check('لوحة حذف البند بلا تمرير أفقي عند 320px', await p.evaluate(() => document.documentElement.scrollWidth <= 320));
await p.context().close();
check('لا أخطاء في وحدة التحكم', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
console.log('SUMMARY ' + JSON.stringify(area));
process.exit(failed ? 1 : 0);
