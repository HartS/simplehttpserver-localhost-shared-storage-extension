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
  let bannerHost = null;
  let bannerDismissed = false;

  // Show a floating top-right modal callout with a page overlay when blocked.
  function showBlockedBanner(reason, setupCommand) {
    if (bannerDismissed || bannerHost) return;
    const attach = () => {
      if (bannerDismissed || bannerHost || !document.documentElement) return;
      const host = document.createElement("div");
      host.setAttribute("data-lss-notice", "true");
      const shadow = host.attachShadow({ mode: "closed" });

      const style = document.createElement("style");
      style.textContent = `
        .backdrop {
          position: fixed;
          inset: 0;
          z-index: 2147483646;
          background: rgba(2, 6, 23, 0.55);
          backdrop-filter: blur(2px);
        }
        .wrap {
          position: fixed;
          top: 12px;
          right: 16px;
          z-index: 2147483647;
          width: 420px;
          max-width: calc(100vw - 32px);
          padding: 14px 16px;
          border-radius: 8px;
          background: #0f172a;
          color: #f1f5f9;
          border: 1px solid #334155;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
          font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 8px;
        }
        .title {
          font-weight: 600;
          color: #f8fafc;
          font-size: 13px;
        }
        .close {
          background: transparent;
          border: none;
          color: #94a3b8;
          font-size: 18px;
          line-height: 1;
          cursor: pointer;
          padding: 0 4px;
        }
        .close:hover { color: #f8fafc; }
        .msg { color: #cbd5e1; font-size: 12px; margin-bottom: 10px; }
        pre {
          margin: 0 0 10px;
          padding: 10px;
          border-radius: 6px;
          background: #020617;
          border: 1px solid #334155;
          color: #38bdf8;
          font: 11.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
          white-space: pre-wrap;
          word-break: break-all;
        }
        .copy-btn {
          padding: 7px 12px;
          border-radius: 6px;
          border: 1px solid #0ea5e9;
          background: #0284c7;
          color: #fff;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .copy-btn:hover { background: #0369a1; }
      `;

      const dismiss = () => {
        bannerDismissed = true;
        host.remove();
        bannerHost = null;
      };

      const backdrop = document.createElement("div");
      backdrop.className = "backdrop";
      backdrop.addEventListener("click", dismiss);

      const wrap = document.createElement("div");
      wrap.className = "wrap";

      const head = document.createElement("div");
      head.className = "head";

      const title = document.createElement("span");
      title.className = "title";
      title.textContent = "SimpleHTTPServer shared storage";

      const closeBtn = document.createElement("button");
      closeBtn.className = "close";
      closeBtn.type = "button";
      closeBtn.setAttribute("aria-label", "Dismiss");
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", dismiss);

      const msg = document.createElement("div");
      msg.className = "msg";
      msg.textContent = setupCommand
        ? "Run the following command next to index.html to set up the shared storage key and .gitignore"
        : reason;

      head.append(title, closeBtn);
      wrap.append(head, msg);

      if (setupCommand) {
        const pre = document.createElement("pre");
        pre.textContent = setupCommand;

        const copyBtn = document.createElement("button");
        copyBtn.className = "copy-btn";
        copyBtn.type = "button";
        copyBtn.textContent = "Click to copy";
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(setupCommand);
            copyBtn.textContent = "Copied!";
            setTimeout(() => { copyBtn.textContent = "Click to copy"; }, 1500);
          } catch {}
        });

        wrap.append(pre, copyBtn);
      }

      shadow.append(style, backdrop, wrap);
      document.documentElement.appendChild(host);
      bannerHost = host;
    };

    if (document.documentElement) attach();
    else window.addEventListener("DOMContentLoaded", attach, { once: true });
  }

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
        const errMsg = (res && res.error) || "Storage error";
        showBlockedBanner(errMsg, res && res.setupCommand);
        window.postMessage(
          { type: RES_TYPE, id, ok: false, error: errMsg },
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
