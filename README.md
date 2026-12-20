# Silverware website + monetisation starter

## Selected plan
- Free access: rewarded Offerwall.me offer completion -> 24-hour key.
- Premium: one-time Stripe Checkout payment of £10 GBP -> lifetime key.
- Delivery: key displayed on the website and sent by email (Resend).

## Important status
The website and Worker integration code are prepared, but this is NOT live until you create provider accounts, enter secrets, configure webhooks, and test in provider test modes. Never publish real credentials in GitHub.

## 1) Publish website on GitHub Pages
1. Create a public repo such as `silverware-website`.
2. Upload the contents of this folder to the repository root.
3. Settings -> Pages -> Deploy from a branch -> `main` -> `/(root)`.
4. Wait for the public Pages URL.
5. In `assets/access.js`, `assets/sponsor.js`, `assets/keys.js`, and `assets/success.js`, replace `https://REPLACE-WITH-YOUR-WORKER.workers.dev` with your actual Worker URL.
6. Set the Turnstile site key in `sponsor.html` (the site key is public; the secret stays in Worker secrets).

The main site release panel points to `jlabisdabest-sudo/silverware`.

## 2) Cloudflare Worker + D1
From `cloudflare-worker/`:
```bash
npm install -g wrangler
wrangler login
wrangler d1 create silverware-licenses
```
Put the returned database ID in `wrangler.toml`, then:
```bash
wrangler d1 execute silverware-licenses --remote --file=schema.sql
wrangler secret put SITE_ORIGIN
wrangler secret put SITE_URL
wrangler secret put LICENSE_ENCRYPTION_KEY
wrangler secret put TURNSTILE_SECRET
wrangler secret put RESEND_API_KEY
wrangler secret put EMAIL_FROM
wrangler secret put STRIPE_SECRET_KEY
wrangler secret put STRIPE_WEBHOOK_SECRET
wrangler secret put OFFERWALL_PUBLIC_KEY
wrangler secret put OFFERWALL_PRIVATE_SECRET
wrangler deploy
```
`SITE_ORIGIN` must be the exact Pages origin (scheme + host, no path), e.g. `https://YOURNAME.github.io`. `SITE_URL` is the full public site base URL including the repository path if applicable, e.g. `https://YOURNAME.github.io/silverware-website`. Set both secrets. The Worker uses `SITE_ORIGIN` for CORS and `SITE_URL` for Stripe return URLs.

Generate `LICENSE_ENCRYPTION_KEY` locally as a random 32-byte base64 string. Example with Node:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
Keep it safe; losing it means previously issued keys cannot be decrypted for email or display. Never commit it.

## 3) Stripe £10 lifetime checkout
1. Create/verify your Stripe account and complete its business verification.
2. In test mode, the Worker creates a Checkout Session server-side for exactly GBP 1000 (the Stripe API uses minor units: 1000 pence = £10).
3. Add a webhook endpoint in Stripe Workbench pointing to `https://YOUR-WORKER.workers.dev/webhooks/stripe`.
4. Subscribe to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, and `charge.dispute.created`.
5. Copy the webhook signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.
6. Test with Stripe test mode before switching to live keys.
The Worker checks the signature against the raw request body, verifies paid status, GBP currency, exact amount, mode and stored order/session ID, and avoids issuing duplicate keys for the same order. It also revokes lifetime keys on `charge.refunded` and `charge.dispute.created`; a successful dispute outcome needs manual review/reactivation. Stripe's docs require raw-body signature verification and recommend deduplicating event IDs.

## 4) Offerwall.me 24-hour access
This package uses Offerwall.me as the initial offerwall adapter because its publisher docs provide a signed user-identity flow and server-to-server postbacks. This is a provider choice in the starter, not a guarantee of publisher approval.
1. Register as a publisher at Offerwall.me and add your website placement. Their docs require the website/domain and provide a public API key and private placement secret.
2. Set the postback URL in the placement to:
   `https://YOUR-WORKER.workers.dev/webhooks/offerwallme`
3. Copy the public API key to `OFFERWALL_PUBLIC_KEY` and the private placement secret to `OFFERWALL_PRIVATE_SECRET`.
4. The Worker signs each claim's generated ID with HMAC-SHA256 for the signed offerwall URL. The provider's documented postback signature is MD5 of `subId + transId + reward + private secret`; the Worker verifies it server-side and deduplicates transaction IDs.
5. Offerwall.me documents status `1` as a valid credit and status `2` as a reversal. A reversal revokes the associated key.
6. Complete a real test offer in the provider's test environment and confirm postback delivery before launching.

Offerwall.me signed-user IDs are mandatory on placements from 1 Oct 2026, so do not skip signed identity. The private placement secret never goes into website JavaScript.

## 5) Email delivery with Resend
1. Create a Resend account, verify a sender domain, and create an API key.
2. Store the key in `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to a verified sender, e.g. `Silverware <keys@yourdomain.example>`.
The Worker sends the key email after it has been stored. Resend supports API sending and idempotency keys; test delivery and spam placement before launch.

## 6) Cloudflare Turnstile
1. Create a Turnstile widget for your Pages hostname.
2. Replace `REPLACE_WITH_TURNSTILE_SITE_KEY` in `sponsor.html` with its site key.
3. Set the matching secret as `TURNSTILE_SECRET` in the Worker.
Free key claims fail closed until Turnstile is configured.

## Security model / limitations
- The browser never receives Stripe, Offerwall.me private, Resend, encryption or admin secrets.
- License keys are hashed for validation and AES-GCM encrypted only so they can be shown/emailed after issuance.
- Stripe webhooks use timestamped HMAC verification; the payment amount/currency/order are checked server-side.
- Offerwall postbacks use the provider's documented signature and unique transaction IDs.
- The website cannot secure a desktop application by itself. The Silverware app must call the validation API over HTTPS and enforce its result; local checks can be patched.
- This starter does not yet implement a full account system, device binding, customer self-service, tax/VAT configuration, refunds automation, or a full admin dashboard. Add refund/chargeback webhooks and revoke keys when required.
- The generic provider adapter should be reviewed against your exact Offerwall.me placement settings and tested. Provider approval and availability are not guaranteed.
- Add privacy notice, terms, contact details, refund policy and lawful data handling before accepting real users/payments. Do not collect unnecessary personal data. Ask an accountant/legal adviser about UK consumer rights, digital-content consent, VAT and refund obligations.

## Provider references
- Stripe Checkout and webhooks: https://docs.stripe.com/checkout/quickstart and https://docs.stripe.com/webhooks
- Offerwall.me publisher docs: https://edge.offerwall.me/documentation and https://edge.offerwall.me/documentation/postback
- Cloudflare Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Cloudflare D1: https://developers.cloudflare.com/d1/
- Resend email API: https://resend.com/docs

## NEW: two access screens + login-only lifetime

| | 24 HOUR | LIFETIME |
|---|---|---|
| Launcher screen | key box (`ACTIVATE`) | **email + password login** (`SIGN IN`) |
| Website | `sponsor.html` (free key, no account) | **`login.html` / `account.html`** (account required to buy or view) |
| Server check | `POST /api/validate` with `expect:"free24"` | `POST /api/login` (`client:"launcher"`) |

Lifetime access belongs to an **account**, not a pasted key. The Worker only reports `valid:true` to the launcher when the account has an active lifetime licence that is linked to it (bought while logged in, or linked on `account.html` with "Link key").

### Upgrade steps
1. **Database** - new install: run `schema.sql`. Existing database: run `wrangler d1 execute silverware-licenses --remote --file=migration_accounts.sql` once.
2. **Worker** - `wrangler deploy`. The Worker is now named `silverware-auth` so its URL is `https://silverware-auth.<your-subdomain>.workers.dev`, which is the host already compiled into the launcher (`kAuthHost`). If your URL differs, change `kAuthHost` in the launcher's `main.cpp` and `assets/config.js`.
3. **Website** - set the Worker URL once in `assets/config.js` (it replaces the old per-file `REPLACE-WITH-YOUR-WORKER` edits) and put your Turnstile site key in `assets/config.js` **and** `sponsor.html`. Sign-up requires Turnstile, so account creation fails closed until it is configured.
4. **Launcher** - set `kSiteUrl` in `main.cpp` to your real GitHub Pages URL, then rebuild with `build.bat`.

### Endpoints added
`POST /api/register`, `POST /api/login`, `GET /api/me`, `POST /api/logout`, `POST /api/redeem`. `/api/checkout` now requires a logged-in account. `POST /validate` is kept as an alias of `/api/validate`.

### Security notes
- Passwords: PBKDF2-SHA256 (100k iterations, Workers' max), per-user salt, constant-work check for unknown emails.
- Login is rate-limited (8 tries / 15 min per email+IP, 40 / 15 min per IP); sign-up 5 / hour per IP; key linking 10 / hour per account.
- The launcher never receives a website session token and never stores the password (only the email is remembered locally).
- The website keeps its session token in `localStorage` for 30 days; "Sign out" revokes it server-side.
- A login screen in a native EXE can still be patched out by someone determined. Keep anything valuable server-side.
- Password reset is not implemented yet (needs an emailed reset link).

## Unified Worker: PC lock, admin routes, old KV keys
- **PC lock:** a key / lifetime licence binds to the first PC that uses it (hash of the Windows MachineGuid). Another PC gets "already activated on another PC".
- **Admin** (send `X-Admin-Secret: <ADMIN_SECRET>`): `POST /admin/create` `{"type":"24h"}` or `{"type":"lifetime","email":"..."}`, `POST /admin/revoke` `{"key":"..."}`, `POST /admin/unbind` `{"key":"..."}` or `{"email":"..."}`.
- **Old keys:** if your old KV binding `KEYS` is still attached, old `SILVERWARE-...` keys keep working.

### Cloudflare dashboard setup (no wrangler)
1. Storage & Databases -> D1 -> Create `silverware-licenses`; open its Console and run `schema.sql`.
2. Workers & Pages -> your Worker -> Settings -> Bindings: add D1 binding named `LICENSES` -> that database. Keep the old KV binding `KEYS` if you want old keys to work.
3. Settings -> Variables and Secrets: `ADMIN_SECRET` (existing is fine), `LICENSE_ENCRYPTION_KEY` (random 32 bytes, base64), `SITE_ORIGIN` (e.g. https://yourname.github.io), `TURNSTILE_SECRET` (for sign-up). Stripe/Resend/Offerwall secrets only when you go live.
4. Edit code -> paste `cloudflare-worker/index.js` -> Deploy.

## Usernames + Google sign-up
- Every account has a **username** (3-20 letters/numbers/underscore, unique, case-insensitive). The launcher's LIFETIME screen logs in with **username + password**; the website accepts username or email.
- **Google:** new Google users verify with Google, then choose a username and a *launcher password* (Google accounts have no password otherwise). Existing accounts with the same verified email are linked automatically.
- **Setup:** Google Cloud Console -> APIs & Services -> Credentials -> Create OAuth client ID -> *Web application*; add your site (e.g. https://yourname.github.io) under **Authorized JavaScript origins**. Put the Client ID in `assets/config.js` (`SW_GOOGLE_CLIENT_ID`) AND as a Worker variable `GOOGLE_CLIENT_ID` (must be identical). If your OAuth consent screen is in "Testing", add yourself as a test user.
- Admin routes accept `{"username":"..."}` as well as email.
- If your D1 `accounts` table already exists, run the `ALTER TABLE` lines at the bottom of `migration_accounts.sql`.
