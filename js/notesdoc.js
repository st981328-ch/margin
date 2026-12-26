// The per-book notes document and its merge rule. Pure functions only.
//
// { v, progress: { p, u }, items: { id: item } }
// item: k  kind: 'hl' text highlight, 'box' region, 'bm' bookmark, 'memo' page note
//       p  page, r rects in 1/10000 of the page, t excerpt, c colour, n note
//       a  created, u updated, d deleted
export const emptyNotes = () => ({ v: 1, progress: { p: 1, u: 0 }, items: {} });

const newer = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  if (a.u !== b.u) return a.u > b.u ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
};

export function mergeNotes(a, b) {
  const items = {};
  for (const id of [...new Set([...Object.keys(a.items), ...Object.keys(b.items)])].sort()) {
    items[id] = newer(a.items[id], b.items[id]);
  }
  return { v: 1, progress: newer(a.progress, b.progress), items };
}

export function sameNotes(a, b) {
  return JSON.stringify(mergeNotes(a, a)) === JSON.stringify(mergeNotes(b, b));
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function putItem(doc, item) {
  const now = Date.now();
  const prev = doc.items[item.id];
  const next = { a: prev?.a ?? now, ...prev, ...item, u: Math.max(now, (prev?.u ?? 0) + 1) };
  delete next.id;
  delete next.d;
  doc.items[item.id] = next;
}

export function dropItem(doc, id) {
  const prev = doc.items[id];
  if (prev) doc.items[id] = { k: prev.k, p: prev.p, d: 1, u: Math.max(Date.now(), prev.u + 1) };
}

// Live items in reading order.
export function listItems(doc, kinds) {
  return Object.entries(doc.items)
    .filter(([, it]) => !it.d && (!kinds || kinds.includes(it.k)))
    .map(([id, it]) => ({ id, ...it }))
    .sort((x, y) => x.p - y.p || (x.r?.[0]?.[1] ?? -1) - (y.r?.[0]?.[1] ?? -1) || x.a - y.a);
}
