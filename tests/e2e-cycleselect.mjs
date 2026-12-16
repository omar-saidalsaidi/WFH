// الدورة المعروضة عند الفتح حسب دورة الراتب (23 إلى 22) — بيانات معزولة وساعة افتراضية (مسقط)
// المخزن: أكتوبر، نوفمبر (بيانات نوفمبر المرجعية)، ديسمبر، والسجل النشط المحفوظ = ديسمبر (كما لو ضُغط «ابدأ الشهر»).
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

const blank = (id, period, label) => ({ ...novMonth(), id, period, label, transactions: [], incomes: [] });
const multi = ({ withDec = true, activeId = 'dec' } = {}) => {
  const st = novStore();
  st.settings = { ...st.settings, payShift: 'before', holidays: [] };
  st.months = [blank('oct', '2026-10', 'راتب أكتوبر 2026'), novMonth(), ...(withDec ? [blank('dec', '2026-12', 'راتب ديسمبر 2026')] : [])];
  st.activeId = withDec ? activeId : 'nov';
  return st;
};

const b = await chromium.launch();
const errs = [];
async function open(data, time) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.clock.install({ time: new Date(time) });
  await p.goto(URL);
  await p.evaluate((v) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', JSON.stringify(v)); }, data);
  await p.reload(); await p.clock.runFor(600);
  await toDetails(p);
  return p;
}
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));
const shown = async (p) => (await p.locator('header button[aria-label$="تغيير الشهر"]').first().getAttribute('aria-label')).replace('، تغيير الشهر', '');
const fin = (st) => JSON.stringify({ months: st.months, debts: st.debts, goals: st.goals });

console.log('1) الفتح على الدورة الجارية والسجل المحفوظ = ديسمبر');
const cases = [
  ['2026-12-16T09:00:00+04:00', 'راتب شهر نوفمبر 2026'],
  ['2026-12-22T23:30:00+04:00', 'راتب شهر نوفمبر 2026'],
  ['2026-12-23T00:30:00+04:00', 'راتب ديسمبر 2026'],
];
for (const [t, want] of cases) {
  const data = multi();
  const p = await open(data, t);
  const got = await shown(p);
  check(`${t.slice(0, 10)}: يُعرض «${want}»`, got === want, got);
  const st = await store(p);
  check(`${t.slice(0, 10)}: لم يُنشأ سجل ولم تتغير البيانات المالية`, st.months.length === 3 && fin(st) === fin(data));
  await p.context().close();
}

console.log('2) مؤشرات نوفمبر بالمحرك المحدث (16 ديسمبر)');
{
  const p = await open(multi(), '2026-12-16T09:00:00+04:00');
  const h = flat(await p.locator('.balance-card').innerText());
  check('الرصيد الفعلي 13.567 وإجمالي الدخل 791.899', h.includes('13.567') && h.includes('791.899'), h);
  await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).click(); await p.clock.runFor(400);
  const rep = flat(await p.locator('article').innerText());
  check('التقرير لنوفمبر: المتبقي بعد المخصصات −89.101 وصافي المتبقي 102.668', rep.includes('89.101') && rep.includes('102.668') && rep.includes('نوفمبر'), rep.slice(0, 300));
  await p.keyboard.press('Escape'); await p.clock.runFor(200);
  // قائمة الأشهر: شارات الحالة والتنقل اليدوي
  await p.locator('header button[aria-label$="تغيير الشهر"]').first().click(); await p.clock.runFor(300);
  const cur = await p.locator('[data-cycle="current"]').count();
  const fut = await p.locator('[data-cycle="future"]').count();
  const dlg = flat(await p.getByRole('dialog').innerText());
  check('شارة «الدورة الجارية» على نوفمبر و«لم يبدأ بعد» على ديسمبر', cur === 1 && fut === 1 && /راتب شهر نوفمبر 2026 الدورة الجارية/.test(dlg) && /راتب ديسمبر 2026 لم يبدأ بعد/.test(dlg), dlg.slice(0, 300));
  await p.getByRole('radio', { name: /راتب أكتوبر 2026/ }).click(); await p.clock.runFor(300);
  check('التنقل اليدوي إلى أكتوبر يعمل', (await shown(p)) === 'راتب أكتوبر 2026');
  await p.locator('header button[aria-label$="تغيير الشهر"]').first().click(); await p.clock.runFor(300);
  await p.getByRole('radio', { name: /راتب ديسمبر 2026/ }).click(); await p.clock.runFor(300);
  check('التنقل اليدوي إلى ديسمبر (لم يبدأ بعد) يعمل', (await shown(p)) === 'راتب ديسمبر 2026');
  await p.clock.runFor(60 * 60 * 1000);
  check('الاختيار اليدوي لا يُلغى أثناء اليوم نفسه', (await shown(p)) === 'راتب ديسمبر 2026');
  await p.reload(); await p.clock.runFor(600);
  check('إعادة الفتح تعود إلى الدورة الجارية (نوفمبر)', (await shown(p)) === 'راتب شهر نوفمبر 2026');
  await p.context().close();
}

console.log('3) عبور منتصف ليل 23 ديسمبر والمنصة مفتوحة');
{
  const p = await open(multi({ activeId: 'nov' }), '2026-12-22T23:58:00+04:00');
  check('قبل منتصف الليل: نوفمبر', (await shown(p)) === 'راتب شهر نوفمبر 2026');
  await p.clock.runFor(5 * 60 * 1000);
  check('بعد منتصف الليل: ديسمبر تلقائياً', (await shown(p)) === 'راتب ديسمبر 2026');
  await p.context().close();
}

console.log('4) لا يوجد سجل لديسمبر');
{
  const data = multi({ withDec: false });
  const p = await open(data, '2026-12-26T10:00:00+04:00');
  check('بعد 23 ديسمبر يبقى نوفمبر معروضاً ولا يُنشأ ديسمبر تلقائياً', (await shown(p)) === 'راتب شهر نوفمبر 2026' && (await store(p)).months.length === 2);
  check('البيانات المالية كما هي', fin(await store(p)) === fin(data));
  await p.context().close();
}

console.log('5) أول تشغيل بلا بيانات يوم 16 ديسمبر');
{
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
  const p = await ctx.newPage();
  await p.clock.install({ time: new Date('2026-12-16T09:00:00+04:00') });
  await p.goto(URL); await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload(); await p.clock.runFor(600);
  const st = await store(p);
  check('يُنشأ سجل لدورة نوفمبر (2026-11) لا ديسمبر', st.months.length === 1 && st.months[0].period === '2026-11', st.months[0]?.period);
  await ctx.close();
}

check('لا أخطاء في الوحدة', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
