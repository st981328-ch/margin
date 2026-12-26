// Thin promise wrapper around IndexedDB.
const NAME = 'margin';
const STORES = ['kv', 'books', 'notes', 'texts', 'parts'];
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => STORES.forEach((s) => req.result.createObjectStore(s));
    req.onsuccess = () => {
      req.result.onclose = () => { opening = undefined; };
      resolve(req.result);
    };
    req.onerror = () => { opening = undefined; reject(req.error); };
  });
  return opening;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req?.result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
  });
}

export const get = (store, key) => run(store, 'readonly', (s) => s.get(key));
export const put = (store, key, value) => run(store, 'readwrite', (s) => s.put(value, key));
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key));
export const values = (store) => run(store, 'readonly', (s) => s.getAll());
export const keys = (store, range) => run(store, 'readonly', (s) => s.getAllKeys(range));

export const partRange = (id) => IDBKeyRange.bound(`${id}/`, `${id}/\uffff`);
export const dropParts = (id) => run('parts', 'readwrite', (s) => s.delete(partRange(id)));
