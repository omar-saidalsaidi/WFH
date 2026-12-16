// مراجعة الحسابات (ديسمبر 2026) في المتصفح: تطابق اللوحة والتقرير (مصدر PDF) وملف Excel لبيانات راتب نوفمبر 2026،
// وتسجيل السحب والتحويل الداخلي والاسترجاع، وسلامة البيانات التاريخية. بيانات معزولة وساعة افتراضية.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { novStore, novMonth, EXPECTED } from './fixtures/nov2026.mjs';
import { monthSummary, cycleOpts } from '../src/finance.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const XLSX = require('xlsx');
const OUT = process.env.OUT || path.resolve('tests/.out');
mkdirSync(OUT, { recursive: true });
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
async function open(data = novStore(), scheme = 'light') {
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, colorScheme: scheme, timezoneId: 'Asia/Muscat', offline: true, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
  await p.clock.install({ time: new Date('2026-12-11T10:00:00+04:00') });
  await p.goto(URL);
  await p.evaluate((v) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', JSON.stringify(v)); }, data);
  await p.reload(); await p.clock.runFor(600);
  await toDetails(p);
  return p;
}
const store = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));
const nav = async (p, t) => { await p.getByRole('navigation').getByText(t, { exact: true }).click(); await p.clock.runFor(250); };
const tile = async (p, label) => {
  const esc = label.replace(/[()]/g, (c) => `\\${c}`);
  const t = await p.locator('article p.text-muted', { hasText: new RegExp(`^${esc}$`) }).first().locator('xpath=..').innerText();
  return flat(t).replace(label, '').replace('ر.ع', '').trim();
};
const openReport = async (p) => { await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).click(); await p.clock.runFor(400); };
const closeReport = async (p) => { await p.keyboard.press('Escape'); await p.clock.runFor(200); };
const pay = async (p, { type, cat, amount, from, to }) => {
  await p.getByRole('navigation').getByRole('button', { name: 'تسجيل مصروف' }).click(); await p.clock.runFor(300);
  if (type) await p.selectOption('#f-type', type);
  if (cat) await p.selectOption('#f-cat', cat);
  if (from) { await p.selectOption('#f-from', from); await p.selectOption('#f-to', to); }
  await p.fill('#f-amount', String(amount));
  await p.locator('form[aria-labelledby="sheet-title"] button[type="submit"]').click(); await p.clock.runFor(300);
};
const home = async (p) => flat(await p.locator('.balance-card').innerText());

// ================= 1) القيم المرجعية =================
section('1) راتب نوفمبر 2026: اللوحة = التقرير (PDF) = Excel');
let p = await open();
const seeded = novStore();
const h = await home(p);
check('اللوحة: الرصيد الفعلي المتاح 13.567', h.includes('13.567'), h);
check('اللوحة: المتبقي بعد المخصصات −89.101 (لا −118.913)', h.includes('-89.101') && !h.includes('118.913'), h);
check('اللوحة: إجمالي الدخل 791.899 والمصروف 778.332', h.includes('791.899') && h.includes('778.332'));
await openReport(p);
const R = {};
for (const [k, label] of [['totalIncome', 'إجمالي الدخل'], ['available', 'إجمالي الأموال المتاحة'], ['planned', 'إجمالي المخصصات'], ['paid', 'المصروفات والتحويلات (صافي)'],
  ['balance', 'الرصيد الفعلي المتاح للصرف'], ['afterAllocations', 'المتبقي بعد المخصصات'], ['allocRemaining', 'صافي المتبقي من المخصصات'], ['coverage', 'نسبة تغطية المخصصات'],
  ['saving', 'الادخار الفعلي'], ['emergency', 'صندوق الطوارئ'], ['held', 'إجمالي المدخر والمحتجز'], ['savingRate', 'نسبة الادخار الشاملة من الدخل'], ['consumption', 'المصروفات الفعلية باستثناء الادخار والطوارئ']]) {
  R[k] = await tile(p, label);
}
const want = { totalIncome: '791.899', available: '791.899', planned: '881.000', paid: '778.332', balance: '13.567', afterAllocations: '-89.101', allocRemaining: '102.668', coverage: '89.89٪', saving: '50.000', emergency: '100.000', held: '150.000', savingRate: '18.94٪', consumption: '628.332' };
for (const [k, v] of Object.entries(want)) check(`التقرير: ${k} = ${v}`, R[k] === v, `(${R[k]})`);
// توقّع نهاية الدورة = الرصيد 13.567 − ما لم يُصرف من مخصص كل بند (ووتيرة الصرف اليومية بأيام دورة الراتب). ليس «المتبقي بعد المخصصات»
const fc = monthSummary(novMonth(), '2026-12-11', cycleOpts(novStore(), novMonth(), '2026-12-11')).forecast.toFixed(3);
check(`توقع نهاية الدورة من الوحدة نفسها (${fc})، و−118.913 لا يظهر كمتبقٍ بعد المخصصات`, (await tile(p, 'المتوقع نهاية الدورة إن صُرفت بقية المخصصات')) === fc && (await tile(p, 'المتبقي بعد المخصصات')) === '-89.101', `(${await tile(p, 'المتوقع نهاية الدورة إن صُرفت بقية المخصصات')})`);
// Excel من الملخص نفسه
const dl = p.waitForEvent('download', { timeout: 60000 });
await p.getByRole('button', { name: 'Excel' }).click(); await p.clock.runFor(2500);
const file = await dl;
const xp = path.join(OUT, 'audit-nov2026.xlsx'); await file.saveAs(xp);
const wb = XLSX.read(readFileSync(xp));
const rows = Object.fromEntries(XLSX.utils.sheet_to_json(wb.Sheets['الملخص'], { header: 1 }).filter((r) => r.length >= 2).map((r) => [r[0], r[1]]));
check('Excel: المتبقي بعد المخصصات −89.101', rows['المتبقي بعد المخصصات (المتاح − المخصصات)'] === EXPECTED.afterAllocations);
check('Excel: الرصيد 13.567 والمتبقي من المخصصات 102.668', rows['الرصيد الفعلي المتاح للصرف'] === EXPECTED.balance && rows['صافي المتبقي من المخصصات'] === EXPECTED.allocRemaining);
check('Excel: الادخار 50 والطوارئ 100 والمحتجز 150 و18.94٪', rows['الادخار الفعلي'] === 50 && rows['صندوق الطوارئ'] === 100 && rows['إجمالي المدخر والمحتجز'] === 150 && rows['نسبة الادخار الشاملة من الدخل ٪'] === 18.94);
check('Excel: الاستهلاك 628.332 والتغطية 89.89٪', rows['المصروفات الفعلية باستثناء الادخار والطوارئ'] === EXPECTED.consumption && rows['نسبة تغطية المخصصات ٪'] === 89.89);
const txs = XLSX.utils.sheet_to_json(wb.Sheets['العمليات'], { header: 1 });
check('Excel: عمود نوع العملية', txs[0].includes('النوع') && txs.length === 1 + seeded.months[0].transactions.length);
await closeReport(p);
// سلامة البيانات التاريخية: فتح التطبيق وعرض التقارير لا يغيّر أي مبلغ أو عملية
const after = await store(p);
check('البيانات التاريخية لم تتغير (الأشهر والعمليات والمخصصات حرفياً)', JSON.stringify(after.months) === JSON.stringify(seeded.months));
// إدارة الادخار في الأدوات
await nav(p, 'الأدوات'); await p.getByRole('button', { name: /إدارة الادخار/ }).click(); await p.clock.runFor(300);
const sv = flat(await p.locator('.savings-card').innerText());
check('إدارة الادخار: الادخار 50، الطوارئ 100، المحتجز 150، 18.94٪', sv.includes('الادخار الفعلي 50') && sv.includes('صندوق الطوارئ 100') && sv.includes('إجمالي المدخر والمحتجز 150') && sv.includes('18.94٪'), sv);
check('بندا الادخار والطوارئ مصنفان', (await p.getByText('ادخار · الالتزامات الثابتة').count()) === 1 && (await p.getByText('صندوق طوارئ · الالتزامات الثابتة').count()) === 1);
// التنبيهات الذكية
await nav(p, 'التفاصيل');
await p.locator('.notif-bell').click(); await p.clock.runFor(200);
const nt = flat(await p.getByRole('dialog', { name: 'التنبيهات' }).innerText());
check('تنبيه: عجز في الميزانية المخططة (89.101، 89.89٪)', nt.includes('عجز في الميزانية المخططة') && nt.includes('89.101') && nt.includes('89.89٪'), nt);
check('لا تنبيه عدم تطابق، ولا تكرار في البيانات المرجعية', !nt.includes('عدم تطابق') && !nt.includes('عملية مكررة'));
await p.locator('.notif-bell').click(); await p.clock.runFor(150);
// نوع البند في نافذة التعديل
await p.getByRole('button', { name: /^الالتزامات الثابتة/ }).first().click(); await p.clock.runFor(200);
await p.getByRole('button', { name: 'تعديل الادخار' }).click(); await p.clock.runFor(200);
check('نافذة البند: «نوع البند المالي» = ادخار', (await p.inputValue('#i-fund')) === 'saving');
await p.keyboard.press('Escape'); await p.clock.runFor(200);
await p.context().close();

// ================= 2) أنواع العمليات =================
section('2) السحب والتحويل الداخلي والاسترجاع والحذف');
p = await open();
await pay(p, { type: 'withdrawal', cat: 'c_emg', amount: 30 });
check('السحب من صندوق الطوارئ 30: الرصيد 43.567', (await home(p)).includes('43.567'));
await pay(p, { type: 'transfer', from: 'salary', to: 'applepay', amount: 200 });
check('تحويل داخلي 200: الرصيد لم يتغير (43.567)', (await home(p)).includes('43.567'));
await pay(p, { type: 'refund', cat: 'food', amount: 4.5 });
check('استرجاع 4.5 على الأكل: الرصيد 48.067', (await home(p)).includes('48.067'));
await openReport(p);
check('التقرير: الطوارئ 70 والمحتجز 120 والاستهلاك 623.832', (await tile(p, 'صندوق الطوارئ')) === '70.000' && (await tile(p, 'إجمالي المدخر والمحتجز')) === '120.000' && (await tile(p, 'المصروفات الفعلية باستثناء الادخار والطوارئ')) === '623.832');
check('التقرير: الرصيد يطابق اللوحة (48.067)', (await tile(p, 'الرصيد الفعلي المتاح للصرف')) === '48.067');
await closeReport(p);
await nav(p, 'السجل');
const log = flat(await p.locator('main').innerText());
check('السجل: نوع كل عملية ظاهر، والتحويل لا يؤثر على الرصيد', log.includes('تحويل: حساب الراتب ← Apple Pay') && log.includes('لا يؤثر على الرصيد') && log.includes('سحب من ادخار أو طوارئ') && log.includes('استرجاع'));
check('السجل: الصافي المعروض = 778.332 − 30 − 4.5 = 743.832', log.includes('-743.832'), log.slice(0, 300));
const s1 = await store(p);
check('العمليات الجديدة محفوظة بنوعها، والقديمة بلا تغيير', s1.months[0].transactions.slice(0, seeded.months[0].transactions.length).every((t, i) => JSON.stringify(t) === JSON.stringify(seeded.months[0].transactions[i])) && s1.months[0].transactions.slice(-3).map((t) => t.type).join() === 'withdrawal,transfer,refund');
// حذف السحب
const wrow = p.locator('main li', { hasText: 'سحب من ادخار أو طوارئ' });
await wrow.getByRole('button', { name: 'حذف العملية' }).click();
await wrow.getByRole('button', { name: 'تأكيد' }).click(); await p.clock.runFor(200);
await nav(p, 'التفاصيل');
const left = (await store(p)).months[0].transactions;
check('حذف السحب يعيد الحساب فوراً (48.067 − 30 = 18.067)', !left.some((t) => t.type === 'withdrawal') && left.length === seeded.months[0].transactions.length + 2 && (await home(p)).includes('18.067'));
// خطأ: سحب من بند استهلاكي غير ممكن
await p.getByRole('navigation').getByRole('button', { name: 'تسجيل مصروف' }).click(); await p.clock.runFor(300);
await p.selectOption('#f-type', 'withdrawal');
const wopts = await p.locator('#f-cat option').allInnerTexts();
check('السحب يقتصر على بنود الادخار والطوارئ', wopts.includes('الادخار') && wopts.includes('صندوق الطوارئ') && !wopts.includes('أكل'), wopts.join('|'));
await p.keyboard.press('Escape'); await p.clock.runFor(200);
await p.context().close();

// ================= 3) الدورة والإعدادات =================
section('3) دورة الراتب الممتدة وحد السيولة');
p = await open();
await nav(p, 'الأدوات'); await p.getByRole('button', { name: /إعدادات الراتب والمظهر/ }).click(); await p.clock.runFor(300);
await p.fill('#set-safe-balance', '50'); await p.locator('#set-safe-balance').locator('xpath=../..').getByRole('button', { name: 'حفظ' }).click(); await p.clock.runFor(300);
await nav(p, 'التفاصيل');
await p.locator('.notif-bell').click(); await p.clock.runFor(200);
check('حد السيولة الآمنة 50: تنبيه لأن الرصيد 13.567', flat(await p.getByRole('dialog', { name: 'التنبيهات' }).innerText()).includes('الرصيد أقل من حد السيولة الآمنة'));
check('حد السيولة محفوظ', (await store(p)).settings.safeBalance === 50);
await p.context().close();

section('4) عام');
check('لا أخطاء في وحدة التحكم', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
console.log('SUMMARY ' + JSON.stringify(area));
process.exit(failed ? 1 : 0);
