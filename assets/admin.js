
// SILVERWARE ADMIN PANEL

const API = window.SW_API;
let secret = "";
let accCursor = 0;
let keyCursor = 0;
let dllRequest = null;
let selectedDllFile = null;

const $ = id => document.getElementById(id);

// Safety guard: admin action forms must never navigate back to the login page.
// The unlock form is the only form allowed to perform its own submit flow.
document.addEventListener("submit", event => {
  const form = event.target;
  if (form && form.id !== "gate-form") event.preventDefault();
}, true);

const msg = (id, text) => {
  $(id).textContent = String(text || "").toUpperCase();
};

const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));

const fmt = value => value ? String(value).replace("T"," ").slice(0,16) : "—";

async function call(path, {method="GET",body}={}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers:{
      "Content-Type":"application/json",
      "X-Admin-Secret":secret
    },
    body:body ? JSON.stringify(body) : undefined
  });

  let data={};
  try { data=await response.json(); } catch(e) {}

  if(!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

// LOGIN

function lock() {
  if(dllRequest) dllRequest.abort();
  dllRequest=null;
  secret="";
  selectedDllFile=null;
  $("panel").hidden=true;
  $("gate").hidden=false;
  $("secret").value="";
  $("dll-file").value="";
  $("dll-file-info").textContent="NO FILE SELECTED";
  resetProgress();
}

$("gate-form").addEventListener("submit",async e=>{
  e.preventDefault();
  secret=$("secret").value;
  msg("gate-msg","CHECKING...");

  try {
    await call("/admin/accounts?limit=1");
    $("gate").hidden=true;
    $("panel").hidden=false;
    loadAccounts();
    loadKeys();
  } catch(error) {
    secret="";
    msg("gate-msg",error.message);
  }
});

$("lock-btn").onclick=lock;

// TABS

document.querySelectorAll(".auth-tab").forEach(tab=>{
  tab.addEventListener("click",()=>{
    document.querySelectorAll(".auth-tab").forEach(t=>t.classList.toggle("active",t===tab));
    ["accounts","keys","actions","dll"].forEach(name=>{
      $(`tab-${name}`).hidden=tab.dataset.tab!==name;
    });
  });
});

// ACCOUNTS

async function loadAccounts() {
  try {
    const d=await call(`/admin/accounts?limit=50&cursor=${accCursor}`);
    $("acc-body").innerHTML=d.accounts.length
      ? d.accounts.map(a=>`<tr><td>${esc(a.username)}</td><td>${esc(a.email)}</td><td>${a.has_lifetime?"YES":"no"}</td><td>${fmt(a.created_at)}</td><td><button class="button ghost" type="button" data-delete-account="${esc(a.account_id)}" style="padding:6px 9px">Delete</button></td></tr>`).join("")
      : `<tr><td colspan="5">No accounts.</td></tr>`;
    $("acc-page").textContent=`Page ${accCursor/50+1}`;
    $("acc-prev").disabled=accCursor===0;
    $("acc-next").disabled=d.nextCursor===null;
  } catch(e) { msg("admin-msg",e.message); }
}

// ACCOUNT DELETION

$("acc-body").addEventListener("click",async e=>{
  const button=e.target.closest("[data-delete-account]");
  if(!button)return;
  const accountId=button.dataset.deleteAccount;
  if(!accountId)return;
  if(!confirm("Permanently delete this account? Its active licences will be revoked and login sessions removed. Historical payment/order records will be retained."))return;
  button.disabled=true;
  try {
    await call("/admin/delete-account",{method:"POST",body:{accountId}});
    msg("admin-msg","ACCOUNT DELETED. LICENCES REVOKED; ORDER HISTORY PRESERVED.");
    loadAccounts();loadKeys();
  } catch(error) {
    button.disabled=false;
    msg("admin-msg",error.message);
  }
});

// KEYS

async function loadKeys() {
  try {
    const d=await call(`/admin/licenses?limit=50&cursor=${keyCursor}`);
    $("key-body").innerHTML=d.licenses.length
      ? d.licenses.map(k=>`<tr><td>${esc(k.plan)}</td><td>${esc(k.status)}</td><td>${esc(k.username||k.email)}</td><td>${k.device_locked?"locked":"free"}</td><td>${fmt(k.expires_at)}</td><td>${fmt(k.created_at)}</td></tr>`).join("")
      : `<tr><td colspan="6">No keys.</td></tr>`;
    $("key-page").textContent=`Page ${keyCursor/50+1}`;
    $("key-prev").disabled=keyCursor===0;
    $("key-next").disabled=d.nextCursor===null;
  } catch(e) { msg("admin-msg",e.message); }
}

$("acc-prev").onclick=()=>{accCursor=Math.max(0,accCursor-50);loadAccounts();};
$("acc-next").onclick=()=>{accCursor+=50;loadAccounts();};
$("key-prev").onclick=()=>{keyCursor=Math.max(0,keyCursor-50);loadKeys();};
$("key-next").onclick=()=>{keyCursor+=50;loadKeys();};

// KEY ACTIONS

$("issue-24").onclick=async()=>{
  const email=$("issue-24-email").value.trim();

  if(email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(email)) {
    msg("admin-msg","ENTER A VALID EMAIL ADDRESS OR LEAVE IT BLANK.");
    return;
  }

  const button=$("issue-24");
  button.disabled=true;
  button.textContent="CREATING KEY...";

  try {
    const body={type:"24h"};
    if(email) body.email=email;

    const d=await call("/admin/create",{method:"POST",body});
    if(!d || !d.key) throw new Error((d && d.error) || "The server did not return a key.");

    $("issued-key").textContent=d.key;
    $("issue-24-email").value="";

    const status=d.emailSent
      ? "24-HOUR KEY CREATED AND EMAIL SENT."
      : email
        ? (d.message || "KEY CREATED, BUT EMAIL WAS NOT SENT.")
        : "24-HOUR KEY CREATED. NO EMAIL REQUESTED.";

    msg("admin-msg",status);
    loadKeys();
  } catch(e) {
    msg("admin-msg",e.message);
  } finally {
    button.disabled=false;
    button.textContent="Create key";
  }
};

let lifetimeRequestPending = false;

async function createLifetimeKey(event) {
  if(event && typeof event.preventDefault === "function") event.preventDefault();
  if(lifetimeRequestPending) return;

  const username=$("life-user").value.trim();
  const email=$("life-email").value.trim();
  const output=$("lifetime-key-output");
  const button=$("life-create-btn");

  if(!secret) {
    output.textContent="UNLOCK THE ADMIN PANEL FIRST.";
    msg("admin-msg","ADMIN SESSION LOCKED.");
    return;
  }

  if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    output.textContent="ENTER A VALID EMAIL ADDRESS.";
    msg("admin-msg","ENTER A VALID EMAIL ADDRESS.");
    return;
  }

  lifetimeRequestPending=true;
  button.disabled=true;
  button.textContent="CREATING KEY...";
  output.textContent="CONTACTING SILVERWARE SERVER...";
  msg("admin-msg","REQUESTING LIFETIME ACCESS...");

  try {
    // Match the documented /admin/create endpoint used by the 24-hour key action.
    const body={type:"lifetime"};
    if(username) body.username=username;
    if(email) body.email=email;

    const d=await call("/admin/create",{method:"POST",body});
    if(!d || !d.key) throw new Error((d && d.error) || "The server did not return a key.");

    output.textContent=d.key;
    msg("admin-msg",username||email?"LIFETIME KEY CREATED.":"UNASSIGNED LIFETIME KEY CREATED.");
    $("life-user").value="";
    $("life-email").value="";
    loadKeys();
    loadAccounts();
  } catch(error) {
    console.error("Lifetime key creation failed:",error);
    output.textContent="FAILED: "+(error && error.message ? error.message : String(error));
    msg("admin-msg",error && error.message ? error.message : "LIFETIME KEY REQUEST FAILED.");
  } finally {
    lifetimeRequestPending=false;
    button.disabled=false;
    button.textContent="CREATE LIFETIME KEY";
  }
}

// Bind mouse click and Enter-key submission through this external script.
$("life-create-btn").addEventListener("click",createLifetimeKey);
$("life-form").addEventListener("submit",createLifetimeKey);
window.createLifetimeKey=createLifetimeKey;

$("revoke-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const key=$("revoke-key").value.trim();
  if(!key)return msg("admin-msg","PASTE A KEY.");
  if(!confirm("Revoke this key?"))return;
  try {
    await call("/admin/revoke",{method:"POST",body:{key}});
    msg("admin-msg","KEY REVOKED.");
    $("revoke-key").value="";
    loadKeys();
  } catch(e) {msg("admin-msg",e.message);}
});

$("unbind-form").addEventListener("submit",async e=>{
  e.preventDefault();
  const what=$("unbind-what").value.trim();
  if(!what)return msg("admin-msg","ENTER A KEY OR USERNAME.");
  const body=/^(SW|SILVERWARE)-/i.test(what)?{key:what}:{username:what};
  try {
    await call("/admin/unbind",{method:"POST",body});
    msg("admin-msg","PC LOCK RESET.");
    $("unbind-what").value="";
    loadKeys();
  } catch(e) {msg("admin-msg",e.message);}
});

// DLL HELPERS

function resetProgress() {
  $("dll-progress-bar").style.width="0%";
  $("dll-progress-text").textContent="0%";
  $("dll-hash").textContent="NOT CALCULATED";
}

function formatBytes(bytes) {
  if(bytes<1024)return `${bytes} B`;
  if(bytes<1048576)return `${(bytes/1024).toFixed(2)} KB`;
  return `${(bytes/1048576).toFixed(2)} MB`;
}

function setProgress(value) {
  const n=Math.max(0,Math.min(100,value));
  $("dll-progress-bar").style.width=`${n}%`;
  $("dll-progress-text").textContent=`${Math.round(n)}%`;
}

function selectDll(file) {
  if(!file)return;

  if(!file.name.toLowerCase().endsWith(".dll")) {
    selectedDllFile=null;
    msg("dll-status","INVALID FILE. SELECT A DLL.");
    return;
  }

  if(!file.size) {
    selectedDllFile=null;
    msg("dll-status","FILE IS EMPTY.");
    return;
  }

  selectedDllFile=file;
  resetProgress();
  $("dll-file-info").textContent=`${file.name} — ${formatBytes(file.size)}`;
  msg("dll-status","FILE SELECTED. READY TO UPLOAD.");
}

// FILE PICKER

const dropZone=$("dll-drop-zone");
const fileInput=$("dll-file");

dropZone.addEventListener("click",()=>fileInput.click());

fileInput.addEventListener("change",()=>{
  selectDll(fileInput.files[0]);
});

// DRAG AND DROP

// Prevent browser navigation when a file is dropped anywhere on the page.
["dragenter","dragover","dragleave","drop"].forEach(eventName=>{
  document.addEventListener(eventName,e=>{
    e.preventDefault();
  });
});

dropZone.addEventListener("dragenter",e=>{
  e.preventDefault();
  e.stopPropagation();
  dropZone.classList.add("drag-active");
});

dropZone.addEventListener("dragover",e=>{
  e.preventDefault();
  e.stopPropagation();
  e.dataTransfer.dropEffect="copy";
  dropZone.classList.add("drag-active");
});

dropZone.addEventListener("dragleave",e=>{
  e.preventDefault();
  e.stopPropagation();

  if(!dropZone.contains(e.relatedTarget)) {
    dropZone.classList.remove("drag-active");
  }
});

dropZone.addEventListener("drop",e=>{
  e.preventDefault();
  e.stopPropagation();
  dropZone.classList.remove("drag-active");

  const files=e.dataTransfer?.files;

  if(!files || files.length===0) {
    msg("dll-status","NO FILE DETECTED.");
    return;
  }

  if(files.length!==1) {
    msg("dll-status","DROP ONE FILE AT A TIME.");
    return;
  }

  const file=files[0];

  selectDll(file);

  if(selectedDllFile) {
    const transfer=new DataTransfer();
    transfer.items.add(file);
    fileInput.files=transfer.files;
  }
});

// SHA-256

async function calculateSha256(file) {
  if(!crypto.subtle)throw new Error("SHA-256 REQUIRES HTTPS.");
  const buffer=await file.arrayBuffer();
  const digest=await crypto.subtle.digest("SHA-256",buffer);
  return Array.from(new Uint8Array(digest))
    .map(b=>b.toString(16).padStart(2,"0")).join("");
}

// UPLOAD

$("dll-upload-btn").addEventListener("click",async()=>{
  if(!secret)return msg("dll-status","ADMIN SESSION EXPIRED.");
  if(!selectedDllFile)return msg("dll-status","SELECT OR DROP A DLL FIRST.");
  if(dllRequest)return msg("dll-status","UPLOAD ALREADY RUNNING.");

  const file=selectedDllFile;
  const button=$("dll-upload-btn");

  button.disabled=true;
  button.textContent="CALCULATING HASH...";

  try {
    const hash=await calculateSha256(file);
    $("dll-hash").textContent=hash;

    const xhr=new XMLHttpRequest();
    dllRequest=xhr;

    xhr.open("POST",`${API}/admin/dll`,true);
    xhr.setRequestHeader("X-Admin-Secret",secret);
    xhr.setRequestHeader("Content-Type","application/octet-stream");

    const result=await new Promise((resolve,reject)=>{
      xhr.upload.onprogress=e=>{
        if(e.lengthComputable) {
          setProgress(e.loaded/e.total*100);
          msg("dll-status",`UPLOADING ${Math.round(e.loaded/e.total*100)}%`);
        }
      };

      xhr.onload=()=>{
        let data={};
        try {data=JSON.parse(xhr.responseText);} catch(e){}
        if(xhr.status>=200 && xhr.status<300)resolve(data);
        else reject(new Error(data.error||`UPLOAD FAILED (${xhr.status})`));
      };

      xhr.onerror=()=>reject(new Error("NETWORK OR CORS ERROR."));
      xhr.onabort=()=>reject(new Error("UPLOAD CANCELLED."));
      xhr.ontimeout=()=>reject(new Error("UPLOAD TIMED OUT."));
      xhr.timeout=600000;
      xhr.send(file);
    });

    setProgress(100);
    msg("dll-status","UPLOAD SUCCESSFUL.");
    msg("admin-msg","DLL UPLOADED.");
    $("dll-file-info").textContent=`${file.name} — ${formatBytes(file.size)} — UPLOADED`;

  } catch(e) {
    msg("dll-status",e.message);
  } finally {
    dllRequest=null;
    button.disabled=false;
    button.textContent="UPLOAD DLL ↗";
  }
});
