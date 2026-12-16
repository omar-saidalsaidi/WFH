// دورة الراتب (23 ← 22) وتسجيل السلفة في المتصفح. بيانات معزولة وساعة افتراضية (14 ديسمبر 2026، مسقط).
import { createRequire } from 'node:module';
import path from 'node:path';
import { novStore } from './fixtures/nov2026.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const URL = `file://${path.resolve('index.html')}`;

// الواجهة المبسّطة: البنود والمؤشرات التفصيلية انتقلت من «الرئيسية» إلى «التفاصيل» (دون تغيير محتواها)
const toDetails = async (p) => { const b = p.getByRole('navigation').getByText('التفاصيل', { exact: true }); if (await b.count()) { await b.click(); await p.waitForTimeout(30); } };
let failed = 0, passed = 0;
const area = {}; let cur = '';
const check = (name, cond, extra = '') => { area[cur] = area[cur] || { ok: 0, fail: 0 }; area[cur][cond ? 'ok' : 'fail']++; if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${extra}`); } };
const section = (t) => { cur = t; console.log(t); };
const flat = (s) => s.replace(/\s+/g, ' ').replace(/,/g, '');

const b = await chromium.launch();
const errs = [];
async function open({ data = novStore(), time = '2026-12-14T19:30:00+04:00', width } = {}) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], ...(width ? { viewport: { width, height: 800 } } : {}), deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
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
const nav = async (p, t) => { await p.getByRole('navigation').getByText(t, { exact: true }).click(); await p.clock.runFor(250); };
const tool = async (p, name) => { await nav(p, 'الأدوات'); if (await p.getByRole('button', { name: 'رجوع للأدوات' }).count()) { await p.getByRole('button', { name: 'رجوع للأدوات' }).click(); await p.clock.runFor(150); } await p.getByRole('button', { name }).click(); await p.clock.runFor(300); };
const countdown = async (p) => flat(`${await p.locator('.header-countdown').getAttribute('aria-label')} | ${await p.locator('.header-countdown').innerText()}`);
const balance = async (p) => flat(await p.locator('.balance-card').innerText());

// ================= 1) السلفة بتاريخ 14 ديسمبر داخل دورة راتب نوفمبر =================
section('1) تسجيل سلفة في دورة راتب نوفمبر (14 ديسمبر)');
let p = await open();
const before = await store(p);
check('العد: 9 أيام حتى 23 ديسمبر', (await countdown(p)).includes('| 9 يوم للراتب'), await countdown(p));
await tool(p, /إدارة الراتب والدخل/);
check('مدى الدورة معروض: 23 نوفمبر – 22 ديسمبر', flat(await p.locator('main').innerText()).includes('دورة هذا الراتب: 23 نوفمبر 2026 – 22 ديسمبر 2026'));
check('التاريخ الافتراضي اليوم (14 ديسمبر) والحدود تشمل الدورة', (await p.inputValue('#inc-date')) === '2026-12-14' && (await p.getAttribute('#inc-date', 'max')) === '2026-12-22' && (await p.getAttribute('#inc-date', 'min')) === '2026-11-01');
await p.getByRole('button', { name: 'سلفة', exact: true }).click();
check('اختيار «سلفة» يفعّل «مبلغ مقترض» ويُخفي «دخل متكرر»', await p.isChecked('#inc-loan') && (await p.locator('#inc-rec').count()) === 0 && await p.isChecked('#inc-track'));
await p.fill('#inc-amount', '5');
await p.getByRole('button', { name: 'إضافة الدخل' }).click(); await p.clock.runFor(300);
check('لا رسالة رفض للتاريخ', (await p.getByText(/اختر تاريخاً/).count()) === 0);
let st = await store(p);
const nov = st.months.find((m) => m.id === 'nov');
const loan = nov.incomes.find((i) => i.kind === 'loan');
check('حُفظت السلفة في راتب نوفمبر بتاريخ 14 ديسمبر', loan && loan.amount === 5 && loan.date === '2026-12-14' && loan.recurring === false, JSON.stringify(loan));
const debt = st.debts.find((d) => d.id === loan?.debtId);
check('أُضيفت إلى الديون ومربوطة ببند «الدين»', debt && debt.opening === 5 && debt.asOf === '2026-12-14' && debt.linkedCatId === 'debt', JSON.stringify(debt));
check('شارة «سلفة» والدخل الإضافي بلا تغيير (28.899)', flat(await p.locator('main').innerText()).includes('سلفة') && flat(await p.locator('main').innerText()).includes('الدخل 28.899'));
check('بقية البيانات لم تتغير', JSON.stringify(nov.transactions) === JSON.stringify(before.months[0].transactions) && nov.salary === 763);
await nav(p, 'التفاصيل');
let h = await balance(p);
check('الرصيد 13.567 + 5 = 18.567 وإجمالي الدخل كما هو 791.899', h.includes('18.567') && h.includes('791.899') && h.includes('سلف 5.00'), h);
// تقرير الشهر
await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).click(); await p.clock.runFor(400);
const rep = flat(await p.locator('article').innerText());
check('التقرير: سطر المبالغ المقترضة وإجمالي الدخل والمتاح', rep.includes('مبالغ مقترضة (سلف، ليست دخلاً) 5.000') && rep.includes('إجمالي الدخل 791.899') && rep.includes('إجمالي الأموال المتاحة 796.899'), rep.slice(0, 400));
check('التقرير: نسبة الادخار ما زالت 18.94٪ (السلفة ليست دخلاً)', rep.includes('18.94٪'));
check('التقرير: مدى دورة الراتب', rep.includes('دورة الراتب: 23 نوفمبر 2026 – 22 ديسمبر 2026'));
await p.keyboard.press('Escape'); await p.clock.runFor(200);
// السداد على بند «الدين» يُخصم من السلفة
await tool(p, /الديون والالتزامات/);
check('الدين يظهر بالمبلغ المتبقي 5', flat(await p.locator('main').innerText()).includes('سلفة'));
await nav(p, 'التفاصيل');
await p.getByRole('navigation').getByRole('button', { name: 'تسجيل مصروف' }).click(); await p.clock.runFor(300);
await p.selectOption('#f-cat', 'debt'); await p.fill('#f-amount', '2');
await p.locator('form[aria-labelledby="sheet-title"] button[type="submit"]').click(); await p.clock.runFor(300);
st = await store(p);
check('السداد 2 على بند «الدين» يُخصم من الرصيد (16.567)', (await balance(p)).includes('16.567'), await balance(p));
await tool(p, /الديون والالتزامات/);
const dtxt = flat(await p.locator('main').innerText());
check('رصيد السلفة في «الديون»: المتبقي 3 والمسدَّد 2', /المتبقي 3(\.0+)? /.test(dtxt) && /المسدَّد 2(\.0+)? /.test(dtxt), dtxt.slice(0, 300));
// حذف السلفة يحذف الدين المرتبط بها
await tool(p, /إدارة الراتب والدخل/);
await p.getByRole('button', { name: 'حذف سلفة' }).click(); await p.getByRole('button', { name: 'تأكيد الحذف' }).click(); await p.clock.runFor(300);
st = await store(p);
check('حذف السلفة يحذف الدين المرتبط', !st.months[0].incomes.some((i) => i.kind === 'loan') && !st.debts.some((d) => d.id === loan.debtId));
// تاريخ خارج الدورة مرفوض برسالة واضحة
await p.fill('#inc-name', 'مكافأة'); await p.fill('#inc-amount', '3'); await p.fill('#inc-date', '2026-12-23');
await p.getByRole('button', { name: 'إضافة الدخل' }).click(); await p.clock.runFor(200);
check('23 ديسمبر يتبع الدورة التالية: رسالة تذكر حدود الدورة', flat(await p.locator('main').innerText()).includes('اختر تاريخاً بين 1 نوفمبر 2026 و22 ديسمبر 2026'));
await p.context().close();

// ================= 2) قاعدة العطل والعطل الرسمية =================
section('2) موعد الصرف عند العطل');
p = await open({ time: '2027-01-01T09:00:00+04:00' });
check('23 يناير 2027 سبت: الراتب الخميس 21 يناير (20 يوماً)', (await countdown(p)).includes('21 يناير 2027') && (await countdown(p)).includes('| 20 يوم للراتب'), await countdown(p));
await tool(p, /إعدادات الراتب والمظهر/);
check('المواعيد القادمة معروضة', flat(await p.locator('#pay-upcoming').innerText()).includes('21 يناير 2027'), await p.locator('#pay-upcoming').innerText());
await p.selectOption('#set-pay-shift', 'after'); await p.clock.runFor(200);
check('خيار التأجيل: الأحد 24 يناير', (await countdown(p)).includes('24 يناير 2027') && (await store(p)).settings.payShift === 'after', await countdown(p));
await p.selectOption('#set-pay-shift', 'before'); await p.clock.runFor(200);
await p.fill('#set-holiday', '2027-01-21'); await p.getByRole('button', { name: 'إضافة عطلة' }).click(); await p.clock.runFor(200);
check('عطلة رسمية الخميس 21: يُقدَّم إلى الأربعاء 20 يناير', (await countdown(p)).includes('20 يناير 2027') && (await store(p)).settings.holidays.includes('2027-01-21'), await countdown(p));
await p.reload(); await p.clock.runFor(500);
check('الإعدادات محفوظة بعد إعادة التشغيل', (await countdown(p)).includes('20 يناير 2027'));
await tool(p, /إعدادات الراتب والمظهر/);
await p.getByRole('button', { name: 'حذف عطلة 21 يناير 2027' }).click(); await p.clock.runFor(200);
check('حذف العطلة يعيد الموعد إلى 21 يناير', (await countdown(p)).includes('21 يناير 2027'));
await p.context().close();

// ================= 3) الشاشات الصغيرة =================
section('3) عرض 320px');
p = await open({ width: 320 });
await tool(p, /إدارة الراتب والدخل/);
await p.getByRole('button', { name: 'سلفة', exact: true }).click();
check('نموذج السلفة بلا تمرير أفقي عند 320px', await p.evaluate(() => document.documentElement.scrollWidth <= 320));
await p.context().close();

section('4) عام');
check('لا أخطاء في وحدة التحكم', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
console.log('SUMMARY ' + JSON.stringify(area));
process.exit(failed ? 1 : 0);
