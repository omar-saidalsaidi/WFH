// الربط المحاسبي بين العمليات والديون والأهداف، وتاريخ دمج البنود (دوال صافية، مغطاة باختبارات في tests/engine.test.mjs)
//
// المبدأ: تصنيف العملية (البند catId) مستقل عن طبيعتها (النوع type) وعن ارتباطها بدين أو هدف (debtId / goalId).
// دمج البنود أو نقل العمليات إجراء تصنيفي فقط، ولا يغيّر طبيعة أي عملية ولا ارتباطها.
//
// قاعدة الربط الصريحة (الدين والهدف بالطريقة نفسها):
//   1) إن كان للعملية debtId (أو goalId) فهو الحَكَم وحده: يطابق معرّف الدين = تُحتسب، وإلا لا.
//      القيمة null تعني «غير مرتبطة صراحةً» حتى لو سُجّلت على البند المخصص للدين.
//   2) وإن لم يكن (عمليات الإصدارات السابقة)، تُحتسب إن كانت على البند المخصص للدين (linkedCatId)،
//      أو نُقلت منه (movedFrom) فتحتفظ بطبيعتها.
//   3) التحويل الداخلي لا يُحتسب لأي دين أو هدف.
// لا يُورَّث الربط إلى البند الذي دُمج فيه البند المخصص: مصروفات البند العام لا تصبح سداداً أبداً بسبب الدمج.
// والعمليات التي تُنقل من بند مخصص تُختم بـ debtId / goalId عند النقل (stampMoved) فتبقى سداداً أو مساهمة.

const explicit = (v) => v !== undefined;
export function countsFor(t, owner, field) {
  if (!t || !owner || t.type === 'transfer') return false;
  if (explicit(t[field])) return t[field] === owner.id;
  return !!owner.linkedCatId && (t.catId === owner.linkedCatId || t.movedFrom === owner.linkedCatId);
}
export const countsForDebt = (t, d) => countsFor(t, d, 'debtId');
export const countsForGoal = (t, g) => countsFor(t, g, 'goalId');

// الربط الافتراضي لكل بند مخصص: { [catId]: { debtId, goalId } } (أول دين/هدف مرتبط بالبند)
export function itemLinks(store) {
  const out = {};
  for (const d of store?.debts || []) if (d.linkedCatId && !(out[d.linkedCatId] || {}).debtId) out[d.linkedCatId] = { ...out[d.linkedCatId], debtId: d.id };
  for (const g of store?.goals || []) if (g.linkedCatId && !(out[g.linkedCatId] || {}).goalId) out[g.linkedCatId] = { ...out[g.linkedCatId], goalId: g.id };
  return out;
}

// ختم عملية تُنقل من بند مخصص بارتباطها الحالي (إن لم يكن لها ارتباط صريح)، فلا تتغير طبيعتها بالنقل
export function stampMoved(t, fromId, links = {}) {
  const l = links[fromId];
  if (!l) return t;
  const out = { ...t };
  if (l.debtId && !explicit(t.debtId)) out.debtId = l.debtId;
  if (l.goalId && !explicit(t.goalId)) out.goalId = l.goalId;
  return out;
}

// ---------- تاريخ دمج البنود (للتحليل السلوكي فقط: تجميع تاريخ البند المدموج مع البند الذي آل إليه) ----------
// يُسجَّل على البند الهدف في الشهر نفسه: mergedFrom: [{ id, name, at }]، ويُلغى تلقائياً بالتراجع.
// لا يُستخدم في أي حساب مالي (الرصيد، الديون، الأهداف، التنبيهات الحرجة).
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

// المعرّف النهائي الذي آل إليه البند: أحدث دمج في كل خطوة (أ ← ب ← ج)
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

// ما يرتبط ببند معين (لتنبيه المستخدم قبل دمجه أو حذفه)
export function linksTo(store, id, cfg = {}) {
  const out = [];
  for (const d of store?.debts || []) if (d.linkedCatId === id) out.push(`الدين «${d.name}»`);
  for (const g of store?.goals || []) if (g.linkedCatId === id) out.push(`هدف الادخار «${g.name}»`);
  if (cfg.foodItem === id) out.push('تنبيه الأكل اليومي');
  if (cfg.fuelItem === id) out.push('تنبيه البنزين الأسبوعي');
  return out;
}
