# SimpleHTTPServer/localhost Shared Storage Extension

A tiny, dependency-free Manifest V3 extension that provides `window.localhostStorage` — a `chrome.storage.local` key-value store for apps served via `python -m http.server` that works when the origin's port changes.

## Why do we want to share content across ports on localhost?

You've probably used `python -m http.server <PORT>` for small static pages in early development, solo development, or when just testing out a quick proof of concept:
- A one-off HTML/JS tool generated with an LLM (e.g., an audio visualizer, WebGPU/ONNX demo, or JSON/CSV inspector) that needs `http://localhost` so `fetch()` or WebGPU works
- A lightweight local UI for browsing or testing files in a folder without setting up a bundler, framework, or backend server
- **file:// protocol doesn't always work**:
  - **`fetch()` & ES Modules (`<script type="module">`):** Both require CORS and are blocked on `file://`'s opaque `null` origin.
  - **Web Workers, Service Workers & `AudioWorklet`:** Worker threads are blocked on `file://`.
  - **Secure-Context APIs:** `http://localhost` is a Secure Context (whereas `file://` is generally not in Chrome/Safari), which is required for **WebGPU**, **`crypto.subtle`**, **mic/camera (`getUserMedia`)**, **File System Access (`showOpenFilePicker`)**, **OPFS**, **WebCodecs**, and **Clipboard API**.
  - **Root-relative paths (`/models/...`, `/assets/...`):** Resolve to your served folder on `http://localhost`, instead of your OS filesystem root (`/` or `C:\`) on `file://`.
  - **Consistent browser storage:** Many browsers isolate or drop `localStorage` / `IndexedDB` on `file://`.

You may have also tried to stick things in localStorage or other page-local storage (indexedDB, OPFS), to persist across refreshes and speed up development time, and one of the following happened:
- You were bitten when the data wasn't there because you ran `python3 -m http.server <PORT>` with a different port than before
- You couldn't remember which port you used last time
- You overwrote something set by another similar page you were working on, or had to think of a way to namespace what your settings to avoid conflicts

Minor annoyances add up. This aims to be a dead-simple solution for the above pain points that has a precise purpose (storage for your localhost app run through SimpleHTTPServer / `python3 -m http.server`), and prevents *other*  localhost pages (say, untrusted code in a docker container) from conflicting with this data



## Security Model

Access is **denied by default** unless all three checks pass for the origin (`http://localhost:*` or `http://127.0.0.1:*`):
1. **`Server` header check:** `HEAD` request must return `Server: SimpleHTTP/... Python/...`.
2. **`.cache/.gitignore` check:** `/.cache/.gitignore` must exist and ignore `localhost-storage.key` (e.g. `*`).
3. **Capability key check:** `/.cache/localhost-storage.key` must contain one or more ≥32-char keys (one per line).

`background.js` hashes each key with `SHA-256` to isolate `chrome.storage.local` buckets. To share a bucket with another app, explicitly copy that key line into the second app's `.cache/localhost-storage.key`.

## Install & Setup

1. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `localhost-shared-storage`.
2. Click the extension icon on your `localhost` tab and click **Generate Setup Command**, then run it in your project root:
   ```bash
   mkdir -p .cache && printf "*\n" > .cache/.gitignore && printf "<key>\n" >> .cache/localhost-storage.key
   ```

## Page API

```js
// Uses the first key in /.cache/localhost-storage.key
await window.localhostStorage.set("recent_files", ["sample_butterfly_16k.wav"]);
const files = await window.localhostStorage.get("recent_files");
const keys = await window.localhostStorage.keys();
await window.localhostStorage.remove("recent_files");
await window.localhostStorage.clear();

// If /.cache/localhost-storage.key has multiple keys (one per line):
const shared = window.localhostStorage.bucket(1);
await shared.get("recent_files");
```
