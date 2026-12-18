# SimpleHTTPServer shared storage extension — Agent Guide

Use this guide when building HTML/JS pages served via `python3 -m http.server` that need to persist state across changing `localhost` ports using `window.localhostStorage`.

## 1. Check Availability & Fall Back Gracefully

`window.localhostStorage` is injected at `document_start` on `http://localhost/*` and `http://127.0.0.1/*` when the extension is installed. Always fall back to `localStorage` if it is unavailable or if the origin has not been configured yet:

```js
const storage = {
  async get(key) {
    if (window.localhostStorage) {
      try { return await window.localhostStorage.get(key); } catch {}
    }
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  },
  async set(key, value) {
    if (window.localhostStorage) {
      try { await window.localhostStorage.set(key, value); return; } catch {}
    }
    localStorage.setItem(key, JSON.stringify(value));
  }
};
```

## 2. API Surface (`window.localhostStorage`)

All methods are **async (return Promises)** and store JSON-serializable values:
- `await window.localhostStorage.get(key)` -> value or `null`
- `await window.localhostStorage.set(key, value)`
- `await window.localhostStorage.remove(key)`
- `await window.localhostStorage.keys()` -> `string[]`
- `await window.localhostStorage.clear()`
- Multi-bucket sharing (if `.cache/localhost-storage.key` has multiple lines): `window.localhostStorage.bucket(index)` and `await window.localhostStorage.buckets()`

## 3. Security Rules

- **Never** embed or hardcode `.cache/localhost-storage.key` values inside HTML or JS source files.
- The extension requires:
  1. `Server: SimpleHTTP/... Python/...` response header (`python3 -m http.server`)
  2. `/.cache/.gitignore` ignoring `localhost-storage.key` (e.g. `*`)
  3. `/.cache/localhost-storage.key` containing one or more >=32-char keys
- Store lightweight JSON / file references (e.g. filenames inside the served directory) rather than large binary blobs.
