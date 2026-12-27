// Takes a spine out of a photo: the reader marks its four corners, and the
// slanted shape is straightened into a flat strip.
import * as lib from './library.js';
import { h, sheet, toast } from './ui.js';

const MAX_SIDE = 2600;
const HEIGHT = 1300;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Corners run top left, top right, bottom right, bottom left, in photo pixels.
const ratioOf = ([a, b, c, d]) => (gap(a, b) + gap(d, c)) / (gap(a, d) + gap(b, c));

// Projective map from the unit square to the marked corners.
function projection([a, b, c, d]) {
  const [dx1, dx2, sx] = [b.x - c.x, d.x - c.x, a.x - b.x + c.x - d.x];
  const [dy1, dy2, sy] = [b.y - c.y, d.y - c.y, a.y - b.y + c.y - d.y];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const k = (dx1 * sy - sx * dy1) / det;
  return (u, v) => {
    const w = g * u + k * v + 1;
    return [
      ((b.x - a.x + g * b.x) * u + (d.x - a.x + k * d.x) * v + a.x) / w,
      ((b.y - a.y + g * b.y) * u + (d.y - a.y + k * d.y) * v + a.y) / w,
    ];
  };
}

export function flatten(photo, corners, height = HEIGHT) {
  const width = clamp(Math.round(height * ratioOf(corners)), 12, height);
  const { width: pw, height: ph } = photo;
  const from = photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, pw, ph).data;
  const out = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = out.getContext('2d');
  const image = ctx.createImageData(width, height);
  const at = projection(corners);
  // Enough samples per output pixel to cover the photo pixels it stands for.
  const n = clamp(Math.ceil(gap(corners[0], corners[3]) / height), 1, 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let s = 0; s < n * n; s++) {
        const [px, py] = at((x + (s % n + 0.5) / n) / width, (y + (Math.floor(s / n) + 0.5) / n) / height);
        const fx = clamp(px - 0.5, 0, pw - 1.001);
        const fy = clamp(py - 0.5, 0, ph - 1.001);
        const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
        const [tx, ty] = [fx - ix, fy - iy];
        const i = (iy * pw + ix) * 4;
        for (let k = 0; k < 3; k++) {
          sum[k] += (from[i + k] * (1 - tx) + from[i + 4 + k] * tx) * (1 - ty)
            + (from[i + pw * 4 + k] * (1 - tx) + from[i + pw * 4 + 4 + k] * tx) * ty;
        }
      }
      const o = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) image.data[o + k] = sum[k] / (n * n);
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return out;
}

// A shape that folds over itself or is almost flat cannot be straightened.
function usable(q) {
  const turns = q.map((p, i) => {
    const [b, c] = [q[(i + 1) % 4], q[(i + 2) % 4]];
    return (b.x - p.x) * (c.y - b.y) - (b.y - p.y) * (c.x - b.x);
  });
  return turns.every((t) => t > 0) && gap(q[0], q[3]) > 40 && ratioOf(q) < 0.6;
}

async function load(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const f = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const photo = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * f), height: Math.round(img.height * f) });
  photo.getContext('2d').drawImage(img, 0, 0, photo.width, photo.height);
  return photo;
}

function turned(photo) {
  const out = Object.assign(document.createElement('canvas'), { width: photo.height, height: photo.width });
  const ctx = out.getContext('2d');
  ctx.translate(out.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(photo, 0, 0);
  return out;
}

export async function spineSheet(id, file) {
  let photo;
  try {
    photo = await load(file);
  } catch {
    toast('這張照片讀不出來，換一張試試');
    return;
  }
  let corners;
  const frame = h('div.quad');
  const result = h('div.spine-result');
  const save = h('button.btn.primary', { type: 'button' }, '用這條書背');
  const lens = Object.assign(document.createElement('canvas'), { width: 240, height: 240, className: 'lens', hidden: true });
  const outline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  outline.append(shape);

  const names = ['左上角', '右上角', '右下角', '左下角'];
  const handles = names.map((name, i) => {
    const el = h('button.corner', {
      type: 'button', 'aria-label': name,
      onpointerdown: (e) => {
        const box = frame.getBoundingClientRect();
        const f = photo.width / box.width;
        const from = { ...corners[i] };
        const [sx, sy] = [e.clientX, e.clientY];
        el.setPointerCapture(e.pointerId);
        e.preventDefault();
        el.focus({ preventScroll: true });
        el.onpointermove = (m) => put(i, from.x + (m.clientX - sx) * f, from.y + (m.clientY - sy) * f);
        el.onpointerup = el.onpointercancel = () => {
          el.onpointermove = el.onpointerup = el.onpointercancel = null;
          lens.hidden = true;
          preview();
        };
        put(i, from.x, from.y);
      },
      onkeydown: (e) => {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (!step) return;
        e.preventDefault();
        put(i, corners[i].x + step[0] * (e.shiftKey ? 10 : 1), corners[i].y + step[1] * (e.shiftKey ? 10 : 1));
        lens.hidden = true;
        preview();
      },
    });
    return el;
  });

  function draw() {
    corners.forEach((c, i) => {
      handles[i].style.left = `${c.x / photo.width * 100}%`;
      handles[i].style.top = `${c.y / photo.height * 100}%`;
    });
    shape.setAttribute('points', corners.map((c) => `${c.x},${c.y}`).join(' '));
  }

  function put(i, x, y) {
    corners[i] = { x: clamp(x, 0, photo.width), y: clamp(y, 0, photo.height) };
    draw();
    // The finger hides the corner, so show it enlarged on the far side.
    const { x: cx, y: cy } = corners[i];
    const reach = Math.max(photo.width, photo.height) * 0.035;
    const ctx = lens.getContext('2d');
    ctx.fillStyle = '#888';
    ctx.fillRect(0, 0, 240, 240);
    ctx.drawImage(photo, cx - reach, cy - reach, reach * 2, reach * 2, 0, 0, 240, 240);
    ctx.fillStyle = '#e22a33';
    ctx.fillRect(119, 90, 2, 60);
    ctx.fillRect(90, 119, 60, 2);
    lens.classList.toggle('at-right', cx < photo.width / 2);
    lens.classList.toggle('at-bottom', cy < photo.height / 2);
    lens.hidden = false;
  }

  function preview() {
    const ok = usable(corners);
    save.disabled = !ok;
    result.replaceChildren(ok ? flatten(photo, corners, 520) : '');
  }

  function start() {
    const { width: w, height: hh } = photo;
    // A picture this narrow is already just the spine.
    const [l, r, t, b] = hh / w > 4 ? [0, 1, 0, 1] : [0.35, 0.65, 0.08, 0.92];
    corners = [{ x: w * l, y: hh * t }, { x: w * r, y: hh * t }, { x: w * r, y: hh * b }, { x: w * l, y: hh * b }];
    frame.style.setProperty('--shape', w / hh);
    outline.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    frame.replaceChildren(photo, outline, ...handles, lens);
    draw();
    preview();
  }

  const s = sheet('對準書背', [
    h('p.hint', {}, '把四個點拖到書背的四個角。斜著拍也沒關係，會自動拉正。'),
    h('div.quad-row', {}, frame, result),
    h('div.row-end', {},
      h('button.btn', { type: 'button', onclick: () => { photo = turned(photo); start(); } }, '旋轉'),
      save),
  ]);
  s.dialog.classList.add('wide');
  save.onclick = async () => {
    save.disabled = true;
    const strip = flatten(photo, corners);
    await lib.editBook(id, { spine: { src: strip.toDataURL('image/jpeg', 0.88), ratio: +(strip.width / strip.height).toFixed(4) } });
    s.close();
    toast('書背換好了');
  };
  start();
}
