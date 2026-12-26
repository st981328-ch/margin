// Books, notes and their synchronisation with the private library repository.
import * as db from './db.js';
import { GitHub, GitHubError } from './github.js';
import { emptyNotes, mergeNotes, sameNotes } from './notesdoc.js';
import { PdfDoc } from './pdfdoc.js';

const PART = 2 * 1024 * 1024;
const POLL_MS = 20000;
const EDIT_DELAY = 2500;
const PROGRESS_DELAY = 15000;
const SETTINGS_PATH = 'settings.json';
export const DEFAULT_REPO = 'st981328-ch/margin-library';

export const COLORS = ['y', 'b', 'r', 'g'];
const DEFAULT_LABELS = { y: '重點', b: '概念', r: '疑問', g: '延伸' };

export const books = new Map();
const notes = new Map();
let settings = { labels: { ...DEFAULT_LABELS }, u: 0 };
let remote = { etag: null, files: {} };
let gh = null;

export const sync = { on: false, busy: false, last: 0, error: '', upload: {} };
export const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
const setSync = (patch) => { Object.assign(sync, patch); emit('sync'); };

export function explain(err) {
  if (err instanceof GitHubError) {
    if (err.status === 401) return '金鑰失效或貼錯了，請到設定重新貼上';
    if (err.status === 403 || err.status === 429) return 'GitHub 拒絕了這次存取，可能是金鑰權限不足或短時間請求太多';
    if (err.status === 404) return '找不到書庫，請確認金鑰有選到這個 repo';
    return `GitHub 回報錯誤（${err.status}）`;
  }
  if (err?.name === 'QuotaExceededError') return '這台裝置的儲存空間不足';
  if (err instanceof TypeError) return '目前沒有網路';
  return err?.message || '發生未知錯誤';
}

// --- start-up -------------------------------------------------------------
export async function init() {
  for (const book of await db.values('books')) books.set(book.id, book);
  settings = (await db.get('kv', 'settings')) ?? settings;
  remote = (await db.get('kv', 'remote')) ?? remote;
  const account = await db.get('kv', 'account');
  if (account) {
    gh = new GitHub(account);
    sync.on = true;
  }
  sync.last = (await db.get('kv', 'lastSync')) ?? 0;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
    else syncNow();
  });
  addEventListener('focus', () => syncNow());
  addEventListener('online', () => syncNow());
  setInterval(() => { if (!document.hidden) syncNow(); }, POLL_MS);
  syncNow();
}

// --- account --------------------------------------------------------------
export async function connect(token, repo) {
  const next = new GitHub({ token: token.trim(), repo: repo.trim() });
  const info = await next.info();
  if (!info.private) throw new Error('這個 repo 是公開的，書和筆記會被所有人看到。請換成 private repo。');
  if (info.permissions && !info.permissions.push) throw new Error('這把金鑰只能讀取，請把 Contents 權限改成 Read and write。');
  if (gh?.repo !== next.repo) await resetRemote();
  gh = next;
  await db.put('kv', 'account', { token: next.token, repo: next.repo });
  setSync({ on: true, error: '' });
  await syncNow();
}

export async function disconnect() {
  gh = null;
  await db.del('kv', 'account');
  setSync({ on: false, error: '' });
}

export const repoName = () => gh?.repo ?? DEFAULT_REPO;

async function resetRemote() {
  remote = { etag: null, files: {} };
  await db.put('kv', 'remote', remote);
}

// --- labels ---------------------------------------------------------------
export const label = (c) => settings.labels[c] || DEFAULT_LABELS[c];

export async function setLabel(c, text) {
  settings = { labels: { ...settings.labels, [c]: text.trim() }, u: Date.now(), dirty: true };
  await db.put('kv', 'settings', settings);
  emit('labels');
  schedule(EDIT_DELAY);
}

// --- notes ----------------------------------------------------------------
export async function loadNotes(id) {
  if (!notes.has(id)) {
    const stored = (await db.get('notes', id)) ?? { doc: emptyNotes(), dirty: false };
    if (!notes.has(id)) notes.set(id, stored);
  }
  return notes.get(id).doc;
}

// Applied synchronously once the notes are loaded, so callers can read back
// what they just wrote.
export function editNotes(id, change) {
  const entry = notes.get(id);
  if (!entry) return loadNotes(id).then(() => editNotes(id, change));
  change(entry.doc);
  entry.dirty = true;
  emit('notes', id);
  schedule(EDIT_DELAY);
  return db.put('notes', id, entry);
}

export async function setProgress(id, page) {
  await loadNotes(id);
  const entry = notes.get(id);
  if (entry.doc.progress.p === page && entry.doc.progress.u) return;
  entry.doc.progress = { p: page, u: Date.now() };
  entry.dirty = true;
  await db.put('notes', id, entry);
  schedule(PROGRESS_DELAY);
}

// --- books ----------------------------------------------------------------
async function saveBook(book) {
  books.set(book.id, book);
  await db.put('books', book.id, book);
  emit('books');
}

export async function editBook(id, patch) {
  const book = books.get(id);
  const meta = { ...book.meta, ...patch, u: Date.now() };
  await saveBook({ ...book, meta, dirty: true });
  schedule(EDIT_DELAY);
}

async function forget(id) {
  books.delete(id);
  await Promise.all([db.del('books', id), db.del('texts', id), db.dropParts(id)]);
  emit('books');
}

export async function removeBook(id) {
  if (!books.get(id).local) {
    if (!gh) throw new Error('刪除已同步的書需要先連上書庫');
    const { files } = await gh.list();
    const gone = Object.keys(files).filter((p) => p.startsWith(`books/${id}/`)).map((p) => [p, null]);
    if (gone.length) await gh.commit(`Remove ${id}`, gone);
  }
  await forget(id);
}

// Copies the first, middle and last megabyte into the hash so that huge files
// do not have to be read whole. The same file always gets the same id.
async function fingerprint(file) {
  const MB = 1 << 20;
  const mid = Math.max(0, Math.floor(file.size / 2) - MB / 2);
  const sample = new Blob([String(file.size), file.slice(0, MB), file.slice(mid, mid + MB), file.slice(-MB)]);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await sample.arrayBuffer()));
  return [...hash.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function importPdf(file, step = () => {}) {
  step('讀取檔案');
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  if (!head.includes('%PDF')) throw new Error('這不是 PDF 檔');
  const id = await fingerprint(file);
  if (books.has(id)) return { id, known: true };

  let doc;
  try {
    doc = await PdfDoc.open(file.size, async (a, b) => new Uint8Array(await file.slice(a, b).arrayBuffer()));
  } catch (err) {
    if (err.name === 'PasswordException') throw new Error('這個 PDF 有密碼保護，請先解除密碼再加入');
    throw new Error('這個 PDF 讀不出來，檔案可能損壞');
  }
  try {
    step('製作封面');
    const first = await doc.size(1);
    const cover = await doc.crop(1, [0, 0, 10000, 10000], 420);
    const embedded = await doc.title();
    const outline = await doc.outline();

    const probe = [...new Set([0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map((f) => Math.ceil(f * doc.count)))];
    let chars = 0;
    for (const n of probe) chars += (await doc.text(n)).reduce((s, l) => s + l[0].length, 0);
    const scan = chars / probe.length < 15;
    let text = null;
    if (!scan) {
      const pages = [];
      for (let n = 1; n <= doc.count; n++) {
        if (n % 10 === 1) step(`擷取文字 ${n} / ${doc.count}`);
        pages.push(await doc.text(n));
      }
      text = { v: 1, engine: 'embedded', pages };
      const vertical = pages.flat().filter((l) => l[5]).length;
      if (vertical > pages.flat().length / 2) text.rtl = true;
    }

    const count = Math.ceil(file.size / PART);
    for (let i = 0; i < count; i++) {
      step(`存到這台裝置 ${Math.round(i / count * 100)}%`);
      await db.put('parts', `${id}/${i}`, await file.slice(i * PART, (i + 1) * PART).arrayBuffer());
    }
    if (text) await db.put('texts', id, { sha: 'local', body: text });
    const meta = {
      v: 1, id,
      title: embedded.length > 1 && !/untitled|\.(docx?|indd|qxd)$/i.test(embedded) ? embedded : file.name.replace(/\.pdf$/i, ''),
      size: file.size, part: PART, parts: count, pages: doc.count, ratio: +(first.h / first.w).toFixed(4),
      text: scan ? 'scan' : 'embedded', outline, cover, added: Date.now(), u: Date.now(),
      ...(text?.rtl ? { rtl: true } : {}),
    };
    await loadNotes(id);
    await saveBook({ id, meta, local: true });
    navigator.storage?.persist?.();
    schedule(0);
    return { id };
  } catch (err) {
    await db.dropParts(id);
    throw err;
  } finally {
    doc.close();
  }
}

// --- reading bytes and text -------------------------------------------------
const recent = new Map();
const fetching = new Map();

async function loadPart(book, i) {
  const key = `${book.id}/${i}`;
  if (recent.has(key)) return recent.get(key);
  if (!fetching.has(key)) {
    const job = (async () => {
      let data = await db.get('parts', key);
      if (!data) {
        const sha = remote.files[partPath(book.id, i)];
        if (!gh || !sha) throw new Error('這一頁還沒下載，需要連上書庫');
        data = await gh.blob(sha);
        await db.put('parts', key, data).catch(() => {});
      }
      recent.set(key, data);
      if (recent.size > 6) recent.delete(recent.keys().next().value);
      return data;
    })().finally(() => fetching.delete(key));
    fetching.set(key, job);
  }
  return fetching.get(key);
}

const partPath = (id, i) => `books/${id}/pdf/${String(i).padStart(3, '0')}`;

export function openDoc(id, onError) {
  const book = books.get(id);
  const { size, part } = book.meta;
  return PdfDoc.open(size, async (begin, end) => {
    const out = new Uint8Array(end - begin);
    for (let i = Math.floor(begin / part); i * part < end; i++) {
      const data = new Uint8Array(await loadPart(book, i));
      const from = Math.max(begin, i * part);
      const to = Math.min(end, i * part + data.length);
      out.set(data.subarray(from - i * part, to - i * part), from - begin);
    }
    return out;
  }, onError);
}

// Page lines for a book, or null while a scan is still waiting for OCR.
export async function loadText(id) {
  const have = await db.get('texts', id);
  const sha = remote.files[`books/${id}/text.json`];
  if (gh && sha && have?.sha !== sha && have?.sha !== 'local') {
    try {
      const body = await gh.json(sha);
      await db.put('texts', id, { sha, body });
      return body;
    } catch (err) {
      if (!have) throw err;
    }
  }
  return have?.body ?? null;
}

export async function storedParts(id) {
  return (await db.keys('parts', db.partRange(id))).length;
}

export async function download(id, step) {
  const book = books.get(id);
  await loadText(id);
  for (let i = 0; i < book.meta.parts; i++) {
    await loadPart(book, i);
    step((i + 1) / book.meta.parts);
  }
}

export async function freeSpace(id) {
  if (books.get(id).local) throw new Error('這本書還沒上傳完，先不要清除');
  for (const key of [...recent.keys()]) if (key.startsWith(`${id}/`)) recent.delete(key);
  await db.dropParts(id);
}

// --- synchronisation --------------------------------------------------------
let timer;
let due = Infinity;
let running = null;
let again = false;

function schedule(delay) {
  const at = Date.now() + delay;
  if (at >= due) return;
  due = at;
  clearTimeout(timer);
  timer = setTimeout(() => { due = Infinity; syncNow(); }, delay);
}

function flush() {
  if (due === Infinity) return;
  clearTimeout(timer);
  due = Infinity;
  syncNow();
}

export function syncNow() {
  if (!gh) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = cycle().finally(() => {
    running = null;
    if (again) {
      again = false;
      schedule(300);
    }
  });
  return running;
}

async function cycle() {
  setSync({ busy: true });
  try {
    await pull();
    await pushSettings();
    await pushNotes();
    await pushMeta();
    setSync({ last: Date.now(), error: '' });
    db.put('kv', 'lastSync', sync.last);
  } catch (err) {
    setSync({ error: explain(err) });
  } finally {
    setSync({ busy: false });
  }
  uploadPending();
}

async function pull() {
  const listing = await gh.list(remote.etag);
  if (!listing) return;
  const old = remote.files;
  const { files } = listing;
  const changed = (path) => files[path] && files[path] !== old[path];

  if (changed(SETTINGS_PATH)) {
    const theirs = await gh.json(files[SETTINGS_PATH]);
    if (theirs.u > settings.u) {
      settings = theirs;
      await db.put('kv', 'settings', settings);
      emit('labels');
    }
  }
  for (const path of Object.keys(files)) {
    const [, id] = path.match(/^books\/([^/]+)\/meta\.json$/) ?? [];
    if (!id) continue;
    const mine = books.get(id);
    if (!changed(path) && mine) continue;
    const meta = await gh.json(files[path]);
    if (mine?.dirty && mine.meta.u > meta.u) await saveBook({ ...mine, local: false });
    else await saveBook({ id, meta });
  }
  for (const [id, book] of [...books]) {
    if (book.local || files[`books/${id}/meta.json`]) continue;
    // A listing can lag behind a fresh upload, so ask for the file itself.
    if (!await gh.shaOf(`books/${id}/meta.json`)) await forget(id);
  }
  for (const path of Object.keys(files)) {
    const [, id] = path.match(/^notes\/([^/]+)\.json$/) ?? [];
    if (id && changed(path)) await absorb(id, await gh.json(files[path]));
  }
  const texts = Object.keys(files).filter((p) => /^books\/[^/]+\/text\.json$/.test(p) && changed(p));
  remote = listing;
  await db.put('kv', 'remote', remote);
  texts.forEach((p) => emit('text', p.split('/')[1]));
}

async function absorb(id, theirs) {
  const mine = await loadNotes(id);
  const merged = mergeNotes(mine, theirs);
  const entry = { doc: merged, dirty: !sameNotes(merged, theirs) };
  const visible = !sameNotes(merged, mine);
  notes.set(id, entry);
  await db.put('notes', id, entry);
  if (visible) emit('notes', id);
}

async function remember(path, sha) {
  remote.files[path] = sha;
  await db.put('kv', 'remote', remote);
}

const isConflict = (err) => err.status === 409 || err.status === 422;

async function pushNotes() {
  for (const id of await db.keys('notes')) {
    await loadNotes(id);
    const path = `notes/${id}.json`;
    for (let attempt = 0; notes.get(id).dirty; attempt++) {
      const entry = notes.get(id);
      const sent = structuredClone(entry.doc);
      try {
        const sha = await gh.putJson(path, sent, remote.files[path], `Notes ${id}`);
        const now = notes.get(id);
        now.dirty = !sameNotes(now.doc, sent);
        await db.put('notes', id, now);
        await remember(path, sha);
        if (now.dirty) schedule(EDIT_DELAY);
        break;
      } catch (err) {
        if (!isConflict(err) || attempt >= 4) throw err;
        const sha = await gh.shaOf(path);
        if (sha) await absorb(id, await gh.json(sha));
        remote.files[path] = sha;
      }
    }
  }
}

async function pushMeta() {
  for (const book of [...books.values()]) {
    if (!book.dirty || book.local) continue;
    const path = `books/${book.id}/meta.json`;
    const sha = await gh.putJson(path, book.meta, await gh.shaOf(path), `Edit ${book.id}`);
    await remember(path, sha);
    const now = books.get(book.id);
    if (now) await saveBook({ ...now, dirty: now.meta.u !== book.meta.u });
  }
}

async function pushSettings() {
  if (!settings.dirty) return;
  const { dirty, ...body } = settings;
  const sha = await gh.putJson(SETTINGS_PATH, body, await gh.shaOf(SETTINGS_PATH), 'Edit settings');
  if (settings.u === body.u) settings = body;
  await db.put('kv', 'settings', settings);
  await remember(SETTINGS_PATH, sha);
}

// Uploads run outside the sync cycle so that notes keep flowing meanwhile.
let uploading = false;

async function uploadPending() {
  if (uploading || !gh) return;
  uploading = true;
  try {
    for (const book of [...books.values()].filter((b) => b.local)) await upload(book.id);
  } catch (err) {
    setSync({ error: explain(err) });
  } finally {
    uploading = false;
    sync.upload = {};
    emit('sync');
  }
}

async function upload(id) {
  const { meta } = books.get(id);
  const done = (await db.get('kv', `upload/${id}`)) ?? {};
  for (let i = 0; i < meta.parts; i++) {
    if (!books.has(id)) return;
    sync.upload = { [id]: i / meta.parts };
    emit('sync');
    if (done[i]) continue;
    done[i] = await gh.createBlob(new Uint8Array(await db.get('parts', `${id}/${i}`)));
    await db.put('kv', `upload/${id}`, done);
  }
  const entries = Object.entries(done).map(([i, sha]) => [partPath(id, i), sha]);
  const encode = (v) => new TextEncoder().encode(JSON.stringify(v));
  const text = await db.get('texts', id);
  if (text) {
    const sha = await gh.createBlob(encode(text.body));
    entries.push([`books/${id}/text.json`, sha]);
    await db.put('texts', id, { ...text, sha });
  }
  const sent = books.get(id)?.meta;
  if (!sent) return;
  entries.push([`books/${id}/meta.json`, await gh.createBlob(encode(sent))]);
  await gh.commit(`Add ${id}`, entries);
  for (const [path, sha] of entries) remote.files[path] = sha;
  await db.put('kv', 'remote', remote);
  await db.del('kv', `upload/${id}`);
  const now = books.get(id);
  if (now) await saveBook({ ...now, local: false, dirty: now.meta.u !== sent.u });
  schedule(1000);
}
