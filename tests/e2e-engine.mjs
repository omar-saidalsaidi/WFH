// المحرك المالي بعد تعديل البنود في المتصفح: الدين والهدف يتبعان البند بعد دمجه، الروابط المعلّقة وإعادة الربط،
// التحليل السلوكي بدورة الراتب، فحص كل الدورات، التراجع، إعادة التحميل، وتطابق اللوحة والتقرير.
// بيانات معزولة (أكتوبر ونوفمبر 2026) وساعة افتراضية (16 ديسمبر 2026، ضمن دورة نوفمبر).
import { createRequire } from 'node:module';
import path from 'node:path';
import { novStore } from './fixtures/nov2026.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const URL = `file://${path.resolve('index.html')}`;

// الواجهة المبسّطة: البنود والمؤشرات التفصيلية انتقلت من «الرئيسية» إلى «التفاصيل» (دون تغيير محتواها)
const toDetails = async (p) => { const b = p.getByRole('navigation').getByText('التفاصيل', { exact: true }); if (await b.count()) { await b.click(); await p.waitForTimeout(30); } };
let failed = 0, passed = 0;
const check = (name, cond, extra = '') => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${extra}`); } };
const section = (t) => console.log(t);
const flat = (s) => s.replace(/\s+/g, ' ').replace(/,/g, '');

const seed = () => {
  const st = novStore();
  const nov = st.months[0];
  const oct = JSON.parse(JSON.stringify(nov));
  Object.assign(oct, { id: 'oct', period: '2026-10', label: 'راتب شهر أكتوبر 2026', incomes: [], transactions: [
    { id: 'o1', catId: 'debt', account: 'salary', amount: 100, date: '2026-10-24', note: '', created: Date.parse('2026-10-24T09:00:00+04:00') },
    { id: 'o2', catId: 'rent', account: 'salary', amount: 120, date: '2026-10-23', note: '', created: Date.parse('2026-10-23T09:00:00+04:00') },
    { id: 'o3', catId: 'food', account: 'applepay', amount: 70, date: '2026-10-28', note: '', created: Date.parse('2026-10-28T09:00:00+04:00') },
    { id: 'o4', catId: 'c_sav', account: 'salary', amount: 50, date: '2026-10-24', note: '', created: Date.parse('2026-10-24T09:00:00+04:00') },
  ] });
  st.months = [oct, nov];
  st.activeId = 'nov';
  st.debts = [{ id: 'd1', name: 'قرض السيارة', opening: 1000, asOf: '2026-10-01', installment: 100, dueDay: 24, linkedCatId: 'debt', payments: [] }];
  st.goals = [{ id: 'g1', name: 'السفر', target: 500, start: 0, deadline: null, linkedCatId: 'c_sav', contributions: [], createdAt: '2026-10-01' }];
  return st;
};

const b = await chromium.launch();
const errs = [];
const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, timezoneId: 'Asia/Muscat', offline: true });
await ctx.addInitScript((v) => { if (sessionStorage.getItem('seeded')) return; localStorage.clear(); localStorage.setItem('salary-tracker-omr-v4', v); localStorage.setItem('salary-tracker-omr-v3-open', JSON.stringify({ fixed: true, daily: true, temp: true, emergency: true })); sessionStorage.setItem('seeded', '1'); }, JSON.stringify(seed()));
const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => m.type() === 'error' && !/net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()));
await p.clock.install({ time: new Date('2026-12-16T12:00:00+04:00') });
await p.goto(URL); await p.clock.runFor(600);
await toDetails(p);

const store = () => p.evaluate(() => JSON.parse(localStorage.getItem('salary-tracker-omr-v4')));
const nav = async (t) => { await p.getByRole('navigation').getByText(t, { exact: true }).click(); await p.clock.runFor(250); };
const tool = async (name) => { await nav('الأدوات'); if (await p.getByRole('button', { name: 'رجوع للأدوات' }).count()) { await p.getByRole('button', { name: 'رجوع للأدوات' }).click(); await p.clock.runFor(150); } await p.getByRole('button', { name }).click(); await p.clock.runFor(400); };
const main = async () => flat(await p.locator('main').innerText());
const openItem = async (name) => { await nav('التفاصيل'); await p.getByRole('button', { name: `تعديل ${name}` }).first().click(); await p.clock.runFor(300); };
const tile = async (label) => {
  const esc = label.replace(/[()]/g, (c) => `\\${c}`);
  const t = await p.locator('article p.text-muted', { hasText: new RegExp(`^${esc}$`) }).first().locator('xpath=..').innerText();
  return flat(t).replace(label, '').replace('ر.ع', '').trim();
};
const report = async () => {
  await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).first().click(); await p.clock.runFor(400);
  const r = { paid: await tile('المصروفات والتحويلات (صافي)'), balance: await tile('الرصيد الفعلي المتاح للصرف'), planned: await tile('إجمالي المخصصات'), forecast: await tile('المتوقع نهاية الدورة إن صُرفت بقية المخصصات') };
  await p.keyboard.press('Escape'); await p.clock.runFor(200);
  return r;
};
const debtText = async () => { await tool(/الديون والالتزامات/); return main(); };
const goalText = async () => { await tool(/أهداف الادخار/); return main(); };

// ================= 1) الحالة الابتدائية =================
section('1) الحالة الابتدائية');
let d = await debtText();
check('الدين: 1000 − 100 (أكتوبر) − 100 (نوفمبر) = 800', /800(\.000)?/.test(d) && d.includes('مرتبط ببند «الدين»'), d.slice(0, 300));
let g = await goalText();
check('الهدف: 50 (أكتوبر) + 50 (نوفمبر) = 100', /100(\.000)?/.test(g), g.slice(0, 200));
const r0 = await report();

// ================= 2) التحليل السلوكي بدورة الراتب =================
section('2) التحليل السلوكي يوم 16 ديسمبر');
await tool(/تحليل سلوك الإنفاق/);
if (await p.getByRole('button', { name: /تحديث التحليل|حلّل|ابدأ التحليل/ }).count()) { await p.getByRole('button', { name: /تحديث التحليل|حلّل|ابدأ التحليل/ }).first().click(); await p.clock.runFor(800); }
let ins = await main();
check('دورة نوفمبر جارية (تنتهي 22 ديسمبر): الملخص مبني على أكتوبر', ins.includes('أكتوبر') && /لم ينتهِ|الحالي/.test(ins), ins.slice(0, 400));

// ================= 3) دمج بند الدين في الإيجار =================
section('3) دمج «الدين» في «الإيجار»');
await openItem('الدين');
await p.getByRole('button', { name: /دمج البند أو نقل جزء من مخصصه/ }).click(); await p.clock.runFor(200);
const note = await p.locator('#item-links-note').innerText().catch(() => '');
check('تنبيه قبل الدمج: البند مرتبط بالدين', note.includes('قرض السيارة'), note);
await p.selectOption('#merge-target', 'rent');
await p.getByRole('button', { name: 'دمج', exact: true }).click(); await p.clock.runFor(400);
let s = await store();
let nov = s.months.find((m) => m.id === 'nov');
const rent = nov.categories.find((c) => c.id === 'rent');
check('دُمج: البند الهدف يحمل سجل الدمج بتاريخ اليوم', !nov.categories.some((c) => c.id === 'debt') && rent.mergedFrom?.[0]?.id === 'debt' && rent.mergedFrom[0].at === '2026-12-16', JSON.stringify(rent.mergedFrom));
check('لا تكرار: عدد العمليات لم يتغير', nov.transactions.length === seed().months[1].transactions.length);
let r1 = await report();
check('الدمج لا يغيّر المصروفات ولا الرصيد ولا المخصصات', r1.paid === r0.paid && r1.balance === r0.balance && r1.planned === r0.planned, JSON.stringify([r0, r1]));
d = await debtText();
check('الدين ما زال 800: إيجار أكتوبر ونوفمبر (قبل الدمج) لم يُحتسب قسطاً', /800(\.000)?/.test(d) && !/(560|440)(\.000)?/.test(d), d.slice(0, 300));
check('الربط لم ينتقل إلى الإيجار: بطاقة الدين تنبّه إلى أن البند المرتبط محذوف', d.includes('البند المرتبط محذوف أو مؤرشف') && !d.includes('مرتبط ببند «الإيجار»'), d.slice(0, 300));
s = await store(); nov = s.months.find((m) => m.id === 'nov');
check('سداد نوفمبر المنقول مختوم بمعرّف الدين (debtId)', nov.transactions.find((t) => t.amount === 100 && t.date === '2026-11-24' && t.catId === 'rent')?.debtId === 'd1');

section('3ب) تسجيل سداد صريح على بند عام');
await nav('التفاصيل');
await p.getByRole('button', { name: 'تسجيل مصروف على الإيجار' }).first().click(); await p.clock.runFor(300);
check('حقل «ارتباط العملية» ظاهر وافتراضه «بلا ربط» لبند غير مخصص', (await p.locator('#f-link').inputValue()) === 'none');
await p.fill('#f-amount', '40');
await p.locator('#f-link').selectOption('d:d1');
await p.getByRole('button', { name: /^حفظ/ }).first().click(); await p.clock.runFor(400);
d = await debtText();
check('السداد الصريح 40 يُنقص الدين إلى 760 (اختيار المستخدم، لا الدمج)', /760(\.000)?/.test(d), d.slice(0, 300));
await nav('التفاصيل');
await p.getByRole('button', { name: 'تسجيل مصروف على الإيجار' }).first().click(); await p.clock.runFor(300);
await p.fill('#f-amount', '5');
await p.getByRole('button', { name: /^حفظ/ }).first().click(); await p.clock.runFor(400);
d = await debtText();
check('مصروف عادي على الإيجار بعد الدمج لا يُحتسب سداداً (الدين يبقى 760)', /760(\.000)?/.test(d), d.slice(0, 300));

// ================= 4) فحص كل الدورات =================
section('4) فحص سلامة كل الدورات');
await tool(/فحص سلامة البيانات/);
let all = flat(await p.locator('#health-all').innerText());
check('الفحص يكشف ربط الدين المعلّق بعد الدمج مع السبب والحل', all.includes('الدين «قرض السيارة» مرتبط ببند محذوف') && all.includes('السبب:') && all.includes('الحل المقترح:'), all.slice(0, 400));
check('الدورتان معروضتان', all.includes('أكتوبر') && all.includes('نوفمبر'));
check('لا أخطاء حسابية ولا اختلاف عن الحساب المرجعي', (await p.locator('#health-all [data-level="error"]').count()) === 0);

// ================= 5) أرشفة بند الادخار المرتبط بهدف: رابط معلّق ثم إعادة ربط =================
section('5) رابط معلّق وإعادة الربط');
await openItem('الادخار');
await p.getByRole('button', { name: 'حذف البند' }).click(); await p.clock.runFor(200);
await p.locator('#delete-item-panel input[value="archive"]').check();
await p.locator('#delete-item-panel').getByRole('button', { name: 'تنفيذ' }).click(); await p.clock.runFor(400);
g = await goalText();
check('الهدف يحتفظ بما سُجّل (100) بعد أرشفة البند', /100(\.000)?/.test(g), g.slice(0, 200));
await tool(/فحص سلامة البيانات/);
all = flat(await p.locator('#health-all').innerText());
check('الفحص يكشف «هدف الادخار «السفر»» مرتبطاً ببند مؤرشف', all.includes('هدف الادخار «السفر»') && all.includes('مؤرشف'), all.slice(0, 300));
await p.getByRole('button', { name: /الإشعارات|التنبيهات/ }).first().click(); await p.clock.runFor(300);
const curtain = flat(await p.locator('body').innerText());
check('تنبيه هادئ في مركز التنبيهات', curtain.includes('بيانات تحتاج مراجعة بعد تعديل البنود'), '');
await p.keyboard.press('Escape'); await p.clock.runFor(200);
if (await p.getByRole('button', { name: /الإشعارات|التنبيهات/ }).first().getAttribute('aria-expanded') === 'true') { await p.getByRole('button', { name: /الإشعارات|التنبيهات/ }).first().click(); await p.clock.runFor(200); }
await p.locator('#health-all [data-code="dangling"]', { hasText: 'هدف الادخار' }).locator('select').selectOption('c_emg');
await p.locator('#health-all [data-code="dangling"]', { hasText: 'هدف الادخار' }).getByRole('button', { name: 'ربط' }).click(); await p.clock.runFor(400);
s = await store();
check('أُعيد ربط الهدف بصندوق الطوارئ', s.goals[0].linkedCatId === 'c_emg');
all = flat(await p.locator('#health-all').innerText());
check('لم يعد هناك رابط معلّق', !all.includes('هدف الادخار «السفر»'), all.slice(0, 200));

// ================= 6) التراجع عن الدمج من سجل التدقيق =================
section('6) التراجع');
// أعد إظهار بند الادخار أولاً (التراجع بالترتيب: الأحدث أولاً)
const undoBtn = (label) => p.locator('#audit-log').getByRole('button', { name: new RegExp(`تراجع: ${label}`) });
await undoBtn('أرشفة').first().click(); await p.clock.runFor(300);
await undoBtn('دمج').first().click(); await p.clock.runFor(300);
s = await store(); nov = s.months.find((m) => m.id === 'nov');
check('التراجع عن الدمج مرفوض بعد تسجيل عمليات لاحقة (لا يمحو تعديلات أحدث)', !nov.categories.some((c) => c.id === 'debt'));
// احذف العمليتين اللاحقتين من السجل ثم تراجع عن حذفهما وعن الدمج بالترتيب
for (const amt of ['5', '40']) {
  await nav('السجل');
  const row = p.locator('li', { hasText: 'الإيجار' }).filter({ hasText: new RegExp(`\\b${amt}(\\.000)?\\b`) }).first();
  await row.getByRole('button', { name: /حذف/ }).first().click(); await p.clock.runFor(300);
  if (await p.getByRole('button', { name: /تأكيد/ }).count()) { await p.getByRole('button', { name: /تأكيد/ }).first().click(); await p.clock.runFor(300); }
}
await tool(/فحص سلامة البيانات/);
await undoBtn('دمج').first().click(); await p.clock.runFor(300);
s = await store(); nov = s.months.find((m) => m.id === 'nov');
check('بعد حذف العمليات اللاحقة: عاد البند المدموج وأُزيل سجل الدمج وختم الارتباط', nov.categories.some((c) => c.id === 'debt') && !(nov.categories.find((c) => c.id === 'rent').mergedFrom || []).length && !nov.transactions.some((t) => t.debtId), JSON.stringify(nov.transactions.filter((t) => t.catId === 'rent' || t.catId === 'debt')));
d = await debtText();
check('الدين بعد التراجع 800 ومرتبط ببند «الدين»', /800(\.000)?/.test(d) && d.includes('مرتبط ببند «الدين»'), d.slice(0, 200));
let r2 = await report();
check('المؤشرات بعد التراجع = قبل التعديلات', JSON.stringify(r2) === JSON.stringify(r0), JSON.stringify([r0, r2]));

// ================= 7) إعادة التحميل =================
section('7) إعادة التحميل');
await p.reload(); await p.clock.runFor(600);
const r3 = await report();
check('المؤشرات ثابتة بعد إعادة التحميل', JSON.stringify(r3) === JSON.stringify(r0), JSON.stringify(r3));
await tool(/فحص سلامة البيانات/);
const formulas = flat(await p.locator('#health-formulas').innerText());
check('قيم الفحص = التقرير', formulas.includes(r3.paid) && formulas.includes(r3.balance) && formulas.includes(r3.forecast));
check('لا تمرير أفقي', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

section('8) تفاصيل المتوقع وتطابق كل المؤشرات بين اللوحة والتقرير');
await p.getByRole('button', { name: 'تصدير / طباعة التقرير' }).first().click(); await p.clock.runFor(400);
await p.getByRole('button', { name: /المتوقع نهاية الدورة إن صُرفت بقية المخصصات: عرض تفاصيل الاحتساب/ }).click(); await p.clock.runFor(400);
const det = flat(await p.locator('#forecast-details').innerText());
check('الضغط على المؤشر يعرض المعادلة والبنود والمبالغ', det.includes('المتوقع = الرصيد الفعلي') && det.includes('لم يُصرف') && det.includes('المجموع'), det.slice(0, 300));
check('التفاصيل تبدأ من الرصيد وتنتهي بالمتوقع نفسه في التقرير', det.includes(r3.balance) && det.includes(r3.forecast));
const allTiles = await p.locator('article p.text-muted').evaluateAll((ps) => ps.map((x) => [x.textContent.trim(), x.nextElementSibling?.textContent.replace(/ر\.ع/, '').replace(/,/g, '').trim()]));
await p.keyboard.press('Escape'); await p.clock.runFor(200);
await tool(/فحص سلامة البيانات/);
const hv = await p.locator('#health-formulas > div').evaluateAll((ds) => ds.map((d) => [d.querySelector('b')?.textContent.trim(), d.querySelector('dd')?.textContent.replace(/,/g, '').trim()]));
const H = Object.fromEntries(hv), T = Object.fromEntries(allTiles);
const pairs = [['إجمالي الدخل', 'إجمالي الدخل'], ['إجمالي الأموال المتاحة', 'إجمالي الأموال المتاحة'], ['إجمالي المخصصات', 'إجمالي المخصصات'], ['صافي المصروفات والتحويلات', 'المصروفات والتحويلات (صافي)'], ['الرصيد الفعلي المتاح للصرف', 'الرصيد الفعلي المتاح للصرف'], ['المتبقي بعد المخصصات', 'المتبقي بعد المخصصات'], ['صافي المتبقي من المخصصات', 'صافي المتبقي من المخصصات'], ['المتوقع نهاية الدورة', 'المتوقع نهاية الدورة إن صُرفت بقية المخصصات'], ['الادخار والطوارئ', 'إجمالي المدخر والمحتجز'], ['المصروفات الاستهلاكية', 'المصروفات الفعلية باستثناء الادخار والطوارئ']];
const diff = pairs.filter(([h, t]) => !H[h] || !T[t] || Number(H[h]) !== Number(T[t].replace('−', '-')));
check(`${pairs.length} مؤشراً متطابقة بين لوحة الفحص والتقرير (مصدر PDF)`, diff.length === 0, JSON.stringify(diff.map(([h, t]) => [h, H[h], T[t]])));
const bal = await (async () => { await nav('التفاصيل'); return flat(await p.locator('.balance-card').innerText()); })();
check('بطاقة الرصيد في اللوحة = التقرير', bal.includes(r3.balance.replace('−', '-')) || bal.includes(r3.balance), bal.slice(0, 200));

await ctx.close();
check('لا أخطاء في وحدة التحكم', errs.length === 0, errs.join(' | '));
await b.close();
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
