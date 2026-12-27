// Turns raw text lines into selectable, ordered text. Pure functions only.
//
// Raw line: [text, x, y, w, h, vertical?] in 1/10000 of the page size.
const isWide = (ch) => /[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u2014\u2018-\u201d\u2026]/.test(ch);

function weight(ch) {
  if (isWide(ch)) return 1;
  if (/[\s.,;:'|!iIl()[\]]/.test(ch)) return 0.3;
  if (/[A-Zmw]/.test(ch)) return 0.68;
  return 0.52;
}

function measure(text) {
  const stops = [0];
  for (const ch of text) stops.push(stops[stops.length - 1] + weight(ch));
  const total = stops[stops.length - 1] || 1;
  return stops.map((s) => s / total);
}

const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

// Lines belong together when they are stacked closely, overlap sideways and
// have a similar size. Vertical text uses the same rule with axes swapped.
function related(a, b, ratio) {
  if (a.v !== b.v) return false;
  const [as, al, ap, aq] = a.v ? [a.w, a.h, a.x, a.y] : [a.h, a.w, a.y, a.x];
  const [bs, bl, bp, bq] = b.v ? [b.w, b.h, b.x, b.y] : [b.h, b.w, b.y, b.x];
  const size = Math.min(as, bs);
  if (Math.max(as, bs) > size * 1.7) return false;
  const gap = -overlap(ap, ap + as, bp, bp + bs);
  if (gap > size * 0.95) return false;
  const side = overlap(aq, aq + al, bq, bq + bl);
  if (gap < -size * 0.6) {
    // Same row: only join fragments that nearly touch.
    return -side < size * (a.v ? 1 / ratio : ratio) * 0.6;
  }
  return side > Math.min(al, bl) * 0.35;
}

function group(lines, ratio) {
  const parent = lines.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      if (related(lines[i], lines[j], ratio)) parent[find(j)] = find(i);
    }
  }
  const sets = new Map();
  lines.forEach((line, i) => {
    const root = find(i);
    if (!sets.has(root)) sets.set(root, []);
    sets.get(root).push(line);
  });
  return [...sets.values()].flatMap(splitParagraphs);
}

function sortLines(block) {
  const vertical = block[0].v;
  return block.sort((a, b) => {
    if (vertical) return overlap(a.x, a.x + a.w, b.x, b.x + b.w) > Math.min(a.w, b.w) * 0.5 ? a.y - b.y : b.x - a.x;
    return overlap(a.y, a.y + a.h, b.y, b.y + b.h) > Math.min(a.h, b.h) * 0.5 ? a.x - b.x : a.y - b.y;
  });
}

// Flush-left prose is split at indents and short last lines. Centred text,
// such as a speech bubble, stays in one piece.
function splitParagraphs(block) {
  sortLines(block);
  if (block.length < 4) return [block];
  const start = (l) => (l.v ? l.y : l.x);
  const end = (l) => (l.v ? l.y + l.h : l.x + l.w);
  const em = (l) => (l.v ? l.h : l.w) / Math.max(1, l.units);
  const starts = block.map(start).sort((a, b) => a - b);
  const left = starts[Math.floor(starts.length / 3)];
  const right = Math.max(...block.map(end));
  const unit = em(block[0]);
  const flush = block.filter((l) => Math.abs(start(l) - left) < unit * 0.6).length;
  if (flush < block.length * 0.6) return [block];
  const centred = (l) => start(l) - left > unit * 0.9
    && Math.abs((start(l) - left) - (right - end(l))) < unit * 0.9;
  const out = [[block[0]]];
  for (let i = 1; i < block.length; i++) {
    const indented = start(block[i]) - left > unit * 0.9 && !centred(block[i]);
    const closed = right - end(block[i - 1]) > Math.max(unit * 3, (right - left) * 0.25) && !centred(block[i - 1]);
    if (indented || closed) out.push([]);
    out[out.length - 1].push(block[i]);
  }
  return out;
}

function bounds(block) {
  const x0 = Math.min(...block.map((l) => l.x));
  const y0 = Math.min(...block.map((l) => l.y));
  return {
    block, x0, y0,
    x1: Math.max(...block.map((l) => l.x + l.w)),
    y1: Math.max(...block.map((l) => l.y + l.h)),
  };
}

// Recursive cut: rows first, then columns.
function order(boxes, rtl) {
  if (boxes.length < 2) return boxes;
  const cut = (lo, hi) => {
    const sorted = [...boxes].sort((a, b) => a[lo] - b[lo]);
    const parts = [[sorted[0]]];
    let edge = sorted[0][hi];
    for (const b of sorted.slice(1)) {
      if (b[lo] > edge) parts.push([]);
      parts[parts.length - 1].push(b);
      edge = Math.max(edge, b[hi]);
    }
    return parts;
  };
  const rows = cut('y0', 'y1');
  if (rows.length > 1) return rows.flatMap((r) => order(r, rtl));
  const cols = cut('x0', 'x1');
  if (cols.length > 1) return (rtl ? cols.reverse() : cols).flatMap((c) => order(c, rtl));
  return [...boxes].sort((a, b) => a.y0 - b.y0 || (rtl ? b.x0 - a.x0 : a.x0 - b.x0));
}

export function layout(raw, ratio = 1.4) {
  const lines = raw.map(([t, x, y, w, h, v]) => {
    const chars = [...t];
    return { chars, x, y, w, h, v: !!v, stops: measure(t), units: chars.reduce((s, c) => s + weight(c), 0) };
  });
  if (!lines.length) return [];
  const rtl = lines.filter((l) => l.v).length > lines.length / 2;
  const out = [];
  order(group(lines, ratio).map(bounds), rtl).forEach(({ block }, b) => {
    block.forEach((line) => out.push({ ...line, b }));
  });
  return out;
}

// Caret position nearest to a point, or null when no text is close enough.
// The caret passes a character once the point is `bias` of the way through it.
export function locate(lines, x, y, reach = 250, bias = 0.5) {
  let best = null;
  let bestDist = Infinity;
  lines.forEach((l, i) => {
    const dx = Math.max(l.x - x, 0, x - l.x - l.w);
    const dy = Math.max(l.y - y, 0, y - l.y - l.h);
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) { bestDist = dist; best = i; }
  });
  if (best === null || bestDist > reach) return null;
  const l = lines[best];
  const f = l.v ? (y - l.y) / l.h : (x - l.x) / l.w;
  let c = 0;
  while (c < l.chars.length && f > l.stops[c] + (l.stops[c + 1] - l.stops[c]) * bias) c++;
  return { l: best, c };
}

export function blockRange(lines, pos) {
  const b = lines[pos.l].b;
  const first = lines.findIndex((l) => l.b === b);
  const last = lines.findLastIndex((l) => l.b === b);
  return [{ l: first, c: 0 }, { l: last, c: lines[last].chars.length }];
}

const before = (a, b) => a.l < b.l || (a.l === b.l && a.c <= b.c);

function glue(prev, next, sameBlock) {
  if (!sameBlock) return '\n';
  const a = prev[prev.length - 1];
  const b = next[0];
  if (!a || !b || isWide(a) || isWide(b)) return '';
  return /\s/.test(a) || /\s/.test(b) ? '' : ' ';
}

export function join(parts) {
  let text = '';
  parts.forEach(({ s, b }, i) => {
    if (!s) return;
    const prev = parts[i - 1];
    if (text) {
      const sep = glue(text, s, prev?.b === b);
      if (sep === ' ' && /[a-z]-$/.test(text)) text = text.slice(0, -1);
      else text += sep;
    }
    text += s;
  });
  return text.trim();
}

export function select(lines, from, to) {
  const [a, z] = before(from, to) ? [from, to] : [to, from];
  const rects = [];
  const parts = [];
  for (let i = a.l; i <= z.l; i++) {
    const l = lines[i];
    const c0 = i === a.l ? a.c : 0;
    const c1 = i === z.l ? z.c : l.chars.length;
    if (c1 <= c0) continue;
    const [f0, f1] = [l.stops[c0], l.stops[c1]];
    const box = l.v
      ? [l.x, l.y + l.h * f0, l.w, l.h * (f1 - f0)]
      : [l.x + l.w * f0, l.y, l.w * (f1 - f0), l.h];
    rects.push(box.map(Math.round));
    parts.push({ s: l.chars.slice(c0, c1).join(''), b: l.b });
  }
  return { rects, text: join(parts), start: a, end: z };
}

// Caret range of a marker stroke between two points. Characters the stroke only
// partly covers at either end are included.
export function stroke(lines, p, q) {
  const at = (s, bias) => locate(lines, s.x, s.y, Infinity, bias);
  return before(at(p, 0.5), at(q, 0.5)) ? [at(p, 0.8), at(q, 0.2)] : [at(q, 0.8), at(p, 0.2)];
}

// The single character under a point, as a caret range.
export function charAt(lines, x, y, reach) {
  const pos = locate(lines, x, y, reach, 1);
  if (!pos) return null;
  const c = Math.min(pos.c, lines[pos.l].chars.length - 1);
  return [{ l: pos.l, c }, { l: pos.l, c: c + 1 }];
}

// Several strokes as one selection. Strokes that touch, or have only blanks
// between them, join up; text left out within a paragraph becomes an ellipsis.
export function selectMany(lines, ranges) {
  const base = [];
  const chars = [];
  for (const l of lines) {
    base.push(chars.length);
    chars.push(...l.chars);
  }
  const flat = (p) => base[p.l] + p.c;
  const spans = ranges
    .map(([a, b]) => (before(a, b) ? [a, b] : [b, a]))
    .filter(([a, z]) => flat(a) < flat(z))
    .sort((m, n) => flat(m[0]) - flat(n[0]));
  const merged = [];
  for (const [a, z] of spans) {
    const last = merged[merged.length - 1];
    if (last && chars.slice(flat(last[1]), flat(a)).every((ch) => /\s/.test(ch))) {
      if (flat(z) > flat(last[1])) last[1] = z;
    } else {
      merged.push([a, z]);
    }
  }
  let text = '';
  const rects = [];
  merged.forEach(([a, z], i) => {
    const got = select(lines, a, z);
    rects.push(...got.rects);
    if (i) text += lines[merged[i - 1][1].l].b === lines[a.l].b ? '…' : '\n';
    text += got.text;
  });
  return { rects, text };
}

export function textInside(lines, [x, y, w, h]) {
  const hit = lines.filter((l) => {
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    return cx > x && cx < x + w && cy > y && cy < y + h;
  });
  return join(hit.map((l) => ({ s: l.chars.join(''), b: l.b })));
}

// Every match of a query on one page: { text, at, rects }.
export function find(lines, query) {
  const needle = query.toLowerCase().replace(/\s+/g, '');
  if (!needle) return [];
  const map = [];
  let hay = '';
  lines.forEach((line, l) => line.chars.forEach((ch, c) => {
    if (/\s/.test(ch)) return;
    const low = ch.toLowerCase();
    hay += low;
    for (let k = 0; k < low.length; k++) map.push({ l, c });
  }));
  const hits = [];
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) {
    const a = map[i];
    const z = map[i + needle.length - 1];
    if (lines[a.l].b !== lines[z.l].b) continue;
    const { rects } = select(lines, a, { l: z.l, c: z.c + 1 });
    const [s, e] = blockRange(lines, a);
    const head = select(lines, s, a).text;
    const body = select(lines, a, { l: z.l, c: z.c + 1 }).text;
    const tail = select(lines, { l: z.l, c: z.c + 1 }, e).text;
    hits.push({ rects, head, body, tail });
  }
  return hits;
}
