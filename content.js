/**
 * Isolated-world content script for the SimpleHTTPServer shared storage extension.
 *
 * Bridges `window.postMessage` calls from `page_api.js` (MAIN world) to
 * `background.js` via `chrome.runtime.sendMessage`, while stripping `__proto__`
 * keys to prevent prototype pollution.
 */
(() => {
  const REQ_TYPE = "__LSS_REQUEST__";
  const RES_TYPE = "__LSS_RESPONSE__";

  // Recursively clone plain objects without copying `__proto__`.
  function sanitizeObject(val) {
    if (Array.isArray(val)) return val.map(sanitizeObject);
    if (val && typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (k === "__proto__") continue;
        Object.defineProperty(out, k, {
          value: sanitizeObject(v),
          enumerable: true,
          writable: true,
          configurable: true
        });
      }
      return out;
    }
    return val;
  }

  // Forward requests only from the top-level `window` (rejects embedded iframes).
  window.addEventListener("message", async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== REQ_TYPE) return;
    const { id, op, key, value, bucketIndex } = ev.data;
    try {
      const res = await chrome.runtime.sendMessage({
        __lss: true,
        op,
        key,
        value: op === "set" ? sanitizeObject(value) : undefined,
        bucketIndex
      });
      if (!res || !res.ok) {
        window.postMessage(
          { type: RES_TYPE, id, ok: false, error: (res && res.error) || "Storage error" },
          window.location.origin
        );
        return;
      }
      const outVal = op === "get" ? sanitizeObject(res.value) : res.value;
      window.postMessage({ type: RES_TYPE, id, ok: true, value: outVal }, window.location.origin);
    } catch (err) {
      window.postMessage(
        { type: RES_TYPE, id, ok: false, error: err ? err.message : String(err) },
        window.location.origin
      );
    }
  });
})();
