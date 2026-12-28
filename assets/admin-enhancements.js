(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const panel = $("panel");
  if (!panel) return;

  const style = document.createElement("style");
  style.textContent = `
    .sw-admin-toolbar{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin:14px 0}
    .sw-admin-toolbar input,.sw-admin-toolbar select{background:#09090d;border:1px solid #494154;color:#eee;padding:11px 12px;font:11px var(--mono);min-width:170px;flex:1}
    .sw-admin-toolbar button,.sw-mini-btn{background:#171320;border:1px solid #514466;color:#d9c9f5;padding:9px 12px;font:10px var(--mono);cursor:pointer}
    .sw-admin-toolbar button:hover,.sw-mini-btn:hover{border-color:#a77aff;background:#241a34}
    .sw-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:18px 0}
    .sw-stat{padding:17px;border:1px solid #3b334b;background:linear-gradient(145deg,#17141f,#0d0c12)}
    .sw-stat span{display:block;color:#91899f;font:9px var(--mono);letter-spacing:.12em}
    .sw-stat strong{display:block;color:#eee;font-size:26px;margin-top:8px}
    .sw-dashboard-note{color:#898394;font:10px var(--mono);line-height:1.7;margin:8px 0 20px}
    .sw-admin-toolbar button:disabled{opacity:.4;cursor:not-allowed}
    .sw-copy-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    @media(max-width:650px){.sw-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}
  `;
  document.head.appendChild(style);

  const tabs = document.querySelector(".auth-tabs");
  const dashboard = document.createElement("button");
  dashboard.type = "button";
  dashboard.className = "auth-tab";
  dashboard.dataset.tab = "dashboard";
  dashboard.textContent = "OVERVIEW";
  tabs.insertBefore(dashboard, tabs.firstChild);

  const dash = document.createElement("section");
  dash.id = "tab-dashboard";
  dash.hidden = true;
  dash.innerHTML = `
    <div class="eyebrow"><span class="pulse"></span> SYSTEM OVERVIEW</div>
    <div class="sw-stats">
      <div class="sw-stat"><span>ACCOUNTS ON PAGE</span><strong id="sw-stat-accounts">0</strong></div>
      <div class="sw-stat"><span>LICENSES ON PAGE</span><strong id="sw-stat-licenses">0</strong></div>
      <div class="sw-stat"><span>LIFETIME ACCOUNTS</span><strong id="sw-stat-lifetime">0</strong></div>
      <div class="sw-stat"><span>LOCKED LICENSES</span><strong id="sw-stat-locked">0</strong></div>
    </div>
    <p class="sw-dashboard-note">Counts reflect the records currently loaded in the Accounts and Keys tables. Use refresh to reload both lists.</p>
    <div class="sw-admin-toolbar">
      <button type="button" id="sw-refresh-all">↻ REFRESH ALL DATA</button>
      <button type="button" id="sw-export-accounts">↓ EXPORT ACCOUNTS CSV</button>
      <button type="button" id="sw-export-keys">↓ EXPORT KEYS CSV</button>
    </div>
    <div class="sponsor-placeholder">
      <b>ADMIN QUICK ACTIONS</b>
      <span>Issue temporary access, create lifetime licences, revoke keys, reset PC locks, delete accounts, and upload a new DLL using the tabs above.</span>
      <div class="sw-admin-toolbar">
        <button type="button" id="sw-go-accounts">OPEN ACCOUNTS</button>
        <button type="button" id="sw-go-keys">OPEN KEYS</button>
        <button type="button" id="sw-go-actions">OPEN KEY ACTIONS</button>
        <button type="button" id="sw-go-dll">OPEN DLL UPLOAD</button>
      </div>
    </div>
  `;
  const firstTab = $("tab-accounts");
  panel.insertBefore(dash, firstTab);

  function activate(name) {
    document.querySelectorAll(".auth-tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
    ["dashboard","accounts","keys","actions","dll"].forEach(n => {
      const el = $("tab-" + n);
      if (el) el.hidden = n !== name;
    });
  }
  dashboard.addEventListener("click", () => activate("dashboard"));
  document.querySelectorAll(".auth-tab").forEach(tab => {
    if (tab.dataset.tab !== "dashboard") {
      tab.addEventListener("click", () => activate(tab.dataset.tab));
    }
  });

  function addToolbar(tabId, tableId, prefix, placeholder) {
    const tab = $(tabId);
    const table = $(tableId);
    if (!tab || !table) return;
    const bar = document.createElement("div");
    bar.className = "sw-admin-toolbar";
    bar.innerHTML = `
      <input id="${prefix}-search" type="search" placeholder="${placeholder}">
      <button type="button" id="${prefix}-export">↓ EXPORT CSV</button>
      <button type="button" id="${prefix}-refresh">↻ REFRESH</button>
    `;
    const wrap = table.closest(".table-wrap");
    tab.insertBefore(bar, wrap);
    const search = $(prefix + "-search");
    search.addEventListener("input", () => {
      const term = search.value.trim().toLowerCase();
      table.querySelectorAll("tr").forEach(row => {
        row.hidden = !!term && !row.textContent.toLowerCase().includes(term);
      });
      updateStats();
    });
    $(prefix + "-refresh").addEventListener("click", () => {
      if (prefix === "acc") window.loadAccounts?.();
      else window.loadKeys?.();
    });
    $(prefix + "-export").addEventListener("click", () => exportTable(table, prefix + "-export.csv"));
  }

  function exportTable(table, filename) {
    const rows = [...table.querySelectorAll("tr")].filter(r => !r.hidden);
    const csv = rows.map(row => [...row.querySelectorAll("th,td")].map(cell => {
      const value = cell.innerText.replace(/\s+/g, " ").trim().replace(/"/g, '""');
      return '"' + value + '"';
    }).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], {type:"text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  addToolbar("tab-accounts", "acc-body", "acc", "Search username, email, account ID...");
  addToolbar("tab-keys", "key-body", "key", "Search plan, status, owner, expiry...");

  $("sw-refresh-all").addEventListener("click", () => {
    window.loadAccounts?.();
    window.loadKeys?.();
  });
  $("sw-export-accounts").addEventListener("click", () => exportTable($("acc-body"), "silverware-accounts.csv"));
  $("sw-export-keys").addEventListener("click", () => exportTable($("key-body"), "silverware-licenses.csv"));
  [["accounts","sw-go-accounts"],["keys","sw-go-keys"],["actions","sw-go-actions"],["dll","sw-go-dll"]].forEach(([tab,id]) => {
    $(id).addEventListener("click", () => activate(tab));
  });

  function updateStats() {
    const accountRows = [...$("acc-body").querySelectorAll("tr")].filter(r => !r.hidden && r.querySelector("td"));
    const keyRows = [...$("key-body").querySelectorAll("tr")].filter(r => !r.hidden && r.querySelector("td"));
    $("sw-stat-accounts").textContent = accountRows.length;
    $("sw-stat-licenses").textContent = keyRows.length;
    $("sw-stat-lifetime").textContent = accountRows.filter(r => (r.children[2]?.textContent || "").trim().toLowerCase() === "yes").length;
    $("sw-stat-locked").textContent = keyRows.filter(r => (r.children[3]?.textContent || "").trim().toLowerCase() === "locked").length;
  }
  const observer = new MutationObserver(updateStats);
  observer.observe($("acc-body"), {childList:true,subtree:true,characterData:true});
  observer.observe($("key-body"), {childList:true,subtree:true,characterData:true});
  $("acc-body").addEventListener("click", updateStats);
  $("key-body").addEventListener("click", updateStats);
  updateStats();

  function addCopyButton(targetId, buttonId, label) {
    const target = $(targetId);
    if (!target) return;
    const button = document.createElement("button");
    button.type = "button";
    button.id = buttonId;
    button.className = "sw-mini-btn";
    button.textContent = label;
    button.style.marginTop = "8px";
    target.insertAdjacentElement("afterend", button);
    button.addEventListener("click", async () => {
      const value = target.textContent.trim();
      if (!value || /^(FAILED|CONTACTING|UNLOCK|ENTER|$)/i.test(value)) return;
      try {
        await navigator.clipboard.writeText(value);
        button.textContent = "COPIED ✓";
        setTimeout(() => button.textContent = label, 1600);
      } catch {
        button.textContent = "COPY BLOCKED";
      }
    });
  }
  addCopyButton("issued-key", "sw-copy-issued", "COPY 24-HOUR KEY");
  addCopyButton("lifetime-key-output", "sw-copy-lifetime", "COPY LIFETIME KEY");

  // Switch to the overview only after the login gate has actually unlocked.
  const panelObserver = new MutationObserver(() => {
    if (!panel.hidden) activate("dashboard");
  });
  panelObserver.observe(panel, {attributes:true, attributeFilter:["hidden"]});
})();
