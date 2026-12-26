// Paged stage: swipe, pinch, wheel and keyboard-driven page turning.
// It knows nothing about notes; the reader supplies hooks.
const COARSE = matchMedia('(pointer: coarse)').matches;
const HOLD_MS = 380;
const DOUBLE_MS = 260;
const SLOP = 7;
const MAX_ZOOM = 6;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Viewer {
  constructor(root, doc, hooks) {
    this.root = root;
    this.doc = doc;
    this.hooks = hooks;
    this.slides = new Map();
    this.pointers = new Map();
    this.at = 0;
    this.spread = false;
    this.fit = 'page';
    this.rtl = false;
    this.mode = 'read';
    this.track = document.createElement('div');
    this.track.className = 'track';
    root.append(this.track);
    const on = (type, fn, opt) => root.addEventListener(type, fn, opt);
    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e));
    on('pointercancel', (e) => this.up(e, true));
    on('wheel', (e) => this.wheel(e), { passive: false });
    on('contextmenu', (e) => { if (COARSE) e.preventDefault(); });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(root);
  }

  destroy() {
    this.dead = true;
    this.observer.disconnect();
    clearTimeout(this.holdTimer);
    clearTimeout(this.tapTimer);
    clearTimeout(this.sharpTimer);
    this.track.remove();
  }

  // --- spreads ------------------------------------------------------------
  get last() { return this.spread ? Math.floor(this.doc.count / 2) : this.doc.count - 1; }
  spreadOf(page) { return this.spread ? Math.floor(page / 2) : page - 1; }
  pagesOf(s) {
    if (!this.spread) return [s + 1];
    const pages = [s * 2, s * 2 + 1].filter((p) => p >= 1 && p <= this.doc.count);
    return this.rtl ? pages.reverse() : pages;
  }
  get page() { return Math.min(...this.pagesOf(this.at)); }
  get current() { return this.slides.get(this.at); }
  get dir() { return this.rtl ? -1 : 1; }

  configure({ spread, fit, rtl }) {
    const page = this.page;
    this.spread = spread ?? this.spread;
    this.fit = fit ?? this.fit;
    this.rtl = rtl ?? this.rtl;
    this.reset(page);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.root;
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w;
    this.h = h;
    this.reset(this.page);
  }

  reset(page) {
    for (const slide of this.slides.values()) slide.el.remove();
    this.slides.clear();
    if (this.w) this.show(this.spreadOf(page));
  }

  goto(page) {
    this.show(this.spreadOf(clamp(page, 1, this.doc.count)));
  }

  show(s) {
    this.at = clamp(s, 0, this.last);
    this.track.style.transition = 'none';
    this.track.style.transform = 'translate3d(0,0,0)';
    for (const [key, slide] of this.slides) {
      if (Math.abs(key - this.at) > 1) {
        slide.el.remove();
        this.slides.delete(key);
      }
    }
    for (const k of [this.at, this.at + 1, this.at - 1]) {
      if (k < 0 || k > this.last) continue;
      const slide = this.slides.get(k) ?? this.build(k);
      slide.el.style.left = `${(k - this.at) * this.dir * 100}%`;
      if (k !== this.at && slide.z !== 1) this.place(slide, true);
    }
    this.hooks.page?.(this.page);
    this.hooks.settle?.();
  }

  build(k) {
    const el = document.createElement('div');
    el.className = 'slide';
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    el.append(sheet);
    const slide = { el, sheet, z: 1, x: 0, y: 0, pages: [] };
    for (const n of this.pagesOf(k)) {
      const page = document.createElement('div');
      page.className = 'page';
      page.dataset.page = n;
      const image = document.createElement('div');
      image.className = 'page-image';
      const marks = document.createElement('div');
      marks.className = 'page-marks';
      page.append(image, marks);
      sheet.append(page);
      slide.pages.push({ n, el: page, image, marks });
    }
    this.slides.set(k, slide);
    this.track.append(el);
    this.measure(slide);
    this.place(slide, true);
    slide.pages.forEach((pv) => {
      this.hooks.paint?.(pv);
      this.doc.size(pv.n).then(() => {
        if (this.slides.get(k) !== slide) return;
        this.measure(slide);
        this.place(slide, slide.z === 1);
        this.sharpen(slide);
      }).catch(() => {});
    });
    return slide;
  }

  // Page boxes at zoom 1.
  measure(slide) {
    const sizes = slide.pages.map((p) => this.doc.guess(p.n));
    const pad = this.w > 700 ? 20 : 0;
    const tall = Math.max(...sizes.map((s) => s.h));
    const wide = sizes.reduce((sum, s) => sum + s.w * tall / s.h, 0);
    const byWidth = (this.w - pad * 2) / wide;
    const unit = this.fit === 'width' ? Math.min(byWidth, 1400 / wide) : Math.min(byWidth, (this.h - pad * 2) / tall);
    slide.w = wide * unit;
    slide.h = tall * unit;
    slide.pages.forEach((p, i) => {
      p.w = sizes[i].w * tall / sizes[i].h * unit;
      p.el.style.width = `${p.w}px`;
      p.el.style.height = `${slide.h}px`;
    });
  }

  place(slide, home) {
    if (home) {
      slide.z = 1;
      slide.x = slide.y = 0;
    }
    const [w, h] = [slide.w * slide.z, slide.h * slide.z];
    slide.x = w <= this.w ? (this.w - w) / 2 : clamp(slide.x, this.w - w, 0);
    slide.y = h <= this.h ? (this.h - h) / 2 : clamp(slide.y, this.h - h, 0);
    slide.sheet.style.transform = `translate(${slide.x}px,${slide.y}px) scale(${slide.z})`;
  }

  async sharpen(slide) {
    const dpr = Math.min(devicePixelRatio || 1, 3);
    for (const p of slide.pages) {
      try {
        const canvas = await this.doc.render(p.n, Math.ceil(p.w * slide.z * dpr));
        if (this.dead || !slide.el.isConnected) return;
        if (p.image.firstChild !== canvas) p.image.replaceChildren(canvas);
        p.el.classList.add('ready');
      } catch (err) {
        if (!this.dead) console.warn('render failed', p.n, err);
      }
    }
  }

  sharpenSoon() {
    clearTimeout(this.sharpTimer);
    this.sharpTimer = setTimeout(() => {
      if (this.current) this.sharpen(this.current);
      this.hooks.settle?.();
    }, 180);
  }

  zoomAt(z, cx, cy) {
    const s = this.current;
    if (!s) return;
    const box = this.root.getBoundingClientRect();
    const [px, py] = [cx - box.left, cy - box.top];
    const next = clamp(z, 1, MAX_ZOOM);
    s.x = px - (px - s.x) * next / s.z;
    s.y = py - (py - s.y) * next / s.z;
    s.z = next;
    this.place(s);
    this.hooks.motion?.();
    this.sharpenSoon();
  }

  zoomBy(f) {
    const box = this.root.getBoundingClientRect();
    this.zoomAt(this.current.z * f, box.left + this.w / 2, box.top + this.h / 2);
  }

  // Scroll so that a region of the current spread is on screen.
  reveal(page, [, y, , h]) {
    const s = this.current;
    if (!s || !s.pages.some((p) => p.n === page) || s.h * s.z <= this.h) return;
    s.y = this.h / 2 - (y + h / 2) / 10000 * s.h * s.z;
    this.place(s);
    this.hooks.settle?.();
  }

  // --- turning ------------------------------------------------------------
  turn(step) {
    if (this.turning) return;
    const to = this.at + step;
    if (to < 0 || to > this.last) return this.slideTo(0);
    this.slideTo(step, () => this.show(to));
  }

  slideTo(step, done) {
    this.turning = true;
    this.hooks.motion?.();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.track.style.transition = still ? 'none' : 'transform .24s cubic-bezier(.2,.8,.3,1)';
    this.track.style.transform = `translate3d(${-step * this.dir * 100}%,0,0)`;
    setTimeout(() => {
      this.turning = false;
      if (this.dead) return;
      done ? done() : this.hooks.settle?.();
    }, still ? 0 : 250);
  }

  // --- input --------------------------------------------------------------
  // Which page a client point falls on, in 1/10000 page units.
  hit(cx, cy, only) {
    const pages = this.current?.pages ?? [];
    for (const p of only ? pages.filter((q) => q.n === only) : pages) {
      const b = p.el.getBoundingClientRect();
      if (!only && (cx < b.left || cx > b.right || cy < b.top || cy > b.bottom)) continue;
      return {
        page: p.n, cx, cy,
        x: clamp((cx - b.left) / b.width * 10000, 0, 10000),
        y: clamp((cy - b.top) / b.height * 10000, 0, 10000),
      };
    }
    return null;
  }

  down(e) {
    if (e.button > 0 || this.turning) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.root.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    clearTimeout(this.holdTimer);

    if (this.pointers.size === 2) {
      if (this.act === 'mark') this.hooks.dragCancel?.();
      this.act = 'pinch';
      this.pinch = this.span();
      this.track.style.transform = 'translate3d(0,0,0)';
      return;
    }
    if (this.pointers.size > 2) return;

    this.start = { x: e.clientX, y: e.clientY, t: e.timeStamp, type: e.pointerType };
    this.act = 'press';
    const handle = e.target.closest?.('[data-handle]');
    const spot = this.hit(e.clientX, e.clientY);
    if (handle) {
      this.act = 'mark';
      this.hooks.dragStart?.(spot, { handle: handle.dataset.handle });
      return;
    }
    if (e.pointerType === 'touch' && this.mode === 'read' && spot) {
      this.holdTimer = setTimeout(() => {
        if (this.act !== 'press') return;
        this.act = this.hooks.hold?.(spot) ? 'mark' : 'idle';
        if (this.act === 'mark') navigator.vibrate?.(8);
      }, HOLD_MS);
    }
  }

  move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    p.x = e.clientX;
    p.y = e.clientY;
    const s = this.current;
    if (!s) return;

    if (this.act === 'pinch') {
      if (this.pointers.size < 2) return;
      const now = this.span();
      s.x += now.x - this.pinch.x;
      s.y += now.y - this.pinch.y;
      this.zoomAt(s.z * now.d / this.pinch.d, now.x, now.y);
      this.pinch = now;
      return;
    }
    if (this.act === 'mark') {
      this.hooks.dragMove?.(e.clientX, e.clientY);
      return;
    }
    const [tx, ty] = [e.clientX - this.start.x, e.clientY - this.start.y];
    if (this.act === 'press') {
      if (Math.hypot(tx, ty) < SLOP) return;
      clearTimeout(this.holdTimer);
      const draws = this.mode !== 'read' || this.start.type !== 'touch';
      const from = this.hit(this.start.x, this.start.y);
      if (draws && from && this.hooks.dragStart?.(from, {})) {
        this.act = 'mark';
        this.hooks.dragMove?.(e.clientX, e.clientY);
        return;
      }
      const pannable = s.w * s.z > this.w + 1 || (s.h * s.z > this.h + 1 && Math.abs(ty) > Math.abs(tx));
      this.act = pannable ? 'pan' : this.start.type === 'touch' ? 'swipe' : 'idle';
      this.track.style.transition = 'none';
      this.hooks.motion?.();
    }
    if (this.act === 'pan') {
      s.x += dx;
      s.y += dy;
      this.place(s);
    } else if (this.act === 'swipe') {
      const step = tx * this.dir < 0 ? 1 : -1;
      const blocked = this.at + step < 0 || this.at + step > this.last;
      this.track.style.transform = `translate3d(${blocked ? tx / 4 : tx}px,0,0)`;
    }
  }

  up(e, cancelled) {
    if (!this.pointers.delete(e.pointerId)) return;
    clearTimeout(this.holdTimer);
    const act = this.act;
    if (act === 'pinch') {
      if (this.pointers.size) return;
      this.act = null;
      this.sharpenSoon();
      return;
    }
    this.act = null;
    if (act === 'mark') {
      cancelled ? this.hooks.dragCancel?.() : this.hooks.dragEnd?.();
    } else if (act === 'swipe') {
      const dx = e.clientX - this.start.x;
      const speed = Math.abs(dx) / Math.max(1, e.timeStamp - this.start.t);
      if (!cancelled && (Math.abs(dx) > this.w * 0.22 || (speed > 0.35 && Math.abs(dx) > 24))) {
        this.turn(dx * this.dir < 0 ? 1 : -1);
      } else {
        this.slideTo(0);
      }
    } else if (act === 'pan') {
      this.sharpenSoon();
    } else if (act === 'press' && !cancelled) {
      this.tap(e);
    }
  }

  tap(e) {
    const { clientX: cx, clientY: cy, pointerType: type } = e;
    const spot = this.hit(cx, cy);
    const again = this.lastTap && e.timeStamp - this.lastTap.t < DOUBLE_MS
      && Math.hypot(cx - this.lastTap.x, cy - this.lastTap.y) < 30;
    this.lastTap = again ? null : { t: e.timeStamp, x: cx, y: cy };
    clearTimeout(this.tapTimer);
    if (again) {
      if (type !== 'touch') return this.hooks.pick?.(spot);
      if (this.current.z > 1.05) {
        this.place(this.current, true);
        return this.sharpenSoon();
      }
      return this.zoomAt(2.2, cx, cy);
    }
    if (this.hooks.tap?.(spot, type)) {
      this.lastTap = null;
      return;
    }
    if (type !== 'touch' || this.mode !== 'read') return;
    const f = (cx - this.root.getBoundingClientRect().left) / this.w;
    if (this.current.z === 1 && (f < 0.2 || f > 0.8)) {
      this.lastTap = null;
      return this.turn((f > 0.8 ? 1 : -1) * this.dir);
    }
    this.tapTimer = setTimeout(() => this.hooks.blank?.(), DOUBLE_MS);
  }

  span() {
    const [a, b] = [...this.pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  wheel(e) {
    e.preventDefault();
    const s = this.current;
    if (!s || this.turning) return;
    const unit = e.deltaMode ? 30 : 1;
    if (e.ctrlKey || e.metaKey) {
      this.zoomAt(s.z * Math.exp(-clamp(e.deltaY * unit, -60, 60) / 180), e.clientX, e.clientY);
      return;
    }
    const [dx, dy] = [e.deltaX * unit, e.deltaY * unit];
    const [ox, oy] = [s.x, s.y];
    s.x -= dx;
    s.y -= dy;
    this.place(s);
    if (Math.abs(s.x - ox) > 0.5 || Math.abs(s.y - oy) > 0.5) {
      this.wheelSum = 0;
      this.wheelHeld = e.timeStamp;
      this.hooks.motion?.();
      this.sharpenSoon();
      return;
    }
    // Leftover momentum from scrolling a tall page should not turn it.
    // Mouse notches have no momentum, so they only wait out a short pause.
    const notch = Math.abs(dy) >= 100;
    if (e.timeStamp - (this.wheelHeld ?? -1e4) < (notch ? 350 : 220)) {
      if (!notch) this.wheelHeld = e.timeStamp;
      return;
    }
    if (e.timeStamp - (this.wheelLast ?? 0) > 200) this.wheelSum = 0;
    this.wheelLast = e.timeStamp;
    this.wheelSum += Math.abs(dy) >= Math.abs(dx) ? dy : dx * this.dir;
    if (Math.abs(this.wheelSum) < 60) return;
    this.turn(this.wheelSum > 0 ? 1 : -1);
    this.wheelSum = 0;
    this.wheelHeld = e.timeStamp + 250;
  }
}
