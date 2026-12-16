// الرئيسية المبسّطة (Progressive Disclosure) — بيانات نوفمبر المرجعية، 16 ديسمبر 2026 بتوقيت مسقط.
// القيم المتوقعة من بيانات المرجع: الرصيد 13.567؛ بعد مصروف 2.000 على «أكل» = 11.567.
import { createRequire } from 'node:module';
import path from 'node:path';
import { novStore } from './fixtures/nov2026.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const URL = `file://${path.resolve('index.html')}`;
let failed = 0, passed = 0;
const check = (name, cond, extra = '') => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${extra}`); } };
const flat = (s) => s.replace(/\s+/g, ' ').replace(/,/g, '');

const b = await chromium.launch();
const errs = [];
async function open({ data = novStore(), width, scheme = 'light' } = {}) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], ...(width ? { viewport: { width, height: 760 } } : {}), colorScheme: scheme, deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.clock.install({ time: new Date('2026-12-16T10:00:00+04:00') });
  await p.goto(URL);
  await p.evaluate((v) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', JSON.stringify(v)); }, data);
  await p.reload(); await p.clock.runFor(600);
  return p;
}
const nav = async (p, t) => { await p.getByRole('navigation').getByText(t, { exact: true }).click(); await p.clock.runFor(250); };
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));

console.log('1) محتوى الرئيسية');
let p = await open();
const home = p.locator('.minimal-home');
const ht = flat(await home.innerText());
check('تفتح على الرئيسية المبسّطة', await home.isVisible() && (await p.getByRole('navigation').locator('[aria-current="page"]').innerText()).includes('الرئيسية'));
check('اسم المنصة في الرأس', flat(await p.locator('header').innerText()).includes('تتبع مصاريف الراتب'));
check('دورة الراتب الحالية: 23 نوفمبر – 22 ديسمبر', ht.includes('دورة الراتب') && ht.includes('23 نوفمبر 2026') && ht.includes('22 ديسمبر 2026'), ht);
check('الرصيد الفعلي المتبقي بخط كبير: 13.567', flat(await p.locator('.home-balance').innerText()).includes('13.567') && parseFloat(await p.locator('.home-balance').evaluate((e) => getComputedStyle(e).fontSize)) >= 48);
check('زر تسجيل يدوي ووسيلة للتفاصيل', await p.locator('.home-manual').isVisible() && await p.locator('.home-details').isVisible());
check('لا بنود ولا مؤشرات تفصيلية على الرئيسية', (await p.locator('[id^="item-"]').count()) === 0 && (await p.locator('.spend-tile').count()) === 0 && (await p.locator('.balance-card').count()) === 0 && !ht.includes('المخصصات'));
const mb = await p.locator('.home-manual').boundingBox();
check('الزر مناسب للإبهام (ارتفاع ≥ 56px)', mb.height >= 56, String(mb.height));

console.log('2) الرصيد في الرئيسية = الرصيد في التفاصيل (المصدر نفسه)');
await p.locator('.home-details').click(); await p.clock.runFor(250);
const card = flat(await p.locator('.balance-card').innerText());
check('«التفاصيل المالية» تفتح البنود والمؤشرات كاملة', card.includes('13.567') && card.includes('791.899') && (await p.locator('[id^="item-"]').count()) >= 6 && await p.locator('.spend-tile').isVisible());
check('التنقل: الرئيسية · التفاصيل · تسجيل · التحليل · السجل · الأدوات', (await p.getByRole('navigation').getByRole('button').count()) === 6);

console.log('3) تسجيل يدوي من الرئيسية ثم العودة إليها بالرصيد المحدث');
await nav(p, 'الرئيسية');
const n0 = (await store(p)).months[0].transactions.length;
await p.locator('.home-manual').click(); await p.clock.runFor(300);
await p.selectOption('#f-cat', 'food'); await p.fill('#f-amount', '2');
const save = p.getByRole('dialog').getByRole('button', { name: /حفظ|تسجيل/ }).last();
await save.click(); await p.clock.runFor(400);
check('سُجّلت عملية واحدة', (await store(p)).months[0].transactions.length === n0 + 1);
check('بقي في الرئيسية والرصيد 11.567 فوراً', await home.isVisible() && flat(await p.locator('.home-balance').innerText()).includes('11.567'));

console.log('4) الرصيد السالب والتنبيهات');
const neg = novStore(); neg.months[0].salary = 700; // 13.567 − 63 = −49.433
p = await (async () => { await p.context().close(); return open({ data: neg }); })();
check('الرصيد السالب بالأحمر: −49.433', (await p.locator('.home-balance').getAttribute('data-negative')) === 'true' && flat(await p.locator('.home-balance').innerText()).includes('-49.433'));
check('لا بطاقات تنبيه على الرئيسية؛ الجرس يكفي', (await p.locator('.minimal-home [role="alert"], .minimal-home .crit-banner').count()) === 0 && await p.locator('.notif-bell').isVisible());

console.log('5) الآيفون: العرض والوضع الداكن');
for (const [w, scheme] of [[320, 'dark'], [375, 'light'], [430, 'light']]) {
  await p.context().close();
  p = await open({ width: w, scheme });
  const sw = await p.evaluate(() => document.documentElement.scrollWidth);
  const nb = await p.getByRole('navigation').getByRole('button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).every((r) => r.right <= window.innerWidth + 0.5 && r.left >= -0.5));
  check(`${w}px ${scheme}: بلا تمرير أفقي وكل أزرار التنقل ظاهرة`, sw <= w && nb, String(sw));
}

check('لا أخطاء في الوحدة', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
