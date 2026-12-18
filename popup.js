/**
 * Extension popup script for the SimpleHTTPServer shared storage extension.
 *
 * Queries the active tab's verification status from `background.js` and
 * generates a 256-bit key setup command on demand.
 */

// Render status text safely using textContent (avoids HTML injection from headers).
function setStatusLines(titleText, titleClass, lines) {
  const statusBox = document.getElementById("statusBox");
  statusBox.textContent = "";
  const title = document.createElement("div");
  title.className = titleClass;
  title.textContent = titleText;
  statusBox.appendChild(title);
  for (const line of lines) {
    const div = document.createElement("div");
    div.className = "muted";
    div.style.marginTop = "4px";
    div.textContent = line;
    statusBox.appendChild(div);
  }
}

// Check whether the active tab is a verified `python -m http.server` origin.
async function checkActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab && tab.url ? tab.url : "";

  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
    setStatusLines(
      "Not a localhost http.server tab",
      "muted",
      ["Open a page served by python -m http.server on localhost or 127.0.0.1."]
    );
    return;
  }

  const res = await chrome.runtime.sendMessage({ __lss: true, op: "status", tabUrl: url });
  if (res && res.ok) {
    const s = res.value;
    setStatusLines(`Verified: ${s.server}`, "ok", [
      `Origin: ${s.origin}`,
      `Bucket(s): ${s.bucketCount} (primary ${s.primaryBucketPrefix}…)`
    ]);
  } else {
    setStatusLines("Not enabled for this origin", "err", [
      (res && res.error) || "Verification failed."
    ]);
  }
}

// Generate a random 256-bit hex key and a shell command to save it under `.cache/`.
document.getElementById("genBtn").addEventListener("click", async () => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const cmd = `mkdir -p .cache && printf "*\\n" > .cache/.gitignore && printf "${key}\\n" >> .cache/localhost-storage.key`;
  const pre = document.getElementById("cmdOut");
  pre.textContent = cmd;
  pre.style.display = "block";
  try {
    await navigator.clipboard.writeText(cmd);
    document.getElementById("genBtn").textContent = "Copied Setup Command!";
    setTimeout(() => {
      document.getElementById("genBtn").textContent = "Generate Setup Command";
    }, 1500);
  } catch {
    // Clipboard optional in popup
  }
});

// Show and copy a concise prompt snippet for LLMs building one-off HTML pages.
const LLM_PROMPT = [
  "This page is served with `python3 -m http.server` and the SimpleHTTPServer shared storage extension.",
  "Persist JSON state across localhost ports using `window.localhostStorage` (async `get(key)`, `set(key, val)`, `remove(key)`, `keys()`, `clear()`).",
  "Wrap calls in try/catch and fall back to `localStorage` if `window.localhostStorage` is undefined or unconfigured.",
  "Never hardcode keys from `.cache/localhost-storage.key` in HTML or JS."
].join(" ");

document.getElementById("llmOut").textContent = LLM_PROMPT;

document.getElementById("llmBtn").addEventListener("click", async () => {
  const btn = document.getElementById("llmBtn");
  try {
    await navigator.clipboard.writeText(LLM_PROMPT);
    btn.textContent = "Copied LLM Prompt!";
    setTimeout(() => {
      btn.textContent = "Copy LLM Prompt";
    }, 1500);
  } catch {
    // Prompt is already visible in #llmOut for manual copying
  }
});

checkActiveTab();
