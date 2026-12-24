
// SILVERWARE ADMIN PANEL
// Admin secret stays in memory only.

const API = window.SW_API;

let secret = "";
let accCursor = 0;
let keyCursor = 0;
let dllRequest = null;
let selectedDllFile = null;

const $ = (id) => document.getElementById(id);

const msg = (id, text) => {
  const el = $(id);
  if (el) el.textContent = String(text || "").toUpperCase();
};

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
}[c]));

const fmt = (iso) =>
  iso ? String(iso).replace("T", " ").slice(0, 16) : "—";

// --------------------------------------------------
// ADMIN API
// --------------------------------------------------

async function call(path, { method = "GET", body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Secret": secret
    },
    body: body ? JSON.stringify(body) : undefined
  });

  let data = {};

  try {
    data = await res.json();
  } catch (_) {}

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data;
}

// --------------------------------------------------
// LOCK / UNLOCK
// --------------------------------------------------

function lock() {
  if (dllRequest) {
    dllRequest.abort();
    dllRequest = null;
  }

  secret = "";
  selectedDllFile = null;

  $("panel").hidden = true;
  $("gate").hidden = false;
  $("secret").value = "";
  $("dll-file").value = "";
  $("dll-file-info").textContent = "NO FILE SELECTED";

  resetDllProgress();
  msg("dll-status", "SELECT A DLL TO BEGIN.");
}

$("gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  secret = $("secret").value;

  msg("gate-msg", "CHECKING...");

  try {
    await call("/admin/accounts?limit=1");
  } catch (err) {
    secret = "";

    return msg(
      "gate-msg",
      err.message.includes("401") || /Unauthorized/.test(err.message)
        ? "WRONG SECRET."
        : err.message
    );
  }

  $("gate").hidden = true;
  $("panel").hidden = false;

  msg("gate-msg", "");

  loadAccounts();
  loadKeys();
});

$("lock-btn").onclick = lock;

// --------------------------------------------------
// TABS
// --------------------------------------------------

document.querySelectorAll(".auth-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".auth-tab").forEach((t) => {
      t.classList.toggle("active", t === tab);
    });

    ["accounts", "keys", "actions", "dll"].forEach((name) => {
      $(`tab-${name}`).hidden = tab.dataset.tab !== name;
    });
  });
});

// --------------------------------------------------
// ACCOUNTS
// --------------------------------------------------

async function loadAccounts() {
  try {
    const d = await call(
      `/admin/accounts?limit=50&cursor=${accCursor}`
    );

    $("acc-body").innerHTML = d.accounts.length
      ? d.accounts.map((a) => `
          <tr>
            <td>${esc(a.username)}</td>
            <td>${esc(a.email)}</td>
            <td>${a.has_lifetime ? "YES" : "no"}</td>
            <td>${fmt(a.created_at)}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="4">No accounts on this page.</td></tr>`;

    $("acc-page").textContent = `   page ${accCursor / 50 + 1}`;
    $("acc-prev").disabled = accCursor === 0;
    $("acc-next").disabled = d.nextCursor === null;

  } catch (err) {
    msg("admin-msg", err.message);
  }
}

// --------------------------------------------------
// KEYS
// --------------------------------------------------

async function loadKeys() {
  try {
    const d = await call(
      `/admin/licenses?limit=50&cursor=${keyCursor}`
    );

    $("key-body").innerHTML = d.licenses.length
      ? d.licenses.map((k) => `
          <tr>
            <td>${k.plan === "lifetime" ? "LIFETIME" : "24H"}</td>
            <td>${esc(k.status)}</td>
            <td>${esc(k.username || k.email)}</td>
            <td>${k.device_locked ? "locked" : "free"}</td>
            <td>${fmt(k.expires_at)}</td>
            <td>${fmt(k.created_at)}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="6">No keys on this page.</td></tr>`;

    $("key-page").textContent = `   page ${keyCursor / 50 + 1}`;
    $("key-prev").disabled = keyCursor === 0;
    $("key-next").disabled = d.nextCursor === null;

  } catch (err) {
    msg("admin-msg", err.message);
  }
}

$("acc-prev").onclick = () => {
  accCursor = Math.max(0, accCursor - 50);
  loadAccounts();
};

$("acc-next").onclick = () => {
  accCursor += 50;
  loadAccounts();
};

$("key-prev").onclick = () => {
  keyCursor = Math.max(0, keyCursor - 50);
  loadKeys();
};

$("key-next").onclick = () => {
  keyCursor += 50;
  loadKeys();
};

// --------------------------------------------------
// ISSUE 24-HOUR KEY
// --------------------------------------------------

$("issue-24").onclick = async () => {
  try {
    const d = await call("/admin/create", {
      method: "POST",
      body: { type: "24h" }
    });

    $("issued-key").textContent = d.key;
    msg("admin-msg", "24-HOUR KEY CREATED. COPY IT NOW.");

    loadKeys();

  } catch (err) {
    msg("admin-msg", err.message);
  }
};

// --------------------------------------------------
// GRANT LIFETIME
// --------------------------------------------------

$("life-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const username = $("life-user").value.trim();

  if (!username) {
    return msg("admin-msg", "ENTER A USERNAME.");
  }

  try {
    await call("/admin/create", {
      method: "POST",
      body: { type: "lifetime", username }
    });

    msg("admin-msg", `LIFETIME GRANTED TO ${username}.`);

    $("life-user").value = "";

    loadKeys();
    loadAccounts();

  } catch (err) {
    msg("admin-msg", err.message);
  }
});

// --------------------------------------------------
// REVOKE KEY
// --------------------------------------------------

$("revoke-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const key = $("revoke-key").value.trim();

  if (!key) {
    return msg("admin-msg", "PASTE A KEY.");
  }

  if (!confirm("Revoke this key? The user loses access immediately.")) {
    return;
  }

  try {
    await call("/admin/revoke", {
      method: "POST",
      body: { key }
    });

    msg("admin-msg", "KEY REVOKED.");

    $("revoke-key").value = "";

    loadKeys();

  } catch (err) {
    msg("admin-msg", err.message);
  }
});

// --------------------------------------------------
// RESET PC LOCK
// --------------------------------------------------

$("unbind-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const what = $("unbind-what").value.trim();

  if (!what) {
    return msg("admin-msg", "ENTER A KEY OR USERNAME.");
  }

  const body = /^(SW|SILVERWARE)-/i.test(what)
    ? { key: what }
    : { username: what };

  try {
    await call("/admin/unbind", {
      method: "POST",
      body
    });

    msg("admin-msg", "PC LOCK RESET.");

    $("unbind-what").value = "";

    loadKeys();

  } catch (err) {
    msg("admin-msg", err.message);
  }
});

// --------------------------------------------------
// DLL UPLOAD HELPERS
// --------------------------------------------------

function resetDllProgress() {
  $("dll-progress-bar").style.width = "0%";
  $("dll-progress-text").textContent = "0%";
  $("dll-hash").textContent = "NOT CALCULATED";
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;

  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function setDllProgress(percent) {
  const value = Math.max(0, Math.min(100, percent));

  $("dll-progress-bar").style.width = `${value}%`;
  $("dll-progress-text").textContent = `${Math.round(value)}%`;
}

async function calculateSha256(file) {
  if (!crypto.subtle) {
    throw new Error("SHA-256 IS NOT AVAILABLE. USE HTTPS.");
  }

  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);

  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// --------------------------------------------------
// SELECT DLL
// --------------------------------------------------

function selectDll(file) {
  if (!file) return;

  if (!file.name.toLowerCase().endsWith(".dll")) {
    selectedDllFile = null;
    $("dll-file").value = "";
    $("dll-file-info").textContent = "INVALID FILE";
    resetDllProgress();
    return msg("dll-status", "PLEASE SELECT A DLL FILE.");
  }

  if (file.size === 0) {
    selectedDllFile = null;
    $("dll-file").value = "";
    $("dll-file-info").textContent = "EMPTY FILE";
    resetDllProgress();
    return msg("dll-status", "THE SELECTED FILE IS EMPTY.");
  }

  selectedDllFile = file;

  resetDllProgress();

  $("dll-file-info").textContent =
    `${file.name} — ${formatBytes(file.size)}`;

  msg("dll-status", "READY TO UPLOAD.");
}

$("dll-file").addEventListener("change", () => {
  selectDll($("dll-file").files[0]);
});

// --------------------------------------------------
// DRAG AND DROP
// --------------------------------------------------

const dropZone = $("dll-drop-zone");
const fileInput = $("dll-file");

dropZone.addEventListener("click", () => {
  fileInput.click();
});

dropZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});

["dragenter", "dragover"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZone.classList.add("drag-active");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropZone.classList.remove("drag-active");
  });
});

dropZone.addEventListener("drop", (e) => {
  const files = e.dataTransfer.files;

  if (!files || files.length === 0) return;

  if (files.length > 1) {
    msg("dll-status", "PLEASE DROP ONE DLL AT A TIME.");
    return;
  }

  selectDll(files[0]);
});

// --------------------------------------------------
// UPLOAD DLL
// --------------------------------------------------

$("dll-upload-btn").addEventListener("click", async () => {
  const file = selectedDllFile;

  if (!secret) {
    return msg("dll-status", "ADMIN SESSION EXPIRED. UNLOCK AGAIN.");
  }

  if (!file) {
    return msg("dll-status", "SELECT A DLL FIRST.");
  }

  if (dllRequest) {
    return msg("dll-status", "AN UPLOAD IS ALREADY RUNNING.");
  }

  const button = $("dll-upload-btn");

  button.disabled = true;
  button.textContent = "CALCULATING HASH...";

  resetDllProgress();

  try {
    const hash = await calculateSha256(file);

    if (!secret) {
      throw new Error("ADMIN SESSION EXPIRED.");
    }

    $("dll-hash").textContent = hash;

    msg("dll-status", "HASH CALCULATED. STARTING UPLOAD...");

    button.textContent = "UPLOADING...";

    const xhr = new XMLHttpRequest();
    dllRequest = xhr;

    xhr.open("POST", `${API}/admin/dll`, true);

    xhr.setRequestHeader("X-Admin-Secret", secret);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");

    const result = await new Promise((resolve, reject) => {
      xhr.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable) {
          const percent = (event.loaded / event.total) * 100;

          setDllProgress(percent);
          msg("dll-status", `UPLOADING ${Math.round(percent)}%`);
        }
      });

      xhr.onload = () => {
        let data = {};

        try {
          data = JSON.parse(xhr.responseText);
        } catch (_) {}

        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          reject(
            new Error(data.error || `UPLOAD FAILED (${xhr.status})`)
          );
        }
      };

      xhr.onerror = () => {
        reject(new Error("NETWORK ERROR. CHECK WORKER CORS SETTINGS."));
      };

      xhr.onabort = () => {
        reject(new Error("UPLOAD CANCELLED."));
      };

      xhr.ontimeout = () => {
        reject(new Error("UPLOAD TIMED OUT."));
      };

      xhr.timeout = 10 * 60 * 1000;

      xhr.send(file);
    });

    setDllProgress(100);

    msg("dll-status", "DLL UPLOADED SUCCESSFULLY.");
    msg("admin-msg", "NEW DLL BUILD UPLOADED TO CLOUDFLARE.");

    $("dll-file-info").textContent =
      `${file.name} — ${formatBytes(file.size)} — UPLOADED`;

  } catch (err) {
    msg("dll-status", err.message);

  } finally {
    dllRequest = null;
    button.disabled = false;
    button.innerHTML = 'Upload DLL <span>↗</span>';
  }
});
