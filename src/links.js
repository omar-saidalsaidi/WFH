// تتبّع هوية البنود بعد الدمج أو الحذف مع النقل (دوال صافية، مغطاة باختبارات في tests/engine.test.mjs)
//
// عند دمج بند «أ» في «ب» (أو حذف «أ» بعد نقل عملياته إلى «ب») يُسجَّل على «ب» في الشهر نفسه:
//   mergedFrom: [{ id: 'أ', name, at: 'YYYY-MM-DD' }]
// فيبقى السجل داخل الشهر، ويُلغى تلقائياً عند التراجع عن التعديل من سجل التدقيق.
//
// كل ما يرتبط ببند عبر الأشهر (الدين، هدف الادخار، تنبيه الأكل/البنزين، التحليل السلوكي) يتبع البند بهذه القاعدة:
//   عمليات البند الأصلي (بمعرّفه أو المنقولة منه movedFrom) تُحتسب دائماً،
//   وعمليات البند الهدف تُحتسب فقط من تاريخ الدمج فصاعداً — فلا تُضاف مصروفاته السابقة إلى الدين أو الهدف.

// خريطة الخلافة: معرّف البند ← [{ id: البند الهدف, at: تاريخ الدمج }]
export function successions(store) {
  const map = new Map();
  for (const m of store?.months || []) {
    for (const c of m.categories || []) {
      for (const e of c.mergedFrom || []) {
        if (!e || !e.id || e.id === c.id) continue;
        const list = map.get(e.id) || [];
        const at = typeof e.at === 'string' ? e.at : '0000-00-00';
        const old = list.find((x) => x.id === c.id);
        if (!old) list.push({ id: c.id, at });
        else if (at < old.at) old.at = at;
        map.set(e.id, list);
      }
    }
  }
  return map;
}

// كل البنود التي آل إليها بند معين مع أول تاريخ تُحتسب منه (يتبع سلاسل الدمج أ ← ب ← ج)
export function successorsOf(store, id, map = successions(store)) {
  const out = [];
  const best = new Map([[id, '0000-00-00']]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift();
    for (const s of map.get(cur) || []) {
      const from = s.at > best.get(cur) ? s.at : best.get(cur);
      if (best.has(s.id) && best.get(s.id) <= from) continue;
      best.set(s.id, from);
      queue.push(s.id);
    }
  }
  for (const [k, from] of best) if (k !== id) out.push({ id: k, from });
  return out;
}

// دالة مطابقة: هل تُحتسب العملية t للبند المرتبط linkId؟ (التحويل الداخلي لا يُحتسب لأي بند)
export function linkMatcher(store, linkId, map) {
  if (!linkId) return () => false;
  const succ = successorsOf(store, linkId, map);
  return (t) => {
    if (!t || t.type === 'transfer') return false;
    if (t.catId === linkId || t.movedFrom === linkId) return true;
    for (const s of succ) if ((t.catId === s.id || t.movedFrom === s.id) && t.date >= s.from) return true;
    return false;
  };
}

// المعرّف النهائي الذي آل إليه البند (لتجميع تاريخه في التحليل): أحدث دمج في كل خطوة
export function finalId(id, map) {
  let cur = id;
  const seen = new Set([id]);
  for (;;) {
    const next = (map.get(cur) || []).reduce((a, s) => (!a || s.at > a.at ? s : a), null);
    if (!next || seen.has(next.id)) return cur;
    seen.add(next.id);
    cur = next.id;
  }
}

// البند الفعلي داخل شهر: البند نفسه إن وُجد، وإلا البند الذي دُمج فيه
export function itemIn(month, store, id, map = successions(store)) {
  const own = month?.categories.find((c) => c.id === id);
  if (own) return own;
  const f = finalId(id, map);
  return f !== id ? month?.categories.find((c) => c.id === f) || null : null;
}

// ما يرتبط ببند معين (لتنبيه المستخدم قبل دمجه أو حذفه)
export function linksTo(store, id, cfg = {}) {
  const out = [];
  for (const d of store?.debts || []) if (d.linkedCatId === id) out.push(`الدين «${d.name}»`);
  for (const g of store?.goals || []) if (g.linkedCatId === id) out.push(`هدف الادخار «${g.name}»`);
  if (cfg.foodItem === id) out.push('تنبيه الأكل اليومي');
  if (cfg.fuelItem === id) out.push('تنبيه البنزين الأسبوعي');
  return out;
}
