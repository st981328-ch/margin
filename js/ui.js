// Small DOM helpers shared by every screen.
const SVG = 'http://www.w3.org/2000/svg';
const ICONS = {
  back: 'M19 12H5M12 19l-7-7 7-7',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM21 21l-4.3-4.3',
  bookmark: 'M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z',
  list: 'M4 6h16M4 12h16M4 18h10',
  pen: 'M9 11l-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4',
  box: 'M5 3a2 2 0 0 0-2 2M19 3a2 2 0 0 1 2 2M21 19a2 2 0 0 1-2 2M5 21a2 2 0 0 1-2-2M9 3h1M9 21h1M14 3h1M14 21h1M3 9v1M21 9v1M3 14v1M21 14v1',
  gear: 'M4 7h9M19 7h1M4 17h2M12 17h8M16 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  plus: 'M12 5v14M5 12h14',
  close: 'M18 6 6 18M6 6l12 12',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6',
  more: 'M5 11v2M12 11v2M19 11v2',
  note: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  down: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  share: 'M12 15V3M7 8l5-5 5 5M5 13v7h14v-7',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
  spread: 'M12 5v15M12 5C10 3.5 7 3 3 3v15c4 0 7 .5 9 2 2-1.5 5-2 9-2V3c-4 0-7 .5-9 2Z',
  fit: 'M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4',
};

export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style') el.style.cssText = value;
    else if (key in el && !key.startsWith('aria') && key !== 'list') el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const iconButton = (name, title, onclick, extra = {}) =>
  h('button.ib', { type: 'button', title, 'aria-label': title, onclick, ...extra }, icon(name));

export function toast(text, action) {
  document.querySelector('.toast')?.remove();
  const el = h('div.toast', { role: 'status' }, h('span', {}, text));
  if (action) el.append(h('button', { type: 'button', onclick: () => { el.remove(); action.run(); } }, action.label));
  document.body.append(el);
  // The top layer keeps it visible above an open dialog.
  if (el.showPopover) { el.popover = 'manual'; el.showPopover(); }
  setTimeout(() => el.remove(), action ? 6000 : 3200);
}

// Modal sheet: slides up on phones, centred on larger screens.
export function sheet(title, body, { onclose } = {}) {
  const dialog = h('dialog.sheet-dialog', { 'aria-label': title });
  const close = () => dialog.close();
  dialog.append(
    h('header', {}, h('h2', {}, title), iconButton('close', '關閉', close)),
    h('div.sheet-body', {}, body),
  );
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => { dialog.remove(); onclose?.(); });
  document.body.append(dialog);
  dialog.showModal();
  return { close, dialog };
}

export function confirmSheet(title, message, action) {
  return new Promise((resolve) => {
    let answer = false;
    const s = sheet(title, [
      h('p', {}, message),
      h('div.row-end', {},
        h('button.btn', { type: 'button', onclick: () => s.close() }, '取消'),
        h('button.btn.danger', { type: 'button', onclick: () => { answer = true; s.close(); } }, action)),
    ], { onclose: () => resolve(answer) });
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function ago(time) {
  if (!time) return '尚未同步';
  const s = (Date.now() - time) / 1000;
  if (s < 60) return '剛剛';
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`;
  return new Date(time).toLocaleDateString('zh-TW');
}

export const megabytes = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
