const ALLOWED_ORIGIN = (env) => env.SITE_ORIGIN || "";
const corsHeaders = (origin, env) => ({
  "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN(env) ? origin : "null",
  "Vary": "Origin",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Admin-Secret",
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
});
const reply = (data, status, origin, env) =>
  new Response(JSON.stringify(data), { status, headers: corsHeaders(origin, env) });
const hex = (bytes) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
const fromHex = (s) => new Uint8Array((s.match(/.{1,2}/g) || []).map(x => parseInt(x, 16)));
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const randomPart = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, b => chars[b % chars.length]).join("");
};
const newLicenseKey = () => `SILVERWARE-${randomPart()}-${randomPart()}-${randomPart()}-${randomPart()}`;
const normalizeEmail = (s) => String(s || "").trim().toLowerCase().slice(0, 254);
const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const nowIso = () => new Date().toISOString();

// ---------------------------------------------------------------------------
// Accounts (lifetime login)
// ---------------------------------------------------------------------------
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000; // Cloudflare Workers' maximum for PBKDF2
const DUMMY_SALT = new Uint8Array(16);
const clientIp = (request) => request.headers.get("CF-Connecting-IP") || "unknown";

async function pbkdf2(password, saltBytes, iterations) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations }, material, 256));
}
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { hash: await pbkdf2(password, salt, PBKDF2_ITERATIONS), salt: hex(salt), iterations: PBKDF2_ITERATIONS };
}
// Always does the same amount of work, so unknown emails cannot be told apart by timing.
async function verifyPassword(password, account) {
  if (!account) { await pbkdf2(password, DUMMY_SALT, PBKDF2_ITERATIONS); return false; }
  const candidate = await pbkdf2(password, fromHex(account.pw_salt), account.pw_iter);
  return safeEqual(candidate, account.pw_hash);
}
async function rateLimit(env, bucket, max, windowSeconds) {
  const id = await sha256(bucket);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.LICENSES.prepare("SELECT count, window_start FROM rate_limits WHERE bucket = ?").bind(id).first();
  if (!row || now - row.window_start >= windowSeconds) {
    await env.LICENSES.prepare(
      "INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET count = 1, window_start = excluded.window_start"
    ).bind(id, now).run();
    return true;
  }
  if (row.count >= max) return false;
  await env.LICENSES.prepare("UPDATE rate_limits SET count = count + 1 WHERE bucket = ?").bind(id).run();
  return true;
}
async function createSession(env, accountId) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  await env.LICENSES.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowIso()).run();
  await env.LICENSES.prepare("INSERT INTO sessions (token_hash, account_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token), accountId, expires, nowIso()).run();
  return token;
}
async function accountFromRequest(request, env) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") || "");
  if (!m) return null;
  const row = await env.LICENSES.prepare(
    "SELECT a.account_id, a.email, a.created_at, s.expires_at FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?"
  ).bind(await sha256(m[1])).first();
  if (!row || Date.parse(row.expires_at) <= Date.now()) return null;
  return row;
}
const lifetimeLicenseFor = (env, accountId) => env.LICENSES.prepare(
  "SELECT key_hash, key_ciphertext, key_iv, hwid_hash FROM licenses WHERE account_id = ? AND plan = 'lifetime' AND status = 'active' LIMIT 1"
).bind(accountId).first();
const isAdmin = (request, env) => {
  if (!env.ADMIN_SECRET) return false;
  const supplied = request.headers.get("X-Admin-Secret") || (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  return safeEqual(supplied, env.ADMIN_SECRET);
};
const hashHwid = (hwid) => sha256(String(hwid).trim().toLowerCase());
const validHwid = (h) => typeof h === "string" && h.trim().length >= 8 && h.length <= 200;
// Binds a licence to the first PC that uses it. Returns false if it is bound to a different PC.
async function bindDevice(env, keyHash, currentHash, hwid) {
  const device = await hashHwid(hwid);
  if (!currentHash) {
    const r = await env.LICENSES.prepare("UPDATE licenses SET hwid_hash = ? WHERE key_hash = ? AND hwid_hash IS NULL").bind(device, keyHash).run();
    if (r.meta?.changes) return true;
    const again = await env.LICENSES.prepare("SELECT hwid_hash FROM licenses WHERE key_hash = ?").bind(keyHash).first();
    return again?.hwid_hash === device;
  }
  return currentHash === device;
}
const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
// Accepts a username or an email address.
const findAccount = (env, identifier) => {
  const id = String(identifier || "").trim().toLowerCase();
  return id.includes("@")
    ? env.LICENSES.prepare("SELECT * FROM accounts WHERE email = ?").bind(id).first()
    : env.LICENSES.prepare("SELECT * FROM accounts WHERE username_lc = ?").bind(id).first();
};
async function createAccount(env, { email, username, password, googleSub = null }) {
  if (await env.LICENSES.prepare("SELECT 1 AS x FROM accounts WHERE email = ?").bind(email).first()) return { error: "An account with this email already exists" };
  if (await env.LICENSES.prepare("SELECT 1 AS x FROM accounts WHERE username_lc = ?").bind(username.toLowerCase()).first()) return { error: "That username is taken" };
  const pw = await hashPassword(password);
  const accountId = crypto.randomUUID();
  try {
    await env.LICENSES.prepare(
      "INSERT INTO accounts (account_id, email, username, username_lc, pw_hash, pw_salt, pw_iter, google_sub, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(accountId, email, username, username.toLowerCase(), pw.hash, pw.salt, pw.iterations, googleSub, nowIso()).run();
  } catch (_) { return { error: "That username or email is already in use" }; }
  return { accountId };
}
const readJson = async (request) => { try { return await request.json(); } catch { return null; } };

async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function hmacHex(secret, message, algorithm = "SHA-256") {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: algorithm }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
// Accepts a base64 32-byte key, or ANY text (stretched to 32 bytes with SHA-256), so a mistyped secret can't crash the Worker.
async function encryptionKeyBytes(env) {
  const secret = env.LICENSE_ENCRYPTION_KEY || "";
  if (!secret) throw new Error("LICENSE_ENCRYPTION_KEY secret is not set");
  try { const raw = unb64(secret); if (raw.length === 32) return raw; } catch (_) {}
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
}
async function encryptKey(key, env) {
  const raw = await encryptionKeyBytes(env);
  const cryptoKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, new TextEncoder().encode(key));
  return { ciphertext: b64(ciphertext), iv: b64(iv) };
}
async function decryptKey(ciphertext, iv, env) {
  const raw = await encryptionKeyBytes(env);
  const cryptoKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, cryptoKey, unb64(ciphertext));
  return new TextDecoder().decode(plain);
}
async function sendLicenseEmail(email, key, plan, expiresAt, env, idempotencyKey) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new Error("Email delivery is not configured");
  const expiry = expiresAt ? new Date(expiresAt).toLocaleString("en-GB", { timeZone: "UTC" }) + " UTC" : "No expiry";
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `silverware-license-${idempotencyKey}`
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [email],
      subject: "Your Silverware access key",
      text: `Your Silverware ${plan === "lifetime" ? "Lifetime" : "24-hour"} access key is:\n\n${key}\n\nExpiry: ${expiry}\n\nKeep this key private. If you did not request it, contact the Silverware project owner.`,
      html: `<div style="font-family:Arial,sans-serif;background:#0b0a10;color:#f1f0f5;padding:28px"><h1 style="color:#b69aff">SILVERWARE</h1><p>Your ${plan === "lifetime" ? "Lifetime" : "24-hour"} access key:</p><p style="font-size:20px;letter-spacing:2px;background:#191522;padding:18px">${key}</p><p>Expiry: ${expiry}</p><p style="color:#aaa">Keep this key private.</p></div>`
    })
  });
  if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
}
async function verifyTurnstile(token, request, env) {
  if (!env.TURNSTILE_SECRET) throw new Error("Turnstile is not configured");
  if (!token) return false;
  const form = new FormData();
  form.set("secret", env.TURNSTILE_SECRET);
  form.set("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.set("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const result = await res.json();
  return result.success === true;
}
async function createOfferwallUrl(claimId, env) {
  if (!env.OFFERWALL_PUBLIC_KEY || !env.OFFERWALL_PRIVATE_SECRET) throw new Error("Offerwall.me credentials are not configured");
  const expiry = String(Math.floor(Date.now() / 1000) + 3600);
  const message = `offerwall-user-v1\n${env.OFFERWALL_PUBLIC_KEY}\n${claimId}\n${expiry}`;
  const signature = await hmacHex(env.OFFERWALL_PRIVATE_SECRET, message);
  return `https://offerwall.me/offerwall/${encodeURIComponent(env.OFFERWALL_PUBLIC_KEY)}/${encodeURIComponent(claimId)}?identityExpires=${expiry}&identitySignature=${signature}`;
}
async function verifyStripeSignature(rawBody, header, secret) {
  if (!header || !secret) return false;
  const parts = header.split(",").map(x => x.trim());
  const timestamp = parts.find(x => x.startsWith("t="))?.slice(2);
  const signatures = parts.filter(x => x.startsWith("v1=")).map(x => x.slice(3));
  if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = await hmacHex(secret, `${timestamp}.${rawBody}`);
  return signatures.some(sig => safeEqual(sig, expected));
}
async function makeLicense(env, { plan, email, expiresAt, orderId = null, claimId = null, accountId = null }) {
  const key = newLicenseKey();
  const keyHash = await sha256(key);
  const encrypted = await encryptKey(key, env);
  await env.LICENSES.prepare(
    `INSERT INTO licenses (key_hash, key_ciphertext, key_iv, plan, status, email, expires_at, order_id, claim_id, account_id, created_at)
     VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`
  ).bind(keyHash, encrypted.ciphertext, encrypted.iv, plan, email, expiresAt, orderId, claimId, accountId, nowIso()).run();
  return { key, keyHash, ciphertext: encrypted.ciphertext, iv: encrypted.iv };
}
async function issueLifetimeFromSession(session, event, env) {
  if (session.payment_status !== "paid" || session.mode !== "payment" ||
      session.currency !== "gbp" || session.amount_total !== 1000) return;
  const orderId = session.metadata?.order_id;
  if (!orderId) return;
  const order = await env.LICENSES.prepare("SELECT * FROM orders WHERE order_id = ?").bind(orderId).first();
  if (!order || order.stripe_session_id !== session.id || order.email !== normalizeEmail(session.customer_details?.email || session.customer_email)) return;

  let license = await env.LICENSES.prepare("SELECT * FROM licenses WHERE order_id = ?").bind(orderId).first();
  if (!license) {
    const created = await makeLicense(env, { plan: "lifetime", email: order.email, expiresAt: null, orderId, accountId: order.account_id || null });
    license = await env.LICENSES.prepare("SELECT * FROM licenses WHERE key_hash = ?").bind(created.keyHash).first();
  }
  await env.LICENSES.prepare("UPDATE orders SET status = 'paid', payment_intent = ?, paid_at = COALESCE(paid_at, ?) WHERE order_id = ?")
    .bind(typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || null, nowIso(), orderId).run();
  await env.LICENSES.prepare("INSERT OR IGNORE INTO stripe_events (event_id, event_type, received_at) VALUES (?, ?, ?)")
    .bind(event.id, event.type, nowIso()).run();

  if (!license.email_sent_at) {
    const key = await decryptKey(license.key_ciphertext, license.key_iv, env);
    await sendLicenseEmail(license.email, key, license.plan, license.expires_at, env, orderId);
    await env.LICENSES.prepare("UPDATE licenses SET email_sent_at = ? WHERE key_hash = ?")
      .bind(nowIso(), license.key_hash).run();
  }
}
async function handleOfferwallPostback(request, env) {
  const params = new URL(request.url).searchParams;
  if (request.method === "POST") {
    const body = await request.text();
    const form = new URLSearchParams(body);
    for (const [key, value] of form) if (!params.has(key)) params.set(key, value);
  }
  const subId = params.get("subId") || "";
  const transId = params.get("transId") || "";
  const reward = params.get("reward") || "";
  const status = params.get("status") || "";
  const signature = (params.get("signature") || "").toLowerCase();
  if (!subId || !transId || !/^\d+(\.\d+)?$/.test(reward) || !["1", "2"].includes(status) || !/^[a-f0-9]{32}$/.test(signature)) {
    return new Response("bad request", { status: 400 });
  }
  // Offerwall.me's documented postback signature: MD5(subId + transId + reward + private secret).
  const expected = md5Hex(subId + transId + reward + (env.OFFERWALL_PRIVATE_SECRET || ""));
  if (!safeEqual(signature, expected)) return new Response("invalid signature", { status: 403 });

  const claim = await env.LICENSES.prepare("SELECT * FROM offerwall_claims WHERE claim_id = ?").bind(subId).first();
  if (!claim) return new Response("unknown claim", { status: 404 });

  if (status === "2") {
    const tx = await env.LICENSES.prepare("SELECT * FROM offerwall_transactions WHERE trans_id = ?").bind(transId).first();
    if (tx) {
      await env.LICENSES.prepare("UPDATE offerwall_transactions SET status = 'reversed' WHERE trans_id = ?").bind(transId).run();
      if (tx.key_hash) await env.LICENSES.prepare("UPDATE licenses SET status = 'revoked' WHERE key_hash = ?").bind(tx.key_hash).run();
    }
    return new Response("ok", { status: 200 });
  }

  const existing = await env.LICENSES.prepare("SELECT * FROM offerwall_transactions WHERE trans_id = ?").bind(transId).first();
  if (existing) {
    const priorLicense = existing.key_hash
      ? await env.LICENSES.prepare("SELECT * FROM licenses WHERE key_hash = ?").bind(existing.key_hash).first()
      : null;
    if (priorLicense && !priorLicense.email_sent_at) {
      try { // email is best-effort: the key is already shown on the website
        const priorKey = await decryptKey(priorLicense.key_ciphertext, priorLicense.key_iv, env);
        await sendLicenseEmail(priorLicense.email, priorKey, priorLicense.plan, priorLicense.expires_at, env, transId);
        await env.LICENSES.prepare("UPDATE licenses SET email_sent_at = ? WHERE key_hash = ?")
          .bind(nowIso(), priorLicense.key_hash).run();
      } catch (_) {}
    }
    return new Response("ok", { status: 200 });
  }

  let license = null;
  if (!claim.key_hash) {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const created = await makeLicense(env, { plan: "free24", email: claim.email, expiresAt, claimId: subId });
    license = await env.LICENSES.prepare("SELECT * FROM licenses WHERE key_hash = ?").bind(created.keyHash).first();
    await env.LICENSES.prepare("UPDATE offerwall_claims SET key_hash = ?, status = 'issued' WHERE claim_id = ?")
      .bind(created.keyHash, subId).run();
  } else {
    license = await env.LICENSES.prepare("SELECT * FROM licenses WHERE key_hash = ?").bind(claim.key_hash).first();
  }
  await env.LICENSES.prepare(
    "INSERT INTO offerwall_transactions (trans_id, claim_id, reward, status, key_hash, created_at) VALUES (?, ?, ?, 'credited', ?, ?)"
  ).bind(transId, subId, reward, license?.key_hash || null, nowIso()).run();

  if (license && !license.email_sent_at) {
    try { // email is best-effort: a missing/failed email must not make the provider retry forever
      const key = await decryptKey(license.key_ciphertext, license.key_iv, env);
      await sendLicenseEmail(license.email, key, license.plan, license.expires_at, env, transId);
      await env.LICENSES.prepare("UPDATE licenses SET email_sent_at = ? WHERE key_hash = ?")
        .bind(nowIso(), license.key_hash).run();
    } catch (_) {}
  }
  return new Response("ok", { status: 200 });
}
// Offerwall.me specifies MD5(subId + transId + reward + secret), not HMAC-MD5.
// Web Crypto does not expose MD5, so this small implementation follows RFC 1321.
function md5Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const total = (((bytes.length + 8) >>> 6) + 1) * 64;
  const padded = new Uint8Array(total);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bitLength = bytes.length * 8;
  view.setUint32(total - 8, bitLength >>> 0, true);
  view.setUint32(total - 4, Math.floor(bitLength / 0x100000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const shifts = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,
    5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,
    4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,
    6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const k = Array.from({length:64}, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) | 0);
  const rol = (x, n) => (x << n) | (x >>> (32 - n));
  for (let offset = 0; offset < total; offset += 64) {
    const m = new Int32Array(16);
    for (let j = 0; j < 16; j++) m[j] = view.getInt32(offset + j * 4, true);
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const nextD = d; d = c; c = b;
      b = (b + rol((a + f + k[i] + m[g]) | 0, shifts[i])) | 0;
      a = nextD;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  [a0,b0,c0,d0].forEach((v, i) => outView.setInt32(i * 4, v, true));
  return hex(out);
}

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    if (url.pathname === "/webhooks/offerwallme" && ["GET", "POST"].includes(request.method)) {
      try { return await handleOfferwallPostback(request, env); }
      catch (_) { return new Response("temporary error", { status: 500 }); }
    }
    if (url.pathname === "/webhooks/stripe" && request.method === "POST") {
      const raw = await request.text();
      if (!await verifyStripeSignature(raw, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET)) {
        return new Response("invalid signature", { status: 400 });
      }
      let event;
      try { event = JSON.parse(raw); } catch { return new Response("invalid payload", { status: 400 }); }
      try {
        if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
          await issueLifetimeFromSession(event.data.object, event, env);
        } else if (event.type === "charge.refunded" || event.type === "charge.dispute.created") {
          const paymentIntent = event.data.object?.payment_intent;
          if (paymentIntent) {
            const order = await env.LICENSES.prepare("SELECT order_id FROM orders WHERE payment_intent = ?").bind(paymentIntent).first();
            if (order) await env.LICENSES.prepare("UPDATE licenses SET status = 'revoked' WHERE order_id = ?").bind(order.order_id).run();
          }
        }
      } catch (_) { return new Response("processing failed", { status: 500 }); }
      await env.LICENSES.prepare("INSERT OR IGNORE INTO stripe_events (event_id, event_type, received_at) VALUES (?, ?, ?)")
        .bind(event.id, event.type, nowIso()).run();
      return new Response("ok", { status: 200 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin, env) });
    }
    if (origin && origin !== ALLOWED_ORIGIN(env)) return reply({ error: "Origin not allowed" }, 403, origin, env);

    if ((url.pathname === "/api/validate" || url.pathname === "/validate") && request.method === "POST") {
      const body = await readJson(request);
      if (!body) return reply({ valid: false }, 400, origin, env);
      const rawKey = String(body.key || "").trim();
      const key = rawKey.toUpperCase();
      const hasHwid = validHwid(body.hwid);
      if (body.hwid !== undefined && !hasHwid) return reply({ valid: false, reason: "bad_hwid" }, 400, origin, env);

      // Keys made by the old KV-based Worker (SILVERWARE-<hex>) still work if the KEYS binding is kept.
      if (/^SILVERWARE-[A-Fa-f0-9]{48}$/.test(rawKey) && env.KEYS) {
        const keyHash = await sha256(rawKey);
        const rec = await env.KEYS.get(keyHash, "json");
        let ok = !!rec && !rec.revoked && (rec.expiresAt === null || Date.now() < rec.expiresAt);
        const plan = rec?.type === "lifetime" ? "lifetime" : "free24";
        if (ok && body.expect === "free24" && plan !== "free24") return reply({ valid: false, reason: "wrong_plan" }, 200, origin, env);
        if (ok && hasHwid) {
          const device = await hashHwid(body.hwid);
          if (!rec.hwidHash) { rec.hwidHash = device; rec.activatedAt = Date.now(); await env.KEYS.put(keyHash, JSON.stringify(rec)); }
          else if (rec.hwidHash !== device) return reply({ valid: false, reason: "hwid_mismatch" }, 200, origin, env);
        }
        return reply({ valid: ok, plan: ok ? plan : null, expiresAt: ok ? rec.expiresAt : null }, 200, origin, env);
      }

      if (!/^(?:SILVERWARE|SW)-[A-Z2-9]{6}-[A-Z2-9]{6}-[A-Z2-9]{6}-[A-Z2-9]{6}$/.test(key)) return reply({ valid: false }, 200, origin, env);
      const keyHash = await sha256(key);
      const row = await env.LICENSES.prepare("SELECT plan, status, expires_at, hwid_hash FROM licenses WHERE key_hash = ?").bind(keyHash).first();
      const valid = !!row && row.status === "active" && (!row.expires_at || Date.parse(row.expires_at) > Date.now());
      if (!valid) return reply({ valid: false, plan: null, expiresAt: null }, 200, origin, env);
      // The launcher's 24-HOUR screen only accepts 24-hour keys. Lifetime access is account login only.
      if (body.expect === "free24" && row.plan !== "free24") return reply({ valid: false, reason: "wrong_plan" }, 200, origin, env);
      if (hasHwid && !await bindDevice(env, keyHash, row.hwid_hash, body.hwid))
        return reply({ valid: false, reason: "hwid_mismatch" }, 200, origin, env);
      return reply({ valid: true, plan: row.plan, expiresAt: row.expires_at }, 200, origin, env);
    }

    if (url.pathname === "/api/checkout" && request.method === "POST") {
      const account = await accountFromRequest(request, env);
      if (!account) return reply({ error: "Log in to buy lifetime access" }, 401, origin, env);
      if (await lifetimeLicenseFor(env, account.account_id)) return reply({ error: "This account already has lifetime access" }, 409, origin, env);
      const email = account.email;
      if (!env.STRIPE_SECRET_KEY || !env.SITE_ORIGIN) return reply({ error: "Checkout is not configured" }, 503, origin, env);
      try {
        const orderId = crypto.randomUUID();
        const form = new URLSearchParams();
        form.set("mode", "payment");
        const siteUrl = (env.SITE_URL || env.SITE_ORIGIN).replace(/\/$/, "");
        form.set("success_url", `${siteUrl}/success.html?session_id={CHECKOUT_SESSION_ID}`);
        form.set("cancel_url", `${siteUrl}/account.html?cancelled=1`);
        form.set("customer_email", email);
        form.set("client_reference_id", account.account_id);
        form.set("line_items[0][price_data][currency]", "gbp");
        form.set("line_items[0][price_data][unit_amount]", "1000");
        form.set("line_items[0][price_data][product_data][name]", "Silverware Lifetime Access");
        form.set("line_items[0][quantity]", "1");
        form.set("metadata[order_id]", orderId);
        const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
          method: "POST",
          headers: { "Authorization": `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
          body: form
        });
        const session = await res.json();
        if (!res.ok || !session.url) throw new Error("Stripe checkout session could not be created");
        await env.LICENSES.prepare(
          "INSERT INTO orders (order_id, stripe_session_id, email, status, created_at, account_id) VALUES (?, ?, ?, 'pending', ?, ?)"
        ).bind(orderId, session.id, email, nowIso(), account.account_id).run();
        return reply({ url: session.url }, 200, origin, env);
      } catch (_) { return reply({ error: "Could not start checkout. Please try again." }, 502, origin, env); }
    }

    if (url.pathname === "/api/purchase-result" && request.method === "GET") {
      const sessionId = url.searchParams.get("session_id") || "";
      if (!/^cs_(test_|live_)[A-Za-z0-9]+$/.test(sessionId)) return reply({ status: "invalid" }, 400, origin, env);
      const order = await env.LICENSES.prepare("SELECT * FROM orders WHERE stripe_session_id = ?").bind(sessionId).first();
      if (!order || order.status !== "paid") return reply({ status: "pending" }, 200, origin, env);
      const license = await env.LICENSES.prepare("SELECT * FROM licenses WHERE order_id = ?").bind(order.order_id).first();
      if (!license) return reply({ status: "pending" }, 200, origin, env);
      const key = await decryptKey(license.key_ciphertext, license.key_iv, env);
      return reply({ status: "ready", key, plan: "lifetime" }, 200, origin, env);
    }

    if (url.pathname === "/api/free/start" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return reply({ error: "Invalid request" }, 400, origin, env); }
      const email = normalizeEmail(body.email);
      if (!validEmail(email)) return reply({ error: "Enter a valid email address" }, 400, origin, env);
      try {
        if (!await verifyTurnstile(body.turnstileToken, request, env)) return reply({ error: "Complete the human verification first" }, 403, origin, env);
        const claimId = crypto.randomUUID();
        await env.LICENSES.prepare(
          "INSERT INTO offerwall_claims (claim_id, email, status, created_at) VALUES (?, ?, 'pending', ?)"
        ).bind(claimId, email, nowIso()).run();
        const offerwallUrl = await createOfferwallUrl(claimId, env);
        return reply({ claimId, offerwallUrl }, 200, origin, env);
      } catch (_) { return reply({ error: "Free access is not configured yet. Please try later." }, 503, origin, env); }
    }

    if (url.pathname === "/api/free/result" && request.method === "GET") {
      const claimId = url.searchParams.get("claim_id") || "";
      if (!/^[0-9a-f-]{36}$/i.test(claimId)) return reply({ status: "invalid" }, 400, origin, env);
      const claim = await env.LICENSES.prepare("SELECT * FROM offerwall_claims WHERE claim_id = ?").bind(claimId).first();
      if (!claim?.key_hash) return reply({ status: "pending" }, 200, origin, env);
      const license = await env.LICENSES.prepare("SELECT * FROM licenses WHERE key_hash = ?").bind(claim.key_hash).first();
      if (!license || license.status !== "active" || Date.parse(license.expires_at) <= Date.now()) return reply({ status: "expired" }, 200, origin, env);
      const key = await decryptKey(license.key_ciphertext, license.key_iv, env);
      return reply({ status: "ready", key, plan: "free24", expiresAt: license.expires_at }, 200, origin, env);
    }

    // ---- Account system: lifetime access is login-only ----
    if (url.pathname === "/api/register" && request.method === "POST") {
      const body = await readJson(request);
      if (!body) return reply({ error: "Invalid request" }, 400, origin, env);
      const email = normalizeEmail(body.email);
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      if (!validEmail(email)) return reply({ error: "Enter a valid email address" }, 400, origin, env);
      if (!USERNAME_RE.test(username)) return reply({ error: "Username must be 3-20 letters, numbers or underscores" }, 400, origin, env);
      if (password.length < 8 || password.length > 200) return reply({ error: "Password must be 8 to 200 characters" }, 400, origin, env);
      try {
        if (!await rateLimit(env, `register:${clientIp(request)}`, 5, 3600)) return reply({ error: "Too many sign-ups from this network. Try again later." }, 429, origin, env);
        if (!await verifyTurnstile(body.turnstileToken, request, env)) return reply({ error: "Complete the human verification first" }, 403, origin, env);
        const made = await createAccount(env, { email, username, password });
        if (made.error) return reply({ error: made.error }, 409, origin, env);
        const token = await createSession(env, made.accountId);
        return reply({ ok: true, token, email, username, hasLifetime: false }, 200, origin, env);
      } catch (_) { return reply({ error: "Could not create the account. Please try again." }, 503, origin, env); }
    }

    // Sign up / sign in with Google (Google Identity Services ID token).
    if (url.pathname === "/api/google" && request.method === "POST") {
      const body = await readJson(request);
      if (!env.GOOGLE_CLIENT_ID) return reply({ error: "Google sign-in is not configured" }, 503, origin, env);
      if (!body || typeof body.credential !== "string" || body.credential.length > 4000) return reply({ error: "Invalid request" }, 400, origin, env);
      try {
        if (!await rateLimit(env, `google:${clientIp(request)}`, 30, 3600)) return reply({ error: "Too many attempts. Try again later." }, 429, origin, env);
        const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(body.credential)}`);
        const info = await res.json();
        const issuerOk = info.iss === "accounts.google.com" || info.iss === "https://accounts.google.com";
        if (!res.ok || info.aud !== env.GOOGLE_CLIENT_ID || !issuerOk || String(info.email_verified) !== "true" || Number(info.exp) * 1000 <= Date.now() || !info.sub || !info.email)
          return reply({ error: "Google sign-in could not be verified" }, 401, origin, env);
        const email = normalizeEmail(info.email);
        let account = await env.LICENSES.prepare("SELECT * FROM accounts WHERE google_sub = ?").bind(info.sub).first()
                   || await env.LICENSES.prepare("SELECT * FROM accounts WHERE email = ?").bind(email).first();
        if (account) {
          if (!account.google_sub) await env.LICENSES.prepare("UPDATE accounts SET google_sub = ? WHERE account_id = ?").bind(info.sub, account.account_id).run();
          const token = await createSession(env, account.account_id);
          return reply({ ok: true, token, email: account.email, username: account.username, hasLifetime: !!await lifetimeLicenseFor(env, account.account_id) }, 200, origin, env);
        }
        // New Google user: they must pick a username and a launcher password first.
        const username = String(body.username || "").trim(), password = String(body.password || "");
        if (!username || !password) return reply({ ok: false, needsSetup: true, email }, 200, origin, env);
        if (!USERNAME_RE.test(username)) return reply({ error: "Username must be 3-20 letters, numbers or underscores" }, 400, origin, env);
        if (password.length < 8 || password.length > 200) return reply({ error: "Password must be 8 to 200 characters" }, 400, origin, env);
        if (!await rateLimit(env, `register:${clientIp(request)}`, 5, 3600)) return reply({ error: "Too many sign-ups from this network. Try again later." }, 429, origin, env);
        const made = await createAccount(env, { email, username, password, googleSub: info.sub });
        if (made.error) return reply({ error: made.error }, 409, origin, env);
        const token = await createSession(env, made.accountId);
        return reply({ ok: true, token, email, username, hasLifetime: false }, 200, origin, env);
      } catch (_) { return reply({ error: "Google sign-in failed. Please try again." }, 503, origin, env); }
    }

    if (url.pathname === "/api/login" && request.method === "POST") {
      const body = await readJson(request);
      const identifier = String(body?.username || body?.email || body?.identifier || "").trim();
      const password = String(body?.password || "");
      const fromLauncher = body?.client === "launcher";
      if (!identifier || identifier.length > 254 || !password || password.length > 200)
        return reply({ ok: false, valid: false, reason: "bad_credentials" }, 401, origin, env);
      try {
        const ip = clientIp(request);
        if (!await rateLimit(env, `login:${ip}:${identifier.toLowerCase()}`, 8, 900) || !await rateLimit(env, `login-ip:${ip}`, 40, 900))
          return reply({ ok: false, valid: false, reason: "rate_limited" }, 429, origin, env);
        const account = await findAccount(env, identifier);
        if (!await verifyPassword(password, account)) return reply({ ok: false, valid: false, reason: "bad_credentials" }, 401, origin, env);
        const license = await lifetimeLicenseFor(env, account.account_id);
        const hasLifetime = !!license;
        if (fromLauncher && hasLifetime) {
          if (!validHwid(body.hwid)) return reply({ ok: false, valid: false, reason: "bad_hwid" }, 400, origin, env);
          if (!await bindDevice(env, license.key_hash, license.hwid_hash, body.hwid))
            return reply({ ok: true, valid: false, reason: "hwid_mismatch" }, 200, origin, env);
        }
        // The launcher only needs a yes/no, so it never receives a website session token.
        const token = fromLauncher ? undefined : await createSession(env, account.account_id);
        return reply({ ok: true, valid: hasLifetime, plan: hasLifetime ? "lifetime" : null,
                       reason: hasLifetime ? undefined : "no_license", token, email: account.email, username: account.username }, 200, origin, env);
      } catch (_) { return reply({ ok: false, valid: false, reason: "server_error" }, 503, origin, env); }
    }

    if (url.pathname === "/api/me" && request.method === "GET") {
      const account = await accountFromRequest(request, env);
      if (!account) return reply({ error: "Not logged in" }, 401, origin, env);
      const license = await lifetimeLicenseFor(env, account.account_id);
      const out = { email: account.email, username: (await env.LICENSES.prepare("SELECT username FROM accounts WHERE account_id = ?").bind(account.account_id).first())?.username, createdAt: account.created_at, hasLifetime: !!license };
      if (license) { try { out.key = await decryptKey(license.key_ciphertext, license.key_iv, env); } catch (_) {} }
      return reply(out, 200, origin, env);
    }

    if (url.pathname === "/api/logout" && request.method === "POST") {
      const m = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("Authorization") || "");
      if (m) await env.LICENSES.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(m[1])).run();
      return reply({ ok: true }, 200, origin, env);
    }

    // Attach a lifetime key that was bought before accounts existed to the logged-in account.
    if (url.pathname === "/api/redeem" && request.method === "POST") {
      const account = await accountFromRequest(request, env);
      if (!account) return reply({ error: "Log in first" }, 401, origin, env);
      const body = await readJson(request);
      const key = String(body?.key || "").trim().toUpperCase();
      if (!/^(?:SILVERWARE|SW)-[A-Z2-9]{6}-[A-Z2-9]{6}-[A-Z2-9]{6}-[A-Z2-9]{6}$/.test(key)) return reply({ error: "That is not a valid key format" }, 400, origin, env);
      if (!await rateLimit(env, `redeem:${account.account_id}`, 10, 3600)) return reply({ error: "Too many attempts. Try again later." }, 429, origin, env);
      const row = await env.LICENSES.prepare("SELECT plan, status, account_id FROM licenses WHERE key_hash = ?").bind(await sha256(key)).first();
      if (!row || row.plan !== "lifetime" || row.status !== "active") return reply({ error: "That is not an active lifetime key" }, 404, origin, env);
      if (row.account_id === account.account_id) return reply({ ok: true }, 200, origin, env);
      if (row.account_id) return reply({ error: "That key is already linked to another account" }, 409, origin, env);
      if (await lifetimeLicenseFor(env, account.account_id)) return reply({ error: "This account already has lifetime access" }, 409, origin, env);
      const result = await env.LICENSES.prepare("UPDATE licenses SET account_id = ? WHERE key_hash = ? AND account_id IS NULL")
        .bind(account.account_id, await sha256(key)).run();
      if (!result.meta?.changes) return reply({ error: "That key is already linked to another account" }, 409, origin, env);
      return reply({ ok: true }, 200, origin, env);
    }

    // ---- Admin (send your ADMIN_SECRET as X-Admin-Secret, or as a Bearer token) ----
    if ((url.pathname === "/admin/issue" || url.pathname === "/admin/create") && request.method === "POST") {
      if (!isAdmin(request, env)) return reply({ error: "Unauthorized" }, 401, origin, env);
      const body = await readJson(request) || {};
      const plan = (body.type === "lifetime" || body.plan === "lifetime") ? "lifetime" : "free24";
      const who = body.username || body.email;
      const account = plan === "lifetime" && who ? await findAccount(env, who) : null;
      if (plan === "lifetime" && body.username && !account) return reply({ error: "No account with that username" }, 404, origin, env);
      const email = account?.email || normalizeEmail(body.email) || "admin@silverware.local";
      const expiresAt = plan === "free24" ? new Date(Date.now() + 24 * 3600 * 1000).toISOString() : null;
      const made = await makeLicense(env, { plan, email, expiresAt, accountId: account?.account_id || null });
      return reply({ success: true, key: made.key, type: plan === "free24" ? "24h" : "lifetime", plan, expiresAt, linkedToAccount: !!account }, 200, origin, env);
    }
    if (url.pathname === "/admin/revoke" && request.method === "POST") {
      if (!isAdmin(request, env)) return reply({ error: "Unauthorized" }, 401, origin, env);
      const body = await readJson(request) || {};
      const key = String(body.key || "").trim();
      if (!key) return reply({ error: "Missing key" }, 400, origin, env);
      await env.LICENSES.prepare("UPDATE licenses SET status = 'revoked' WHERE key_hash = ?").bind(await sha256(key.toUpperCase())).run();
      if (env.KEYS) { const h = await sha256(key); const rec = await env.KEYS.get(h, "json"); if (rec) { rec.revoked = true; await env.KEYS.put(h, JSON.stringify(rec)); } }
      return reply({ success: true, message: "Key revoked" }, 200, origin, env);
    }
    // Reset the PC lock (e.g. the customer got a new PC). Pass {"key":"..."} or {"email":"..."}.
    if (url.pathname === "/admin/unbind" && request.method === "POST") {
      if (!isAdmin(request, env)) return reply({ error: "Unauthorized" }, 401, origin, env);
      const body = await readJson(request) || {};
      if (body.key) {
        const key = String(body.key).trim();
        await env.LICENSES.prepare("UPDATE licenses SET hwid_hash = NULL WHERE key_hash = ?").bind(await sha256(key.toUpperCase())).run();
        if (env.KEYS) { const h = await sha256(key); const rec = await env.KEYS.get(h, "json"); if (rec) { rec.hwidHash = null; await env.KEYS.put(h, JSON.stringify(rec)); } }
      } else if (body.email || body.username) {
        const account = await findAccount(env, body.username || body.email);
        if (!account) return reply({ error: "Account not found" }, 404, origin, env);
        await env.LICENSES.prepare("UPDATE licenses SET hwid_hash = NULL WHERE account_id = ?").bind(account.account_id).run();
      } else return reply({ error: "Send key, username or email" }, 400, origin, env);
      return reply({ success: true, message: "Device binding reset" }, 200, origin, env);
    }
    return reply({ error: "Not found" }, 404, origin, env);
  }
};

// Any unexpected crash returns a readable message instead of Cloudflare's bare "error code: 1101".
export default {
  async fetch(request, env) {
    try { return await worker.fetch(request, env); }
    catch (e) {
      console.error(e);
      return new Response(JSON.stringify({ error: "Server error: " + (e && e.message ? e.message : String(e)) }),
        { status: 500, headers: corsHeaders(request.headers.get("Origin") || "", env) });
    }
  }
};
