// محلل محلي للعبارات المالية المنطوقة أو المكتوبة (العربية واللهجة العمانية) — دالة صافية بلا شبكة.
// المخرجات اقتراح فقط: لا يُحفظ شيء إلا بعد مراجعة المستخدم وتأكيده في نافذة المراجعة.
//
// المبالغ بالبيسة الصحيحة (1 ر.ع = 1000 بيسة) لتجنب أخطاء الفاصلة العائمة.
// البنود تُقرأ من بيانات المستخدم وقت التحليل (بأسمائها الحالية)؛ لا توجد قائمة بنود ثابتة.
// المرادفات أدناه معرفة لغوية عامة (مثل: «عبّيت» = تعبئة وقود) تُطابَق على أسماء البنود الموجودة فعلاً.

// ---------- التطبيع ----------
const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
export function normalize(s) {
  return String(s || '')
    .replace(/[٠-٩۰-۹]/g, (d) => AR_DIGITS[d])
    .replace(/[٫]/g, '.').replace(/[،,؛;]/g, ' ')
    .replace(/[ً-ٰٟـ]/g, '') // تشكيل وتطويل
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/(\d)\s*\.\s*(\d)/g, '$1.$2')
    .replace(/ر\s*\.\s*ع\.?/g, ' ريال ').replace(/\bOMR\b/gi, ' ريال ')
    .replace(/[^؀-ۿ0-9.a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}
const stripAl = (w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w);
// إزالة حروف الجر والعطف الملتصقة: «للأطفال» ← «اطفال»، «بالبنزين» ← «بنزين»، «والعشاء» ← «عشاء»
export function stem(w) {
  let x = w;
  if (x.length > 4 && x.startsWith('لل')) x = x.slice(2);
  else if (x.length > 4 && /^[وبفلك]ال/.test(x)) x = x.slice(3);
  else if (x.length > 3 && x.startsWith('ال')) x = x.slice(2);
  else if (x.length > 3 && /^[وبل]/.test(x) && !NUM_WORD(x)) x = x.slice(1);
  return x;
}

// ---------- الأرقام المنطوقة ----------
const UNITS = {
  صفر: 0, واحد: 1, واحده: 1, وحده: 1, اثنين: 2, اثنان: 2, ثنين: 2, اتنين: 2, اثنتين: 2, ثلاث: 3, ثلاثه: 3, تلات: 3, تلاته: 3, ثلات: 3, ثلاته: 3,
  اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7, ثمان: 8, ثمانيه: 8, ثماني: 8, ثمن: 8, ثمنيه: 8, تمن: 8, تمنيه: 8, تسع: 9, تسعه: 9,
  عشر: 10, عشره: 10,
  احدعش: 11, احدعشر: 11, حدعش: 11, احداعش: 11, اثنعش: 12, ثنعش: 12, اطنعش: 12, اثناعشر: 12, اثنعشر: 12,
  ثلاثطعش: 13, ثلطعش: 13, تلطعش: 13, ثلثطعش: 13, اربعطعش: 14, ربعطعش: 14, خمسطعش: 15, خمستعش: 15, ستطعش: 16, سطعش: 16, سبعطعش: 17, سبعتعش: 17,
  ثمنطعش: 18, ثمانطعش: 18, تمنطعش: 18, ثمانتعش: 18, تسعطعش: 19, تسعتعش: 19,
  عشرين: 20, عشرون: 20, ثلاثين: 30, ثلاثون: 30, تلاتين: 30, ثلثين: 30, اربعين: 40, اربعون: 40, خمسين: 50, خمسون: 50, ستين: 60, ستون: 60,
  سبعين: 70, سبعون: 70, ثمانين: 80, ثمانون: 80, تمانين: 80, ثمنين: 80, تسعين: 90, تسعون: 90,
};
const HUNDRED = new Set(['ميه', 'مايه', 'مئه', 'ميت', 'مية', 'مائه', 'مييه']);
const HUNDREDS = { ميتين: 200, مئتين: 200, مايتين: 200, ميتان: 200, مئتان: 200 };
const THOUSAND = new Set(['الف', 'الاف', 'الوف', 'تلاف']);
const THOUSANDS = { الفين: 2000, الفان: 2000 };
// «ستمية» «خمسميه» «ثلثمية»: مضاعف ملتصق بالمئة
function glued(w) {
  const m = w.match(/^(.+?)(ميه|مايه|مئه|مائه|ميت|مييه)$/);
  if (!m) return null;
  const p = m[1] === 'ثلث' ? 3 : m[1] === 'ثمن' || m[1] === 'تمن' ? 8 : UNITS[m[1]] ?? UNITS[`${m[1]}ه`];
  return p && p < 10 ? p * 100 : null;
}
// ثلاثة عشر، اربعة عشر ... (منفصلة)
function NUM_WORD(w) {
  return w in UNITS || HUNDRED.has(w) || w in HUNDREDS || THOUSAND.has(w) || w in THOUSANDS || glued(w) != null || /^\d+(\.\d+)?$/.test(w);
}
const FRACTION = { نص: 0.5, نصف: 0.5, ربع: 0.25, ثلث: 1 / 3 };
const RIAL = /^(ريال|ريالات|ريل|ريالا|رع|omr)$/;
const RIAL2 = /^(ريالين|ريالان)$/;
const BAISA = /^(بيسه|بيسات|بيزه|بيز|بيسا|بيس)$/;

// يحوّل الكلمات إلى رموز: عدد، وحدة، كسر، أو كلمة عادية
function tokens(text) {
  const out = [];
  const words = text.split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    let and = false;
    if (w.length > 1 && w.startsWith('و') && !(w in UNITS) && !RIAL.test(w)) {
      const rest = w.slice(1);
      if (NUM_WORD(rest) || rest in FRACTION || RIAL.test(rest) || BAISA.test(rest) || RIAL2.test(rest)) { w = rest; and = true; }
    }
    // «بخمسة» «لعشرين» «بـ7»: حرف جر ملتصق بالعدد
    if (!and && w.length > 2 && /^[بل]/.test(w) && !BAISA.test(w)) {
      const rest = w.slice(1);
      if (NUM_WORD(rest) || RIAL2.test(rest) || RIAL.test(rest)) w = rest;
    }
    const next = words[i + 1];
    // «ثلاثة عشر» = 13
    if ((w in UNITS) && UNITS[w] < 10 && (next === 'عشر' || next === 'عشره')) { out.push({ t: 'num', v: UNITS[w] + 10, and, i }); i++; continue; }
    if (/^\d+(\.\d+)?$/.test(w)) out.push({ t: 'num', v: Number(w), and, raw: w, i });
    else if (w in UNITS) out.push({ t: 'num', v: UNITS[w], and, i });
    else if (w in HUNDREDS) out.push({ t: 'num', v: HUNDREDS[w], and, i });
    else if (glued(w) != null) out.push({ t: 'num', v: glued(w), and, i });
    else if (HUNDRED.has(w)) out.push({ t: 'mul', v: 100, and, i });
    else if (w in THOUSANDS) out.push({ t: 'num', v: THOUSANDS[w], and, i });
    else if (THOUSAND.has(w)) out.push({ t: 'mul', v: 1000, and, i });
    else if (RIAL2.test(w)) out.push({ t: 'rial2', and, i });
    else if (RIAL.test(w)) out.push({ t: 'rial', and, i });
    else if (BAISA.test(w)) out.push({ t: 'baisa', and, i });
    else if (w in FRACTION) out.push({ t: 'frac', v: FRACTION[w], and, i });
    else out.push({ t: 'word', w, i });
  }
  return out;
}

// يجمع رموز الأعداد المتتالية (مع «و») في عدد واحد: «ستمية وثمانطعش» = 618، «خمس مية» = 500، «ثلاث آلاف وخمسمية» = 3500
function readNumber(tk, k) {
  let total = 0, cur = 0, used = 0, j = k, any = false;
  while (j < tk.length) {
    const x = tk[j];
    if (any && x.t !== 'mul' && !x.and && x.t === 'num') break; // عددان منفصلان دون «و»
    if (x.t === 'num') { cur += x.v; any = true; }
    else if (x.t === 'mul' && (any || x.v === 100 || x.v === 1000)) {
      if (x.v === 1000) { total += (cur || 1) * 1000; cur = 0; } else { cur = (cur || 1) * 100; }
      any = true;
    } else break;
    j++; used++;
  }
  return any ? { v: total + cur, end: j, used } : null;
}

// يستخرج كل المبالغ المحتملة بوحداتها. النتيجة: [{ baisa, unit: 'rial' | 'baisa' | null, start, end }]
export function amounts(text) {
  const tk = tokens(text);
  const out = [];
  for (let k = 0; k < tk.length; k++) {
    const x = tk[k];
    // «ريال ونص» / «ريال» وحده = 1 ريال؛ «ريالين» = 2؛ «نص ريال» = 0.5
    // «ر.ع 3»: الوحدة قبل العدد
    if (x.t === 'rial' && (k === 0 || !['num', 'mul', 'frac'].includes(tk[k - 1].t)) && tk[k + 1]?.t === 'num') {
      const n = readNumber(tk, k + 1);
      if (n && !['rial', 'baisa', 'rial2'].includes(tk[n.end]?.t)) { out.push({ baisa: Math.round(n.v * 1000), unit: 'rial', start: x.i, end: n.end }); k = n.end - 1; continue; }
    }
    if (x.t === 'rial2' || (x.t === 'rial' && (k === 0 || !['num', 'mul', 'frac'].includes(tk[k - 1].t)))) {
      let b = x.t === 'rial2' ? 2000 : 1000;
      let end = k + 1;
      if (tk[end]?.t === 'frac' && tk[end].and) { b += Math.round(tk[end].v * 1000); end++; }
      const tail = tailBaisa(tk, end);
      if (tail) { b += tail.b; end = tail.end; }
      out.push({ baisa: b, unit: 'rial', start: x.i, end }); k = end - 1; continue;
    }
    if (x.t === 'frac' && !x.and) {
      // «نص ريال» = 500 بيسة، «ربع ريال» = 250
      if (tk[k + 1]?.t === 'rial') { out.push({ baisa: Math.round(x.v * 1000), unit: 'rial', start: x.i, end: k + 2 }); k++; continue; }
      continue;
    }
    if (x.t !== 'num' && x.t !== 'mul') continue;
    const n = readNumber(tk, k);
    if (!n) continue;
    let end = n.end;
    const u = tk[end];
    if (u && u.t === 'rial') {
      let b = Math.round(n.v * 1000);
      end++;
      if (tk[end]?.t === 'frac' && tk[end].and) { b += Math.round(tk[end].v * 1000); end++; }
      const tail = tailBaisa(tk, end);
      if (tail) { b += tail.b; end = tail.end; }
      out.push({ baisa: b, unit: 'rial', start: x.i, end });
    } else if (u && u.t === 'baisa') {
      out.push({ baisa: Math.round(n.v), unit: 'baisa', start: x.i, end: end + 1, frac: !Number.isInteger(n.v) });
      end++;
    } else if (u && u.t === 'frac' && u.and) {
      // «خمسة ونص» بلا وحدة: ريال ونصف عادةً
      out.push({ baisa: Math.round((n.v + u.v) * 1000), unit: null, start: x.i, end: end + 1, decimal: true });
      end++;
    } else {
      const raw = tk[k].raw || '';
      out.push({ baisa: Math.round(n.v * 1000), unit: null, start: x.i, end, decimal: raw.includes('.'), value: n.v });
    }
    k = end - 1;
  }
  return out;
}
function tailBaisa(tk, k) {
  // «... و 250 بيسة»
  if (!tk[k] || !tk[k].and) return null;
  const n = readNumber(tk, k);
  if (!n || tk[n.end]?.t !== 'baisa') return null;
  return { b: Math.round(n.v), end: n.end + 1 };
}

// ---------- نوع العملية ----------
const has = (text, re) => re.test(` ${text} `);
const LOAN = /\s(تسلفت|استلفت|سلفه|سلفني|سلفوني|اقترضت|استدنت|تدينت|سلفة|قرض)\s/;
const INCOME = /\s(حصلت|استلمت|وصلني|وصلتني|جاني|جتني|دخل|ارباح|الارباح|ربح|مكافاه|عائد|عوائد|ايراد|اكرامي|راتب اضافي|بدل|عيديه|انكتب لي|نزل لي|نزلي)\s/;
const REFUND = /\s(استرجعت|رجعوا لي|رجعولي|رجع لي|استرداد|استرديت|مرتجع|ارجاع|رديات)\s/;
const WITHDRAW = /\s(سحبت|اخذت من|شليت من|سحب)\s/;
const DEPOSIT = /\s(حولت|حطيت|ادخرت|وفرت|خزنت|اودعت|ايداع|نزلت)\s/;
const SAVE_WORDS = /(ادخار|توفير|حصاله|طوارئ|طواري|احتياطي|مدخرات|التوفير)/;

// ---------- مرادفات البنود (معرفة لغوية عامة تُطابَق على أسماء البنود الموجودة) ----------
// keys: كلمات يُعرف بها البند من اسمه · words: ما يقوله المستخدم عادةً
export const CONCEPTS = [
  { id: 'fuel', keys: ['بنزين', 'وقود', 'محروقات', 'ديزل', 'تعبيه'], words: ['بنزين', 'عبيت', 'عبيت السياره', 'عبيته', 'تعبيه', 'تعبئه', 'محطه', 'المحطه', 'شل', 'وقود', 'ديزل', 'تفويل', 'فولت', 'فول', 'بترول', 'المها'] },
  { id: 'food', keys: ['اكل', 'طعام', 'مطعم', 'مطاعم', 'وجبات', 'اكل وشرب', 'مأكولات', 'ماكولات'], words: ['عشا', 'عشاء', 'تعشيت', 'غدا', 'غداء', 'تغديت', 'فطور', 'ريوق', 'ترويق', 'شاي', 'قهوه', 'كرك', 'مطعم', 'شاورما', 'برجر', 'بيتزا', 'اكل', 'كليت', 'وجبه', 'سندويش', 'سندويتش', 'ساندويتش', 'مطبق', 'عصير', 'حلويات', 'كافيه', 'كوفي', 'دجاج', 'مشاكيك', 'بريك', 'سناك', 'طلبات', 'مندي', 'برياني', 'كباب', 'فلافل', 'سمبوسه'] },
  { id: 'grocery', keys: ['راشن', 'مقاضي', 'بقاله', 'سوبرماركت', 'تموين', 'مشتريات البيت', 'هايبر'], words: ['مقاضي', 'راشن', 'سوبرماركت', 'سوبر ماركت', 'لولو', 'كارفور', 'بقاله', 'خضار', 'فواكه', 'رز', 'تموين', 'نستو', 'هايبر', 'مشتريات البيت', 'خبز'] },
  { id: 'kids', keys: ['اطفال', 'عيال', 'اولاد', 'الصغار', 'ابناء', 'الابناء', 'طفل'], words: ['اطفال', 'عيال', 'اولاد', 'بنتي', 'ولدي', 'بناتي', 'عيالي', 'الصغار', 'الابناء', 'ابنائي', 'روضه', 'حضانه', 'حفاظات', 'حليب الاطفال', 'مدرسه'] },
  { id: 'net', keys: ['نت', 'انترنت', 'انترنيت'], words: ['نت', 'انترنت', 'انترنيت', 'واي فاي', 'وايفاي', 'فايبر', 'باقه النت', 'راوتر'] },
  { id: 'phone', keys: ['هاتف', 'جوال', 'موبايل', 'اتصالات', 'رصيد الهاتف'], words: ['جوال', 'هاتف', 'موبايل', 'شحن رصيد', 'رصيد الهاتف', 'اتصالات', 'عمانتل', 'اوريدو', 'فودافون'] },
  { id: 'elec', keys: ['كهرباء', 'كهربا', 'الكهرباء'], words: ['كهرباء', 'كهربا', 'الكهربا', 'فاتوره الكهرباء'] },
  { id: 'water', keys: ['ماء', 'مويه', 'مياه', 'ماي'], words: ['ماي', 'ماء', 'مويه', 'مياه', 'فاتوره الماي', 'فاتوره الماء', 'تنكر'] },
  { id: 'rent', keys: ['ايجار', 'اجار', 'سكن'], words: ['ايجار', 'اجار', 'الايجار', 'سكن'] },
  { id: 'fun', keys: ['ترفيه', 'تسليه', 'طلعات'], words: ['سينما', 'ترفيه', 'العاب', 'ملاهي', 'طلعه', 'نزهه', 'رحله', 'بلايستيشن', 'اشتراك نتفلكس', 'نتفلكس'] },
  { id: 'laundry', keys: ['دوبي', 'مغسله', 'غسيل', 'كوي'], words: ['دوبي', 'مغسله', 'كوي', 'غسيل الملابس', 'غسيل'] },
  { id: 'tailor', keys: ['خياط', 'تفصيل', 'خياطه'], words: ['خياط', 'تفصيل', 'دشداشه', 'دشاديش', 'خياطه'] },
  { id: 'oil', keys: ['ايل', 'زيت', 'اويل', 'تغيير ايل'], words: ['ايل', 'تغيير ايل', 'زيت', 'اويل', 'غيرت الزيت', 'غيرت الايل'] },
  { id: 'car', keys: ['سياره', 'صيانه', 'ورشه', 'تامين السياره'], words: ['صيانه', 'ورشه', 'كراج', 'تواير', 'اطارات', 'بنشر', 'تامين السياره', 'غسيل السياره', 'تسجيل السياره'] },
  { id: 'saving', fund: 'saving', keys: ['ادخار', 'توفير', 'حصاله', 'مدخرات'], words: ['ادخار', 'توفير', 'حصاله', 'مدخرات', 'التوفير', 'ادخرت', 'وفرت', 'حوشت', 'جمعت'] },
  { id: 'emergency', fund: 'emergency', keys: ['طوارئ', 'طواري', 'احتياطي'], words: ['طوارئ', 'طواري', 'صندوق الطوارئ', 'احتياطي'] },
  { id: 'debt', keys: ['دين', 'قسط', 'اقساط', 'سداد', 'قرض'], words: ['قسط', 'دين', 'سداد', 'سددت', 'اقساط', 'القسط'] },
  { id: 'jamiya', keys: ['جمعيه'], words: ['جمعيه', 'الجمعيه'] },
  { id: 'health', keys: ['صحه', 'علاج', 'عياده', 'دواء', 'صيدليه', 'طبي', 'ليزر'], words: ['عياده', 'صيدليه', 'دواء', 'ادويه', 'دكتور', 'طبيب', 'مستشفى', 'علاج', 'كشف', 'تحاليل', 'ليزر'] },
  { id: 'gifts', keys: ['هدايا', 'هديه', 'مناسبات'], words: ['هديه', 'هدايا', 'عرس', 'مناسبه'] },
  { id: 'clothes', keys: ['ملابس', 'كسوه', 'ملبوسات'], words: ['ملابس', 'ثياب', 'جزمه', 'حذاء', 'نعال', 'كسوه'] },
];

const words = (t) => t.split(' ').filter(Boolean);
// اسم البند بعد التطبيع: كلماته بلا «ال»
const nameWords = (name) => words(normalize(name)).map(stripAl).filter((w) => w.length > 1 && !['و', 'من', 'في', 'على'].includes(w));

// يقيّم كل بند مرشّح بحسب العبارة. النتيجة مرتبة تنازلياً.
export function rankItems(text, items) {
  const tw = words(text);
  const stems = new Set(tw.map(stem));
  const joined = ` ${tw.map(stem).join(' ')} `;
  const scored = items.map((c) => {
    const nw = nameWords(c.name);
    let score = 0;
    // 1) اسم البند نفسه (أو كلمة منه) مذكور
    if (nw.length && nw.every((w) => stems.has(w) || stems.has(stripAl(w)))) score += 10 + nw.length;
    else for (const w of nw) if (w.length > 2 && (stems.has(w) || joined.includes(` ${w} `))) score += 6;
    // 2) مرادفات المفهوم الذي يدل عليه اسم البند
    const nm = ` ${nw.join(' ')} `;
    for (const k of CONCEPTS) {
      if (!k.keys.some((key) => nm.includes(` ${stripAl(key)} `) || nw.some((w) => w === stripAl(key)))) continue;
      if (k.words.some((x) => { const xs = words(x).map(stem).join(' '); return joined.includes(` ${xs} `); })) score += 5;
    }
    return { item: c, score };
  });
  return scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
}

// ---------- التاريخ ----------
const DAYS = { احد: 0, الاحد: 0, اثنين: 1, الاثنين: 1, ثلاثاء: 2, الثلاثاء: 2, ثلاثا: 2, الثلاثا: 2, اربعاء: 3, الاربعاء: 3, اربعا: 3, الاربعا: 3, خميس: 4, الخميس: 4, جمعه: 5, الجمعه: 5, سبت: 6, السبت: 6 };
const addDays = (isoD, n) => { const d = new Date(`${isoD}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function parseDate(text, today) {
  const t = ` ${text} `;
  if (/\s(اول امس|اول البارحه|قبل امس|قبل البارحه|اول من امس)\s/.test(t)) return { date: addDays(today, -2), said: true };
  if (/\s(امس|البارحه|بارحه|امبارح|مبارح)\s/.test(t)) return { date: addDays(today, -1), said: true };
  const ago = t.match(/\sقبل (\S+) (ايام|يوم|يومين)\s/) || t.match(/\sقبل (يومين)\s/);
  if (ago) {
    const n = ago[1] === 'يومين' ? 2 : (UNITS[ago[1]] ?? Number(ago[1]));
    if (n > 0 && n < 60) return { date: addDays(today, -n), said: true };
  }
  const dm = t.match(/\sيوم (\S+)\s/);
  if (dm && dm[1] in DAYS) {
    const want = DAYS[dm[1]];
    const now = new Date(`${today}T12:00:00Z`).getUTCDay();
    return { date: addDays(today, -((now - want + 7) % 7)), said: true };
  }
  return { date: today, said: /\s(اليوم|الحين|توه|توني)\s/.test(t) };
}

// ---------- التحليل الكامل ----------
// ctx: { items: [{ id, name, fund }], today: 'YYYY-MM-DD', cards?: [{ id, name }] }
// النتيجة: { kind: 'expense'|'income'|'loan'|'refund'|'withdrawal'|'transfer', amountB, unitSure, catId, candidates, date, note, missing: [...] }
export function parsePhrase(raw, ctx) {
  const text = normalize(raw);
  const out = { text: raw, norm: text, kind: 'expense', amountB: null, unitSure: true, unitChoices: null, catId: null, candidates: [], date: ctx.today, dateSaid: false, note: String(raw || '').trim().slice(0, 80), incomeName: '', missing: [] };
  if (!text) { out.missing.push('amount', 'item'); return out; }

  // النوع
  const saveTarget = SAVE_WORDS.test(text);
  if (has(text, LOAN)) out.kind = 'loan';
  else if (has(text, WITHDRAW) && saveTarget) out.kind = 'withdrawal';
  else if (has(text, REFUND)) out.kind = 'refund';
  else if (has(text, INCOME) && !has(text, /\s(دفعت|اشتريت|صرفت|عطيت|حولت)\s/)) out.kind = 'income';
  else if (has(text, DEPOSIT) && saveTarget) out.kind = 'expense'; // إيداع في بند ادخار/طوارئ
  else if (has(text, /\sحولت\s/) && (ctx.cards || []).length > 1) {
    const cs = (ctx.cards || []).filter((c) => nameWords(c.name).some((w) => text.includes(w)));
    if (cs.length >= 2) { out.kind = 'transfer'; out.from = cs[0].id; out.to = cs[1].id; }
  }

  // المبلغ: أول مبلغ ذو وحدة، وإلا أول عدد
  const am = amounts(text).filter((a) => a.baisa > 0);
  const withUnit = am.filter((a) => a.unit);
  const pick = withUnit[0] || am[0];
  if (!pick) out.missing.push('amount');
  else {
    out.amountB = pick.baisa;
    if (!pick.unit && !pick.decimal) {
      // عدد صحيح بلا «ريال» أو «بيسة»: لا نخمّن الوحدة؛ يختار المستخدم
      out.unitSure = false;
      out.unitChoices = [pick.baisa, Math.round(pick.baisa / 1000)].filter((v, i, a) => v > 0 && a.indexOf(v) === i);
      out.missing.push('unit');
    }
    if (pick.unit === 'baisa' && pick.frac) out.missing.push('amount');
    if (withUnit.length > 1 && withUnit.some((a) => a.baisa !== pick.baisa)) out.otherAmounts = withUnit.slice(1).map((a) => a.baisa);
  }

  // التاريخ
  const d = parseDate(text, ctx.today);
  out.date = d.date; out.dateSaid = d.said;

  // البند (للمصروف والاسترجاع والسحب والإيداع)
  if (out.kind === 'income' || out.kind === 'loan') {
    out.incomeName = out.kind === 'loan' ? 'سلفة' : incomeName(text);
  } else if (out.kind !== 'transfer') {
    let pool = ctx.items || [];
    if (out.kind === 'withdrawal') pool = pool.filter((c) => c.fund && c.fund !== 'expense');
    const ranked = rankItems(text, pool);
    // إيداع ادخار: يُفضَّل بند ادخار/طوارئ
    if (saveTarget && out.kind === 'expense') ranked.sort((a, b) => (b.item.fund !== 'expense') - (a.item.fund !== 'expense') || b.score - a.score);
    if (!ranked.length) out.missing.push('item');
    else if (ranked.length > 1 && ranked[0].score - ranked[1].score < 2) {
      out.candidates = ranked.slice(0, 4).map((x) => x.item.id);
      out.missing.push('item');
    } else { out.catId = ranked[0].item.id; out.candidates = ranked.slice(0, 4).map((x) => x.item.id); }
  }
  return out;
}
function incomeName(text) {
  if (/(اسهم|الاسهم|ارباح|سهم|توزيعات)/.test(text)) return 'أرباح الأسهم';
  if (/(مكافاه|بونص)/.test(text)) return 'مكافأة';
  if (/(بدل)/.test(text)) return 'بدل';
  if (/(عيديه)/.test(text)) return 'عيدية';
  if (/(ايجار|اجار)/.test(text)) return 'دخل إيجار';
  return 'دخل إضافي';
}
