// Reading screen: wires the page stage to notes, search and navigation.
import * as lib from './library.js';
import { putItem, dropItem, listItems, newId, dayOf, setDay, today } from './notesdoc.js';
import * as tl from './textlayout.js';
import { Viewer } from './viewer.js';
import { paintMarks, paintDraft, paintSelection, flash, selectionBar, markCard, swatches } from './marks.js';
import { h, icon, iconButton, toast } from './ui.js';
import { entryRow } from './entries.js';
import { bookSheet } from './booksheet.js';

const WIDE = matchMedia('(min-width: 1000px)');
const pref = {
  get: (k, d) => localStorage.getItem(`margin_${k}`) ?? d,
  set: (k, v) => localStorage.setItem(`margin_${k}`, v),
};

// Touch control for a range input: any point of the strip grabs it, and the page
// number shows above the finger. Mouse and keyboard keep the native behaviour.
function scrubber(slider) {
  const tip = h('div.scrub-tip', { hidden: true });
  const [min, max] = [+slider.min, +slider.max];
  let grab = null;

  const metrics = () => {
    const box = slider.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(slider).getPropertyValue('--thumb')) || 0;
    return { start: box.left + thumb / 2, span: box.width - thumb };
  };
  const thumbAt = () => {
    const { start, span } = metrics();
    return start + (max > min ? (slider.value - min) / (max - min) : 0) * span;
  };
  const follow = (cx) => {
    const { start, span } = metrics();
    const f = Math.min(1, Math.max(0, (cx - grab.offset - start) / span));
    slider.value = Math.round(min + f * (max - min));
    slider.dispatchEvent(new Event('input'));
    tip.textContent = slider.value;
    tip.style.left = `${thumbAt() - strip.getBoundingClientRect().left}px`;
  };
  const release = (commit) => {
    if (!grab) return;
    const { from } = grab;
    grab = null;
    tip.hidden = true;
    if (!commit) {
      slider.value = from;
      slider.dispatchEvent(new Event('input'));
    } else if (slider.value !== from) {
      slider.dispatchEvent(new Event('change'));
    }
  };
  const strip = h('div.scrub', {
    onpointerdown: (e) => {
      if (e.target === slider || grab) return;
      const away = e.clientX - thumbAt();
      grab = { id: e.pointerId, from: slider.value, offset: Math.abs(away) < 28 ? away : 0 };
      strip.setPointerCapture(e.pointerId);
      tip.hidden = false;
      follow(e.clientX);
    },
    onpointermove: (e) => { if (grab?.id === e.pointerId) follow(e.clientX); },
    onpointerup: (e) => { if (grab?.id === e.pointerId) release(true); },
    onpointercancel: (e) => { if (grab?.id === e.pointerId) release(false); },
  }, slider, tip);
  return strip;
}

export async function readerScreen(root, id, startPage) {
  const book = lib.books.get(id);
  if (!book) {
    location.replace('#/');
    return () => {};
  }
  let meta = book.meta;
  let notesDoc = await lib.loadNotes(id);
  const notes = () => notesDoc;
  let raw = null;
  const pages = new Map();
  let sel = null;
  let mode = 'read';
  let color = pref.get('color', 'y');
  let tab = 'marks';
  let viewer;
  let dead = false;

  // --- frame ----------------------------------------------------------------
  const title = h('button.book-title', { type: 'button', title: '這本書的設定', onclick: () => bookSheet(id) }, meta.title);
  const bmButton = iconButton('bookmark', '書籤', () => toggleBookmark());
  const panelButton = iconButton('list', '頁邊欄', () => togglePanel());
  const top = h('header.reader-top', {},
    iconButton('back', '回書架', () => { location.hash = '#/'; }),
    title,
    bmButton, panelButton);

  const stage = h('div.stage', { tabIndex: -1 });
  const veil = h('div.veil', {}, '打開書本');
  const float = h('div.float');
  const prev = h('button.edge.prev', { type: 'button', 'aria-label': '上一頁', onclick: () => viewer.turn(-viewer.dir) }, icon('left'));
  const next = h('button.edge.next', { type: 'button', 'aria-label': '下一頁', onclick: () => viewer.turn(viewer.dir) }, icon('right'));

  const slider = h('input.slider', {
    type: 'range', min: 1, max: meta.pages, value: 1, 'aria-label': '頁碼',
    oninput: (e) => { number.value = e.target.value; },
    onchange: (e) => viewer.goto(+e.target.value),
  });
  const number = h('input.page-number', {
    type: 'text', inputMode: 'numeric', value: '1', 'aria-label': '跳到第幾頁',
    onfocus: (e) => e.target.select(),
    onchange: (e) => {
      const n = parseInt(e.target.value, 10);
      if (n) viewer.goto(n);
      e.target.value = viewer.page;
      e.target.blur();
    },
  });
  const tool = (name, value, text) => h('button.tool', {
    type: 'button', title: text, 'aria-label': text, 'aria-pressed': 'false', 'data-mode': value,
    onclick: () => setMode(mode === value ? 'read' : value),
  }, icon(name));
  const palette = h('div.palette');
  const tools = h('div.tools', {}, palette, tool('pen', 'pen', '螢光筆'), tool('box', 'box', '框選畫面'));
  const view = h('div.view-tools', {},
    iconButton('spread', '單頁或雙頁', () => { configure({ spread: !viewer.spread }); }),
    iconButton('fit', '整頁或滿寬', () => { configure({ fit: viewer.fit === 'page' ? 'width' : 'page' }); }));
  const bottom = h('footer.reader-bottom', {},
    h('div.pager', {}, number, h('span.page-total', {}, `/ ${meta.pages}`)), scrubber(slider), view, tools);

  const panel = h('aside.panel', { 'aria-label': '頁邊欄' });
  const shell = h('div.reader', {}, top, h('div.desk', {}, h('div.stage-wrap', {}, stage, veil, prev, next, float), panel), bottom);
  root.replaceChildren(shell);
  if (WIDE.matches && pref.get('panel', '0') === '1') shell.classList.add('with-panel');

  // --- text -----------------------------------------------------------------
  function linesOf(n) {
    if (!pages.has(n)) {
      const size = viewer.doc.guess(n);
      pages.set(n, tl.layout(raw?.pages[n - 1] ?? [], size.h / size.w));
    }
    return pages.get(n);
  }

  async function refreshText() {
    try {
      const text = await lib.loadText(id);
      // Draft strokes point into the old text, so save them before it goes.
      saveDraft();
      raw = text;
      pages.clear();
    } catch (err) {
      toast(lib.explain(err));
    }
    if (!dead && tab === 'search') renderPanel();
  }

  const layerOf = (n) => viewer.current?.pages.find((p) => p.n === n)?.marks;
  const itemsOn = (n) => listItems(notes()).filter((it) => it.p === n);
  const paint = (pv) => {
    paintMarks(pv.marks, itemsOn(pv.n));
    paintDraft(pv.marks, draftOn(pv.n).rects, color);
  };

  function repaint() {
    for (const slide of viewer?.slides.values() ?? []) slide.pages.forEach(paint);
    if (sel) paintSelection(layerOf(sel.page) ?? h('div'), sel);
    bmButton.setAttribute('aria-pressed', String(isBookmarked()));
  }

  // --- selection --------------------------------------------------------------
  function setRange(page, a, b) {
    const got = tl.select(linesOf(page), a, b);
    sel = got.rects.length ? { page, a: got.start, b: got.end, from: a, rects: got.rects, text: got.text } : null;
    const layer = layerOf(page);
    if (layer) paintSelection(layer, sel);
  }

  function clearSelection() {
    if (sel) paintSelection(layerOf(sel.page) ?? h('div'), null);
    sel = null;
    hideFloat();
  }

  // --- marker draft -------------------------------------------------------------
  // Pen strokes pile up here until they are saved together as one highlight.
  let draft = [];

  function draftOn(page) {
    const ranges = draft.filter((s) => s.page === page).map((s) => s.range);
    return ranges.length ? tl.selectMany(linesOf(page), ranges) : { rects: [], text: '' };
  }

  function setDraft(strokes) {
    const touched = new Set([...draft, ...strokes].map((s) => s.page));
    const toggled = !draft.length !== !strokes.length;
    draft = strokes;
    for (const n of touched) {
      const layer = layerOf(n);
      if (layer) paintDraft(layer, draftOn(n).rects, color);
    }
    if (toggled) renderPalette();
  }

  const undoStroke = () => setDraft(draft.slice(0, -1));

  function dropDraft() {
    const old = draft;
    setDraft([]);
    toast('已取消這次的重點', { label: '復原', run: () => { if (mode === 'pen') setDraft([...old, ...draft]); } });
  }

  // One highlight per page, since a mark belongs to a single page.
  function saveDraft() {
    if (!draft.length) return;
    const marks = [...new Set(draft.map((s) => s.page))].sort((a, b) => a - b)
      .map((p) => ({ id: newId(), k: 'hl', p, r: draftOn(p).rects, t: draftOn(p).text, c: color }))
      .filter((m) => m.r.length);
    setDraft([]);
    if (marks.length) lib.editNotes(id, (d) => marks.forEach((m) => putItem(d, m)));
  }

  function selectBlock(spot) {
    const lines = linesOf(spot.page);
    const pos = tl.locate(lines, spot.x, spot.y);
    if (!pos) return false;
    clearSelection();
    setRange(spot.page, ...tl.blockRange(lines, pos));
    if (sel) sel.from = pos;
    return !!sel;
  }

  // The first page turn starts the book; turning onto the last page finishes it.
  // Jumps do not count, so a look at the back of the book records nothing.
  let before = null;
  function trackReading(n) {
    const step = before === null ? 0 : n - before;
    before = n;
    if (!step) return;
    if (!dayOf(notes(), 'started')) lib.editNotes(id, (d) => setDay(d, 'started', today()));
    const ending = step > 0 && step <= 2 && viewer.pagesOf(viewer.at).includes(meta.pages);
    if (!ending || dayOf(notes(), 'finished')) return;
    lib.editNotes(id, (d) => setDay(d, 'finished', today()));
    toast('讀完了，已記下今天的日期', { label: '復原', run: () => lib.editNotes(id, (d) => setDay(d, 'finished', '')) });
  }

  let dragging = null;
  const hooks = {
    page(n) {
      if (sel) clearSelection();
      hideFloat();
      slider.value = number.value = n;
      lib.setProgress(id, n);
      // After the progress, or the change would look like another device's page.
      trackReading(n);
      bmButton.setAttribute('aria-pressed', String(isBookmarked()));
      history.replaceState(null, '', `#/read/${id}/${n}`);
      if (tab === 'marks') renderPanel();
    },
    paint,
    motion: () => float.classList.add('moving'),
    settle() {
      float.classList.remove('moving');
      placeFloat();
    },
    hold(spot) {
      if (!raw) {
        toast(waitingText());
        return false;
      }
      hideFloat();
      if (!selectBlock(spot)) return false;
      dragging = { page: spot.page, from: sel.from, origin: spot };
      return true;
    },
    dragStart(spot, { handle }) {
      hideFloat();
      if (handle && sel) {
        dragging = { page: sel.page, from: handle === 'start' ? sel.b : sel.a, live: true };
        return true;
      }
      if (!spot) return false;
      if (mode === 'box') {
        clearSelection();
        dragging = { page: spot.page, box: spot };
        return true;
      }
      const lines = raw ? linesOf(spot.page) : [];
      const pos = tl.locate(lines, spot.x, spot.y, mode === 'pen' ? 300 : 120);
      if (mode === 'pen') {
        if (pos) dragging = { page: spot.page, pen: spot, kept: draft };
        else if (!raw) toast(waitingText());
        return true;
      }
      if (!pos) return false;
      clearSelection();
      dragging = { page: spot.page, from: pos, live: true };
      return true;
    },
    dragMove(cx, cy) {
      if (!dragging) return;
      const at = viewer.hit(cx, cy, dragging.page);
      if (!at) return;
      if (dragging.box) {
        const o = dragging.box;
        const rect = [Math.min(o.x, at.x), Math.min(o.y, at.y), Math.abs(o.x - at.x), Math.abs(o.y - at.y)].map(Math.round);
        sel = { page: at.page, rects: [rect], box: true };
        paintSelection(layerOf(at.page), sel);
        return;
      }
      if (dragging.pen) {
        const range = tl.stroke(linesOf(at.page), dragging.pen, at);
        setDraft([...dragging.kept, { page: at.page, range }]);
        return;
      }
      if (!dragging.live) {
        if (Math.hypot(cx - dragging.origin.cx, cy - dragging.origin.cy) < 14) return;
        dragging.live = true;
      }
      const pos = tl.locate(linesOf(at.page), at.x, at.y, Infinity);
      if (pos) setRange(at.page, dragging.from, pos);
    },
    dragEnd() {
      dragging = null;
      if (!sel) return;
      if (sel.box) {
        const [, , w, hh] = sel.rects[0];
        if (w < 150 || hh < 150) return clearSelection();
        return addMark(color);
      }
      showSelectionBar();
    },
    dragCancel() {
      if (dragging?.pen) setDraft(dragging.kept);
      dragging = null;
      clearSelection();
    },
    pick(spot) {
      if (spot && raw && selectBlock(spot)) showSelectionBar();
    },
    tap(spot) {
      if (sel) {
        clearSelection();
        return true;
      }
      if (float.firstChild) {
        hideFloat();
        return true;
      }
      // With a draft open, a tap fills in one missed character.
      if (draft.length) {
        const range = spot && tl.charAt(linesOf(spot.page), spot.x, spot.y, 120);
        if (range) setDraft([...draft, { page: spot.page, range }]);
        return true;
      }
      const hit = spot && markAt(spot);
      if (hit) {
        editMark(hit.id);
        return true;
      }
      if (mode === 'pen' && spot) {
        const pos = raw && tl.locate(linesOf(spot.page), spot.x, spot.y);
        if (pos) setDraft([{ page: spot.page, range: tl.blockRange(linesOf(spot.page), pos) }]);
        else if (!raw) toast(waitingText());
        return true;
      }
      return false;
    },
    blank: () => shell.classList.toggle('bare'),
  };

  function markAt({ page, x, y }) {
    const inside = ([rx, ry, rw, rh], pad) => x > rx - pad && x < rx + rw + pad && y > ry - pad && y < ry + rh + pad;
    const hits = itemsOn(page).filter((it) => it.r?.some((r) => inside(r, it.k === 'hl' ? 60 : 0)));
    const area = (it) => it.r.reduce((s, r) => s + r[2] * r[3], 0);
    return hits.sort((a, b) => area(a) - area(b))[0];
  }

  const waitingText = () => (meta.text === 'scan'
    ? '這本是掃描書，文字辨識還沒完成，先用框選'
    : '文字還在載入');

  // --- marks --------------------------------------------------------------------
  function addMark(c) {
    const { page, rects, text, box } = sel;
    const key = newId();
    const t = box ? (raw ? tl.textInside(linesOf(page), rects[0]) : '') : text;
    clearSelection();
    lib.editNotes(id, (d) => putItem(d, { id: key, k: box ? 'box' : 'hl', p: page, r: rects, t, c }));
    return key;
  }

  function editMark(key, focus) {
    const item = { id: key, ...notes().items[key] };
    if (!item.k || item.d) return;
    const card = markCard({
      item,
      focus,
      onchange: (patch) => {
        if (patch.c) setColor(patch.c);
        lib.editNotes(id, (d) => { if (!d.items[key]?.d) putItem(d, { ...d.items[key], id: key, ...patch }); });
        if (patch.c) card.querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-pressed', String(s.classList.contains(`c-${patch.c}`))));
      },
      ondelete: () => {
        const old = notes().items[key];
        hideFloat();
        lib.editNotes(id, (d) => dropItem(d, key));
        toast('已刪除', { label: '復原', run: () => lib.editNotes(id, (d) => putItem(d, { ...old, id: key })) });
      },
      onclose: () => hideFloat(),
    });
    showFloat(card, () => {
      const it = notes().items[key];
      return it?.r ? { page: it.p, rects: it.r } : null;
    });
  }

  function addMemo() {
    const key = newId();
    lib.editNotes(id, (d) => putItem(d, { id: key, k: 'memo', p: viewer.page, n: '' }));
    editMark(key, true);
  }

  const bookmarkId = () => `bm-${viewer.page}`;
  const isBookmarked = () => {
    const it = viewer && notes().items[bookmarkId()];
    return !!it && !it.d;
  };
  function toggleBookmark() {
    const key = bookmarkId();
    const page = viewer.page;
    const on = isBookmarked();
    lib.editNotes(id, (d) => (on ? dropItem(d, key) : putItem(d, { id: key, k: 'bm', p: page })));
  }

  // --- floating card ----------------------------------------------------------------
  let anchor = null;
  function showFloat(node, where) {
    hideFloat();
    anchor = where;
    float.replaceChildren(node);
    float.classList.toggle('is-card', node.classList.contains('card'));
    placeFloat();
  }

  function hideFloat() {
    if (!float.firstChild) return;
    // Blur first so that a pending edit fires its change event.
    if (float.contains(document.activeElement)) document.activeElement.blur();
    float.replaceChildren();
    anchor = null;
    sweepEmptyMemos();
  }

  function sweepEmptyMemos() {
    const empty = listItems(notes(), ['memo']).filter((it) => !it.n);
    if (empty.length) lib.editNotes(id, (d) => empty.forEach((it) => dropItem(d, it.id)));
  }

  function placeFloat() {
    const node = float.firstChild;
    if (!node) return;
    const spot = anchor?.();
    const page = spot && viewer.current?.pages.find((p) => p.n === spot.page);
    const area = float.parentElement.getBoundingClientRect();
    const docked = float.classList.contains('is-card') && area.width < 640;
    float.classList.toggle('docked', docked || !page);
    if (docked || !page) {
      float.style.transform = '';
      return;
    }
    const b = page.el.getBoundingClientRect();
    const y0 = Math.min(...spot.rects.map((r) => r[1]));
    const y1 = Math.max(...spot.rects.map((r) => r[1] + r[3]));
    const x0 = Math.min(...spot.rects.map((r) => r[0]));
    const x1 = Math.max(...spot.rects.map((r) => r[0] + r[2]));
    const box = { t: b.top - area.top + y0 / 1e4 * b.height, b: b.top - area.top + y1 / 1e4 * b.height };
    const mid = b.left - area.left + (x0 + x1) / 2e4 * b.width;
    const { offsetWidth: w, offsetHeight: hh } = node;
    const x = Math.max(8, Math.min(area.width - w - 8, mid - w / 2));
    let y = box.b + 14;
    if (y + hh > area.height - 8) y = box.t - hh - 14;
    y = Math.max(8, Math.min(area.height - hh - 8, y));
    float.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }

  function showSelectionBar() {
    if (!sel) return;
    const { text } = sel;
    showFloat(selectionBar({
      text,
      onmark: (c) => { setColor(c); addMark(c); },
      onnote: () => editMark(addMark(color), true),
    }), () => sel && { page: sel.page, rects: sel.rects });
  }

  // --- tools --------------------------------------------------------------------------
  function setMode(value) {
    saveDraft();
    mode = value;
    viewer.mode = value;
    clearSelection();
    hideFloat();
    shell.dataset.mode = value;
    tools.querySelectorAll('.tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === value)));
    renderPalette();
  }

  function setColor(c) {
    color = c;
    pref.set('color', c);
    if (draft.length) setDraft([...draft]);
    renderPalette();
  }

  function renderPalette() {
    const actions = draft.length
      ? h('div.draft-actions', {},
        h('button.bar-btn', { type: 'button', onclick: undoStroke }, '復原'),
        h('button.btn.primary', { type: 'button', onclick: saveDraft }, '儲存'))
      : h('span.palette-name', {}, lib.label(color));
    palette.replaceChildren(...(mode === 'read' ? [] : [swatches(color, setColor), actions]));
  }

  function configure(patch) {
    clearSelection();
    viewer.configure(patch);
    pref.set('spread', viewer.spread ? '1' : '0');
    pref.set('fit', viewer.fit);
    repaint();
  }

  // --- panel ---------------------------------------------------------------------------
  function togglePanel(force) {
    const open = shell.classList.toggle('with-panel', force);
    if (WIDE.matches) pref.set('panel', open ? '1' : '0');
    if (open) renderPanel();
  }

  function openTab(name) {
    tab = name;
    togglePanel(true);
    renderPanel();
    if (name === 'search') panel.querySelector('input')?.focus();
  }

  function jump(page, rects) {
    viewer.goto(page);
    if (!WIDE.matches) togglePanel(false);
    if (!rects?.length) return;
    const y0 = Math.min(...rects.map((r) => r[1]));
    const y1 = Math.max(...rects.map((r) => r[1] + r[3]));
    viewer.reveal(page, [0, y0, 0, y1 - y0]);
    const layer = layerOf(page);
    if (layer) flash(layer, rects);
  }

  let query = '';
  function renderPanel() {
    if (!shell.classList.contains('with-panel') || !viewer) return;
    const tabs = [['marks', '重點'], ['bm', '書籤'], ...(meta.outline?.length ? [['toc', '目錄']] : []), ['search', '搜尋']];
    const head = h('div.tabs', { role: 'tablist' }, tabs.map(([key, name]) => h('button.tab', {
      type: 'button', role: 'tab', 'aria-selected': String(tab === key), onclick: () => { tab = key; renderPanel(); },
    }, name)), h('span.fill'), h('span.narrow-only', {}, iconButton('close', '關閉', () => togglePanel(false))));
    const body = h('div.panel-body');
    const scroll = tab === panel.dataset.tab ? panel.querySelector('.panel-body')?.scrollTop : 0;

    if (tab === 'marks') {
      const items = listItems(notes(), ['hl', 'box', 'memo']);
      body.append(h('div.panel-actions', {},
        h('button.btn', { type: 'button', onclick: addMemo }, '寫本頁筆記'),
        h('a.btn', { href: `#/notes/${id}` }, '整理全部重點')));
      if (!items.length) body.append(h('p.empty', {}, emptyHint()));
      items.forEach((it) => body.append(entryRow(it, {
        here: viewer.pagesOf(viewer.at).includes(it.p),
        doc: viewer.doc,
        onopen: () => { jump(it.p, it.r); editMark(it.id); },
      })));
    } else if (tab === 'bm') {
      const items = listItems(notes(), ['bm']);
      if (!items.length) body.append(h('p.empty', {}, '按右上角的書籤圖示，就會記住這一頁。'));
      items.forEach((it) => body.append(h('div.bm-row', {},
        h('button.bm-go', { type: 'button', onclick: () => jump(it.p) }, h('span.page-tag', {}, it.p)),
        h('input.bm-name', {
          type: 'text', value: it.n ?? '', placeholder: '替這個書籤取名', 'aria-label': `第 ${it.p} 頁書籤名稱`,
          onchange: (e) => lib.editNotes(id, (d) => putItem(d, { ...d.items[it.id], id: it.id, n: e.target.value.trim() })),
        }),
        iconButton('close', '移除書籤', () => lib.editNotes(id, (d) => dropItem(d, it.id))))));
    } else if (tab === 'toc') {
      meta.outline.forEach(([name, p, depth]) => body.append(h('button.toc-row', {
        type: 'button', style: `padding-left:${14 + depth * 16}px`, onclick: () => jump(p),
      }, h('span', {}, name), h('span.page-tag', {}, p))));
    } else {
      const results = h('div.results');
      const input = h('input.search-input', {
        type: 'search', value: query, placeholder: '搜尋整本書', enterKeyHint: 'search',
        oninput: (e) => { query = e.target.value; clearTimeout(input.timer); input.timer = setTimeout(() => runSearch(results), 180); },
      });
      body.append(input, results);
      runSearch(results);
    }
    panel.dataset.tab = tab;
    panel.replaceChildren(head, body);
    body.scrollTop = scroll ?? 0;
  }

  const emptyHint = () => (matchMedia('(pointer: coarse)').matches
    ? '長按文字就能畫重點。點下方螢光筆後，也可以直接點一段話。'
    : '用滑鼠拖過文字就能畫重點，連點兩下會選取整段。');

  function runSearch(box) {
    if (!raw) return box.replaceChildren(h('p.empty', {}, waitingText()));
    if (!query.trim()) return box.replaceChildren();
    const rows = [];
    let total = 0;
    for (let n = 1; n <= meta.pages; n++) {
      for (const hit of tl.find(linesOf(n), query)) {
        total++;
        if (rows.length >= 200) continue;
        rows.push(h('button.hit', { type: 'button', onclick: () => jump(n, hit.rects) },
          h('span.page-tag', {}, n),
          h('span', {}, hit.head.slice(-14), h('mark', {}, hit.body), hit.tail.slice(0, 30))));
      }
    }
    box.replaceChildren(h('p.count', {}, total ? `找到 ${total} 處` : '沒有找到'), ...rows);
  }

  // --- events ----------------------------------------------------------------------------
  let offered = 0;
  const onNotes = async (e) => {
    if (e.detail !== id) return;
    notesDoc = await lib.loadNotes(id);
    if (dead || !viewer) return;
    const { p, u } = notesDoc.progress;
    if (p !== viewer.page && u !== offered) {
      offered = u;
      toast(`另一台裝置讀到第 ${p} 頁`, { label: '跳過去', run: () => viewer.goto(p) });
    }
    repaint();
    if (tab !== 'search' && !panel.contains(document.activeElement?.closest('input'))) renderPanel();
  };
  const onText = async (e) => {
    if (e.detail !== id) return;
    await refreshText();
    if (raw) toast('文字辨識完成，可以選字畫重點了');
  };
  const onBooks = () => {
    const now = lib.books.get(id);
    if (!now) {
      location.hash = '#/';
      return;
    }
    if (now.meta.u === meta.u) return;
    const turned = !!now.meta.rtl !== !!meta.rtl;
    meta = now.meta;
    title.textContent = meta.title;
    if (turned) configure({ rtl: !!meta.rtl });
  };
  const onKey = (e) => {
    if (e.target.closest('input:not([type=range]), textarea, dialog')) {
      if (e.key === 'Escape' && float.contains(e.target)) hideFloat();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
      e.preventDefault();
      return openTab('search');
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'c' && sel?.text) {
      navigator.clipboard?.writeText(sel.text).then(() => toast('已複製'));
      return;
    }
    if (draft.length) {
      const undo = (e.ctrlKey || e.metaKey) && e.key === 'z';
      const run = undo ? undoStroke : { Enter: saveDraft, Escape: dropDraft }[e.key];
      if (run && !(e.key === 'Enter' && e.target.closest('button'))) {
        e.preventDefault();
        return run();
      }
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const actions = {
      ArrowRight: () => viewer.turn(viewer.dir), ArrowLeft: () => viewer.turn(-viewer.dir),
      ArrowDown: () => viewer.turn(1), ArrowUp: () => viewer.turn(-1),
      PageDown: () => viewer.turn(1), PageUp: () => viewer.turn(-1), ' ': () => viewer.turn(e.shiftKey ? -1 : 1),
      Home: () => viewer.goto(1), End: () => viewer.goto(meta.pages),
      '+': () => viewer.zoomBy(1.25), '=': () => viewer.zoomBy(1.25), '-': () => viewer.zoomBy(0.8),
      b: toggleBookmark, h: () => setMode(mode === 'pen' ? 'read' : 'pen'), r: () => setMode(mode === 'box' ? 'read' : 'box'),
      n: addMemo, '/': () => openTab('search'),
      Escape: () => { if (sel || float.firstChild) { clearSelection(); hideFloat(); } else setMode('read'); },
    };
    if (e.target.closest('button') && e.key === ' ') return;
    if (actions[e.key]) {
      e.preventDefault();
      actions[e.key]();
    }
  };
  lib.bus.addEventListener('notes', onNotes);
  lib.bus.addEventListener('text', onText);
  lib.bus.addEventListener('books', onBooks);
  addEventListener('keydown', onKey);

  const leave = () => {
    hideFloat();
    saveDraft();
    dead = true;
    lib.bus.removeEventListener('notes', onNotes);
    lib.bus.removeEventListener('text', onText);
    lib.bus.removeEventListener('books', onBooks);
    removeEventListener('keydown', onKey);
    viewer?.destroy();
    viewer?.doc.close();
  };

  // --- open --------------------------------------------------------------------------------
  let warned = 0;
  const onError = (err) => {
    if (dead) return;
    veil.textContent = lib.explain(err);
    if (Date.now() - warned > 15000) toast(lib.explain(err));
    warned = Date.now();
  };
  (async () => {
    try {
      const pdf = await lib.openDoc(id, onError);
      if (dead) return pdf.close();
      const page = Math.min(meta.pages, Math.max(1, startPage || notes().progress.p || 1));
      await pdf.size(page);
      if (dead) return pdf.close();
      viewer = new Viewer(stage, pdf, hooks);
      viewer.at = page - 1;
      viewer.rtl = !!meta.rtl;
      viewer.fit = pref.get('fit', 'page');
      if (WIDE.matches && pref.get('spread', '0') === '1') {
        viewer.spread = true;
        viewer.at = viewer.spreadOf(page);
      }
      viewer.resize();
      veil.remove();
      setMode('read');
      repaint();
      renderPanel();
      refreshText();
    } catch (err) {
      if (!dead) veil.textContent = lib.explain(err);
    }
  })();
  return leave;
}
