// فحص سلامة شامل لكل دورات الراتب والروابط بين البنود والديون والأهداف والتنبيهات (قراءة فقط، لا يغيّر شيئاً)
// يُستدعى من «فحص سلامة البيانات» عند فتحه فقط، لا عند بدء التطبيق.
import { monthSummary, checkSummary, cycleOpts, currentCycle } from './finance.js';
import { monthHealth } from './ledger.js';
import { successions, finalId } from './links.js';

// الرابط سليم إن كان البند موجوداً وغير مؤرشف في الدورة الجارية، أو دُمج في بند كذلك (فيتبعه الربط تلقائياً)
export function linkState(store, id, today, map = successions(store)) {
  const cur = currentCycle(store, today) || store.months[store.months.length - 1];
  if (!id || !cur) return { ok: true };
  const live = (x) => cur.categories.some((c) => c.id === x && !c.archived);
  if (live(id)) return { ok: true };
  const f = finalId(id, map);
  if (f !== id && live(f)) return { ok: true, followed: f, name: cur.categories.find((c) => c.id === f)?.name };
  const archived = cur.categories.some((c) => c.id === id && c.archived);
  return { ok: false, archived };
}

export function danglingLinks(store, today) {
  const map = successions(store);
  const out = [];
  const check = (kind, owner, id, label) => {
    if (!id) return;
    const st = linkState(store, id, today, map);
    if (!st.ok) out.push({ kind, ownerId: owner, itemId: id, label, archived: st.archived });
  };
  for (const d of store.debts || []) check('debt', d.id, d.linkedCatId, `الدين «${d.name}»`);
  for (const g of store.goals || []) check('goal', g.id, g.linkedCatId, `هدف الادخار «${g.name}»`);
  const cfg = store.settings?.critical || {};
  if (cfg.foodOn !== false) check('food', 'food', cfg.foodItem, 'تنبيه الأكل اليومي');
  if (cfg.fuelOn !== false) check('fuel', 'fuel', cfg.fuelItem, 'تنبيه البنزين الأسبوعي');
  return out;
}

export function storeHealth(store, today) {
  const months = [...store.months].sort((a, b) => (a.period < b.period ? 1 : -1)).map((m) => {
    const s = monthSummary(m, today, cycleOpts(store, m, today));
    const h = monthHealth(m, store.settings || {});
    return {
      id: m.id, label: m.label, period: m.period,
      mismatches: checkSummary(s), orphans: h.orphans.length, archived: h.archived.length, outside: h.outside.length, similar: h.similar.length,
      paid: s.paid, planned: s.planned, balance: s.balance,
    };
  });
  const links = danglingLinks(store, today);
  const ok = links.length === 0 && months.every((m) => m.mismatches.length === 0 && m.orphans === 0);
  return { months, links, ok };
}
