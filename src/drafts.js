// The unfinished listing stays in this browser, photos included, until it is published.
function open() {
  return new Promise((ok, fail) => {
    const ask = indexedDB.open('vemora-rascunhos', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore('anuncios');
    ask.onsuccess = () => ok(ask.result);
    ask.onerror = () => fail(ask.error);
  });
}
async function run(mode, action) {
  try {
    const db = await open();
    return await new Promise((ok, fail) => {
      const change = db.transaction('anuncios', mode);
      const ask = action(change.objectStore('anuncios'));
      change.oncomplete = () => {
        db.close();
        ok(ask.result);
      };
      change.onabort = change.onerror = () => fail(change.error);
    });
  } catch {
    return undefined;
  }
}
export const readDraft = (user) => run('readonly', (s) => s.get(user));
// Resolves to undefined when the browser refuses (private mode, full disk).
export const saveDraft = (user, draft) => run('readwrite', (s) => s.put(draft, user));
export const clearDraft = (user) => run('readwrite', (s) => s.delete(user));
