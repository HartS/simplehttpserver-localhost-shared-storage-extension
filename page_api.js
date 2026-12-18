/**
 * MAIN-world page API for the SimpleHTTPServer shared storage extension.
 *
 * Exposes `window.localhostStorage` as a Promise-based key-value API backed by
 * the extension's isolated content script and background service worker.
 */
(() => {
  if (window.localhostStorage) return;

  const REQ_TYPE = "__LSS_REQUEST__";
  const RES_TYPE = "__LSS_RESPONSE__";
  const pending = new Map();
  let nextId = 1;

  // Match responses from `content.js` back to their pending Promises.
  window.addEventListener("message", (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== RES_TYPE) return;
    const entry = pending.get(ev.data.id);
    if (!entry) return;
    pending.delete(ev.data.id);
    if (ev.data.ok) entry.resolve(ev.data.value);
    else entry.reject(new Error(ev.data.error || "Storage error"));
  });

  // Send a storage operation to `content.js` over same-origin postMessage.
  function call(op, key, value, bucketIndex = 0) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      window.postMessage({ type: REQ_TYPE, id, op, key, value, bucketIndex }, window.location.origin);
    });
  }

  // Create a scoped API handle for a specific key line in `.cache/localhost-storage.key`.
  function makeBucket(bucketIndex = 0) {
    return Object.freeze({
      get: (key) => call("get", String(key), undefined, bucketIndex),
      set: (key, value) => call("set", String(key), value, bucketIndex),
      remove: (key) => call("remove", String(key), undefined, bucketIndex),
      keys: () => call("keys", undefined, undefined, bucketIndex),
      clear: () => call("clear", undefined, undefined, bucketIndex)
    });
  }

  Object.defineProperty(window, "localhostStorage", {
    value: Object.freeze({
      ...makeBucket(0),
      bucket: (index) => makeBucket(Number(index) || 0),
      buckets: () => call("buckets")
    }),
    enumerable: true
  });
})();
