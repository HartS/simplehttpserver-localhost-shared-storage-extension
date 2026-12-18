/**
 * Background service worker for the SimpleHTTPServer shared storage extension.
 *
 * Verifies every localhost / 127.0.0.1 caller against:
 *   1. HTTP `Server: SimpleHTTP/... Python/...` header
 *   2. `/.cache/.gitignore` ignoring `localhost-storage.key`
 *   3. `/.cache/localhost-storage.key` containing >= 32-char capability key(s)
 *
 * Keys are SHA-256 hashed into isolated `chrome.storage.local` buckets.
 */

const KEY_PATH = "/.cache/localhost-storage.key";
const GITIGNORE_PATH = "/.cache/.gitignore";
const SIMPLE_HTTP_RE = /^SimpleHTTP\/\S+\s+Python\/\S+/i;

// Accept only plain HTTP origins on localhost or 127.0.0.1.
function isLocalhostOrigin(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "http:") return null;
    if (u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return null;
    return u.origin;
  } catch {
    return null;
  }
}

// Parse `.cache/.gitignore` lines to confirm `localhost-storage.key` is ignored.
function gitignoreCoversKey(text) {
  const lines = text.split(/\r?\n/);
  let ignored = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("!")) {
      const neg = line.slice(1).trim();
      if (neg === "*" || neg === "/*" || neg === "localhost-storage.key" || neg === "/localhost-storage.key" || neg === "*.key") {
        ignored = false;
      }
      continue;
    }
    if (
      line === "*" ||
      line === "/*" ||
      line === "**" ||
      line === "localhost-storage.key" ||
      line === "/localhost-storage.key" ||
      line === "*.key" ||
      line === "/*.key"
    ) {
      ignored = true;
    }
  }
  return ignored;
}

// Hash a capability key to derive an unguessable storage bucket prefix.
async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Perform all three origin checks directly from the service worker.
async function verifyOrigin(origin, senderUrl) {
  // 1. Verify Server: SimpleHTTP/... Python/... header
  const headUrl = senderUrl || origin + "/";
  const headResp = await fetch(headUrl, { method: "HEAD", cache: "no-store" });
  const serverHdr = headResp.headers.get("Server") || "";
  if (!SIMPLE_HTTP_RE.test(serverHdr)) {
    throw new Error(`Unsupported server "${serverHdr || "unknown"}" — requires python -m http.server.`);
  }

  // 2. Require .cache/.gitignore and verify it ignores localhost-storage.key
  const giResp = await fetch(origin + GITIGNORE_PATH, { cache: "no-store" });
  if (!giResp.ok) {
    throw new Error(`Missing ${GITIGNORE_PATH} — create .cache/.gitignore containing "*" before using shared storage.`);
  }
  const giText = await giResp.text();
  if (!gitignoreCoversKey(giText)) {
    throw new Error(`${GITIGNORE_PATH} does not ignore localhost-storage.key (add "*" or "localhost-storage.key").`);
  }

  // 3. Fetch .cache/localhost-storage.key (one or more keys, one per line)
  const keyResp = await fetch(origin + KEY_PATH, { cache: "no-store" });
  if (!keyResp.ok) {
    throw new Error(`Missing ${KEY_PATH} — open the extension popup to generate a key.`);
  }
  const keyText = await keyResp.text();
  const keys = keyText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

  if (keys.length === 0) {
    throw new Error(`${KEY_PATH} is empty.`);
  }
  for (const k of keys) {
    if (k.length < 32) {
      throw new Error(`Key in ${KEY_PATH} is too short (minimum 32 characters).`);
    }
  }

  const bucketIds = await Promise.all(keys.map((k) => sha256Hex(k)));
  return { serverHdr, bucketIds };
}

function makeStorageKey(bucketId, userKey) {
  return `b:${bucketId}:${userKey}`;
}

// Handle storage and status requests from content scripts and the popup.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.__lss !== true) return false;

  const senderUrl = sender && sender.url ? sender.url : msg.tabUrl || "";
  const origin = isLocalhostOrigin(senderUrl);
  if (!origin) {
    sendResponse({ ok: false, error: "Origin not permitted (localhost / 127.0.0.1 HTTP only)." });
    return false;
  }

  (async () => {
    const info = await verifyOrigin(origin, senderUrl);

    // Status summary used by popup.js.
    if (msg.op === "status") {
      return {
        ok: true,
        value: {
          origin,
          server: info.serverHdr,
          bucketCount: info.bucketIds.length,
          primaryBucketPrefix: info.bucketIds[0].slice(0, 12)
        }
      };
    }

    const bucketIdx = Number.isInteger(msg.bucketIndex) ? msg.bucketIndex : 0;
    if (bucketIdx < 0 || bucketIdx >= info.bucketIds.length) {
      throw new Error(`Invalid bucket index ${bucketIdx} (origin has ${info.bucketIds.length} key(s)).`);
    }
    const bucketId = info.bucketIds[bucketIdx];
    const prefix = `b:${bucketId}:`;

    switch (msg.op) {
      case "buckets": {
        return { ok: true, value: info.bucketIds.map((id, i) => ({ index: i, id: id.slice(0, 12) })) };
      }
      case "get": {
        const sk = makeStorageKey(bucketId, msg.key);
        const res = await chrome.storage.local.get(sk);
        return { ok: true, value: Object.prototype.hasOwnProperty.call(res, sk) ? res[sk] : null };
      }
      case "set": {
        const sk = makeStorageKey(bucketId, msg.key);
        await chrome.storage.local.set({ [sk]: msg.value });
        return { ok: true };
      }
      case "remove": {
        const sk = makeStorageKey(bucketId, msg.key);
        await chrome.storage.local.remove(sk);
        return { ok: true };
      }
      case "keys": {
        const all = await chrome.storage.local.get(null);
        const out = [];
        for (const fullKey of Object.keys(all)) {
          if (fullKey.startsWith(prefix)) {
            out.push(fullKey.slice(prefix.length));
          }
        }
        return { ok: true, value: out };
      }
      case "clear": {
        const all = await chrome.storage.local.get(null);
        const toRemove = Object.keys(all).filter((k) => k.startsWith(prefix));
        if (toRemove.length > 0) await chrome.storage.local.remove(toRemove);
        return { ok: true };
      }
      default:
        return { ok: false, error: `Unknown op: ${msg.op}` };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err ? err.message : String(err) }));

  return true; // keep message channel open for async response
});
