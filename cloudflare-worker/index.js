// index.js (Cloudflare Worker)
const corsHeaders = {
 "Access-Control-Allow-Origin": "*",
 "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
 "Access-Control-Allow-Headers": "Content-Type, X-Admin-Secret",
 "Content-Type": "application/json"
};

function response(data, status = 200) {
 return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

async function sha256(value) {
 const data = new TextEncoder().encode(value);
 const hash = await crypto.subtle.digest("SHA-256", data);
 return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function hashKey(key) { return sha256(key.trim()); }
async function hashHwid(hwid) { return sha256(hwid.trim().toLowerCase()); }

function generateKey() {
 const bytes = crypto.getRandomValues(new Uint8Array(24));
 const random = [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
 return `SILVERWARE-${random}`;
}

function isAdmin(request, env) {
 const supplied = request.headers.get("X-Admin-Secret");
 return !!env.ADMIN_SECRET && supplied === env.ADMIN_SECRET;
}

export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Root
  if (url.pathname === "/" && request.method === "GET") {
   return response({ service: "Silverware Auth", status: "online", version: "2.0" });
  }

  // Validate
  if (url.pathname === "/validate" && request.method === "POST") {
   if (!env.KEYS) return response({ valid: false, error: "Storage unavailable" }, 500);
   
   let body;
   try { body = await request.json(); } catch { return response({ valid: false, error: "Invalid JSON" }, 400); }

   if (!body.key || !body.hwid) return response({ valid: false, error: "Missing fields" }, 400);

   const keyHash = await hashKey(body.key);
   const deviceHash = await hashHwid(body.hwid);
   const record = await env.KEYS.get(keyHash, "json");

   if (!record || record.revoked) return response({ valid: false, error: "Invalid or revoked key" }, 401);
   if (record.expiresAt !== null && Date.now() >= record.expiresAt) return response({ valid: false, error: "Key expired" }, 401);

   if (!record.hwidHash) {
    record.hwidHash = deviceHash;
    record.activatedAt = Date.now();
    await env.KEYS.put(keyHash, JSON.stringify(record));
   } else if (record.hwidHash !== deviceHash) {
    return response({ valid: false, error: "Already activated on another PC." }, 403);
   }

   // CRITICAL: Return the type here
   return response({ 
    valid: true, 
    type: record.type, // This is either "lifetime" or "24h"
    expiresAt: record.expiresAt,
    message: "Authentication successful" 
   });
  }

  // Create Key (Admin)
  if (url.pathname === "/admin/create" && request.method === "POST") {
   if (!env.KEYS || !isAdmin(request, env)) return response({ error: "Unauthorized" }, 403);
   let body;
   try { body = await request.json(); } catch { return response({ error: "Invalid JSON" }, 400); }
   
   const type = body.type;
   if (!["24h", "lifetime"].includes(type)) return response({ error: "Type must be 24h or lifetime" }, 400);

   const key = generateKey();
   const keyHash = await hashKey(key);
   const expiresAt = type === "24h" ? Date.now() + 24 * 60 * 60 * 1000 : null;

   await env.KEYS.put(keyHash, JSON.stringify({
    type, expiresAt, revoked: false, hwidHash: null, createdAt: Date.now()
   }));

   return response({ success: true, key, type, expiresAt });
  }

  // Revoke (Admin)
  if (url.pathname === "/admin/revoke" && request.method === "POST") {
   if (!env.KEYS || !isAdmin(request, env)) return response({ error: "Unauthorized" }, 403);
   let body;
   try { body = await request.json(); } catch { return response({ error: "Invalid JSON" }, 400); }
   
   const keyHash = await hashKey(body.key);
   const record = await env.KEYS.get(keyHash, "json");
   if (!record) return response({ error: "Key not found" }, 404);
   
   record.revoked = true;
   await env.KEYS.put(keyHash, JSON.stringify(record));
   return response({ success: true, message: "Key revoked" });
  }

  // Unbind (Admin)
  if (url.pathname === "/admin/unbind" && request.method === "POST") {
   if (!env.KEYS || !isAdmin(request, env)) return response({ error: "Unauthorized" }, 403);
   let body;
   try { body = await request.json(); } catch { return response({ error: "Invalid JSON" }, 400); }
   
   const keyHash = await hashKey(body.key);
   const record = await env.KEYS.get(keyHash, "json");
   if (!record) return response({ error: "Key not found" }, 404);
   
   record.hwidHash = null;
   record.activatedAt = null;
   await env.KEYS.put(keyHash, JSON.stringify(record));
   return response({ success: true, message: "Device binding reset" });
  }

  return response({ error: "Endpoint not found" }, 404);
 }
};
