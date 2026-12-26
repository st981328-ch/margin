// PDF access on top of pdf.js. Bytes are pulled in ranges, so a large book
// never has to sit in memory as a whole.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';

const VENDOR = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = `${VENDOR}pdf.worker.min.mjs`;

const COARSE = matchMedia('(pointer: coarse)').matches;
const MAX_PIXELS = COARSE ? 8e6 : 16e6;
const CACHE_PIXELS = COARSE ? 24e6 : 80e6;

class Ranges extends pdfjs.PDFDataRangeTransport {
  constructor(size, read, onError) {
    super(size, null);
    this.read = read;
    this.onError = onError;
  }

  async requestDataRange(begin, end) {
    for (let attempt = 0; !this.stopped; attempt++) {
      try {
        const bytes = await this.read(begin, end);
        if (!this.stopped) this.onDataRange(begin, bytes);
        return;
      } catch (err) {
        this.onError?.(err);
        await new Promise((r) => setTimeout(r, Math.min(15000, 1000 * 2 ** attempt)));
      }
    }
  }

  abort() {
    this.stopped = true;
  }
}

export class PdfDoc {
  static async open(size, read, onError) {
    const range = new Ranges(size, read, onError);
    const task = pdfjs.getDocument({
      range,
      length: size,
      rangeChunkSize: 1 << 18,
      disableAutoFetch: true,
      disableStream: true,
      cMapUrl: `${VENDOR}cmaps/`,
      standardFontDataUrl: `${VENDOR}standard_fonts/`,
      wasmUrl: `${VENDOR}wasm/`,
      iccUrl: `${VENDOR}iccs/`,
    });
    return new PdfDoc(await task.promise, task, range);
  }

  constructor(pdf, task, range) {
    this.pdf = pdf;
    this.task = task;
    this.range = range;
    this.count = pdf.numPages;
    this.sizes = new Map();
    this.cache = new Map();
    this.jobs = new Map();
  }

  async size(n) {
    if (!this.sizes.has(n)) {
      const { width, height } = (await this.pdf.getPage(n)).getViewport({ scale: 1 });
      this.sizes.set(n, { w: width, h: height });
    }
    return this.sizes.get(n);
  }

  guess(n) {
    return this.sizes.get(n) ?? this.sizes.values().next().value ?? { w: 3, h: 4 };
  }

  // Canvas showing page n about `width` device pixels wide.
  async render(n, width) {
    const { w, h } = await this.size(n);
    const scale = Math.min(width / w, Math.sqrt(MAX_PIXELS / (w * h)));
    const key = `${n}@${Math.round(w * scale)}`;
    if (this.cache.has(key)) {
      const hit = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    if (!this.jobs.has(key)) {
      const job = this.draw(n, scale).then((canvas) => {
        this.cache.set(key, canvas);
        this.trim();
        return canvas;
      }).finally(() => this.jobs.delete(key));
      this.jobs.set(key, job);
    }
    return this.jobs.get(key);
  }

  async draw(n, scale) {
    const page = await this.pdf.getPage(n);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    page.cleanup();
    return canvas;
  }

  trim() {
    let total = 0;
    for (const c of this.cache.values()) total += c.width * c.height;
    for (const [key, c] of this.cache) {
      if (total <= CACHE_PIXELS) break;
      if (c.isConnected) continue;
      total -= c.width * c.height;
      this.cache.delete(key);
      c.width = c.height = 0;
    }
  }

  // Cropped region (1/10000 units) as a data URL.
  async crop(n, [x, y, w, h], width = 640) {
    const size = await this.size(n);
    const scale = Math.min(4, width / (size.w * w / 10000));
    const page = await this.pdf.getPage(n);
    const viewport = page.getViewport({
      scale, offsetX: -size.w * scale * x / 10000, offsetY: -size.h * scale * y / 10000,
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(size.w * scale * w / 10000));
    canvas.height = Math.max(1, Math.round(size.h * scale * h / 10000));
    await page.render({ canvas, viewport }).promise;
    const url = canvas.toDataURL('image/jpeg', 0.85);
    canvas.width = canvas.height = 0;
    return url;
  }

  // Embedded text of one page as raw layout lines.
  async text(n) {
    const page = await this.pdf.getPage(n);
    const view = page.getViewport({ scale: 1 });
    const { items, styles } = await page.getTextContent();
    const lines = [];
    let cur = null;
    for (const it of items) {
      if (!it.str?.trim()) {
        if (cur && it.str) cur.space = true;
        continue;
      }
      const m = pdfjs.Util.transform(view.transform, it.transform);
      const size = Math.hypot(m[2], m[3]);
      const style = styles[it.fontName] ?? {};
      if (!size) continue;
      if (style.vertical) {
        cur = null;
        lines.push({ t: it.str, x: m[4] - size / 2, y: m[5], w: size, h: Math.abs(it.height) || size * it.str.length, v: 1 });
        continue;
      }
      if (Math.abs(m[1]) > Math.abs(m[0]) * 0.1) continue;
      const box = { t: it.str, x: m[4], y: m[5] - size * (style.ascent || 0.85), w: it.width, h: size };
      const gap = cur ? box.x - cur.x - cur.w : Infinity;
      if (cur && Math.abs(box.y + box.h - cur.y - cur.h) < size * 0.4 && gap > -size * 0.3 && gap < size * 1.2) {
        const latin = /[\x21-\u024f]$/.test(cur.t) && /^[\x21-\u024f]/.test(box.t);
        cur.t += (latin && (cur.space || gap > size * 0.18) ? ' ' : '') + box.t;
        const bottom = Math.max(cur.y + cur.h, box.y + box.h);
        cur.y = Math.min(cur.y, box.y);
        cur.h = bottom - cur.y;
        cur.w = box.x + box.w - cur.x;
        cur.space = false;
      } else {
        cur = box;
        lines.push(cur);
      }
    }
    page.cleanup();
    const u = (v, full) => Math.round(v / full * 10000);
    return lines.map((l) => {
      const raw = [l.t.trim(), u(l.x, view.width), u(l.y, view.height), u(l.w, view.width), u(l.h, view.height)];
      return l.v ? [...raw, 1] : raw;
    });
  }

  async outline() {
    const out = [];
    const walk = async (nodes, depth) => {
      for (const node of nodes ?? []) {
        try {
          const dest = typeof node.dest === 'string' ? await this.pdf.getDestination(node.dest) : node.dest;
          if (dest) {
            const ref = dest[0];
            const p = typeof ref === 'object' ? await this.pdf.getPageIndex(ref) + 1 : ref + 1;
            out.push([node.title.trim(), p, depth]);
          }
        } catch { /* a broken entry should not hide the rest */ }
        if (depth < 3) await walk(node.items, depth + 1);
      }
    };
    await walk(await this.pdf.getOutline(), 0);
    return out;
  }

  async title() {
    const { info } = await this.pdf.getMetadata().catch(() => ({ info: {} }));
    return info?.Title?.trim() ?? '';
  }

  close() {
    this.range.abort();
    this.task.destroy();
    for (const c of this.cache.values()) c.width = c.height = 0;
    this.cache.clear();
  }
}
