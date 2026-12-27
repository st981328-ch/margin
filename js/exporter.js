// Markdown export. Pure apart from the label lookup passed in.
const quote = (text) => text.split('\n').map((l) => `> ${l}`).join('\n');

export function toMarkdown(meta, items, { by, label, colors, days }) {
  const one = (it, heading) => {
    const out = [];
    if (heading) out.push(`**p. ${it.p}**`);
    if (it.k === 'box') out.push(quote(`（框選畫面）${it.t ? `\n${it.t}` : ''}`));
    else if (it.t) out.push(quote(it.t));
    if (it.n) out.push(it.n);
    return out.join('\n\n');
  };
  const lines = [`# ${meta.title}`];
  if (meta.author) lines.push(meta.author);
  if (days) lines.push(days);
  if (by === 'color') {
    for (const c of colors) {
      const group = items.filter((it) => it.c === c);
      if (group.length) lines.push(`## ${label(c)}`, ...group.map((it) => one(it, true)));
    }
    const memos = items.filter((it) => !it.c);
    if (memos.length) lines.push('## 頁面筆記', ...memos.map((it) => one(it, true)));
  } else {
    let page = 0;
    for (const it of items) {
      if (it.p !== page) lines.push(`## p. ${page = it.p}`);
      lines.push(one(it, false));
    }
  }
  return `${lines.join('\n\n')}\n`;
}
