# Authentication setup (Rosh Shaket)

This project already implements a **single User** with multiple identity rows (`users` + `user_identities`), passwordless **Email OTP**, and **Google / Apple / Microsoft** as external identity providers. Sessions are ASP.NET **BearerToken** (access 15 minutes, refresh 30 days) stored in the browser as `localStorage` key `rs-auth`. Each refresh replaces the refresh token. Presenting a replaced token again after a short grace window (another tab may retry immediately; default 60 seconds) revokes the whole session. Logout revokes the session immediately, including an access token that has not expired yet.

There is **no** Node-generated `SESSION_SECRET`. ASP.NET **Data Protection** encrypts bearer/refresh ticket payloads. Keys are stored in **Postgres** so Railway container replacements do not log everyone out.

## Why Bearer + localStorage (not HttpOnly cookies)

The client is an Angular/Ionic SPA plus Capacitor native apps that call the API on another origin (Railway, or `http://127.0.0.1:5080` locally). Cross-origin HttpOnly cookies need `SameSite=None` plus a CSRF strategy, and WebViews (especially iOS) often drop third-party cookies. The API validates provider ID tokens / OTP server-side and never trusts client-supplied user ids for authorization.

What that leaves open: a script injected into the page can read `localStorage`. The mitigations in this repo are a short access token, refresh-token rotation with reuse detection, and a Content-Security-Policy on the SPA (`client/src/index.html` and the Vercel `headers`). Moving the refresh token to an httpOnly cookie would be a separate change and would have to cover the native apps as well as the browser.

## Reverse proxy and rate limits

Rate limits partition on `Connection.RemoteIpAddress` after `UseForwardedHeaders`. By default only loopback proxies are trusted (`127.0.0.0/8` and `::1`), which is what local dev and the in-memory tests use. A direct client cannot supply `X-Forwarded-For` and land in a different bucket.

In production the platform proxy is not loopback, so set the proxies you actually terminate TLS on:

| Variable | Example |
|----------|---------|
| `ForwardedHeaders__KnownProxies__0` | a single proxy IP |
| `ForwardedHeaders__KnownNetworks__0` | `10.0.0.0/8` (CIDR) |
| `ForwardedHeaders__ForwardLimit` | `1` (default). Raise it only when more than one trusted proxy appends the header. |
| `ForwardedHeaders__TrustLoopback` | `true` (default). Set `false` to ignore forwarded headers from loopback too. |

On Railway the edge is the only path to the container. A private range that matches that hop (often `10.0.0.0/8`) is the usual value. Do not set `0.0.0.0/0`. If this is left empty in Production, startup logs a warning and every visitor shares the proxy's rate-limit bucket, including `POST /api/auth/email/start`.

Optional session overrides (defaults are already applied):

| Variable | Default |
|----------|---------|
| `Authentication__Session__AccessTokenMinutes` | `15` (clamped to 5–60) |
| `Authentication__Session__RefreshTokenDays` | `30` (clamped to 1–30) |
| `Authentication__Session__RefreshReuseGraceSeconds` | `60` (clamped to 0–300) |

---

## Architecture

```
Client (Angular)
  ├─ Google GIS / Capgo  ──► POST /api/auth/external   (code or idToken)
  ├─ Apple JS / Capgo    ──► POST /api/auth/external   (idToken)
  ├─ Microsoft MSAL      ──► POST /api/auth/external   (idToken)
  └─ Email OTP           ──► POST /api/auth/email/start
                             POST /api/auth/email/verify
                                    │
                                    ▼
                              Server Auth Layer
                                    │
                    ┌───────────────┼───────────────┐
                    ▼               ▼               ▼
              users table    user_identities    Redis OTP hash
                    │
                    ▼
              BearerToken (Data Protection keys in Postgres)
```

---

## Local development — User Secrets (preferred)

Do **not** put OAuth/SMTP secrets in a project `.env` for `dotnet run`. .NET stores User Secrets **outside** the repo (they never hit Git).

From the API project folder:

```powershell
cd C:\Dev\rosh-shaket\rosh-shaket\server\src\RoshShaket.Api

# Already initialized in the csproj (UserSecretsId). Re-run only if needed:
# dotnet user-secrets init

dotnet user-secrets set "Authentication:Google:ClientId" "YOUR_GOOGLE_WEB_CLIENT_ID"
dotnet user-secrets set "Authentication:Google:ClientSecret" "YOUR_GOOGLE_CLIENT_SECRET"
dotnet user-secrets set "Authentication:Google:IosClientId" "YOUR_IOS_CLIENT_ID"

dotnet user-secrets set "Authentication:Apple:ClientId" "YOUR_APPLE_SERVICES_ID"

dotnet user-secrets set "Authentication:Microsoft:ClientId" "YOUR_MICROSOFT_CLIENT_ID"
dotnet user-secrets set "Authentication:Microsoft:TenantId" "common"

dotnet user-secrets set "Authentication:RedirectOrigin" "http://localhost:5051"

dotnet user-secrets set "Authentication:Otp:Pepper" "long-random-dev-pepper"

dotnet user-secrets set "Authentication:Smtp:Host" "smtp.example.com"
dotnet user-secrets set "Authentication:Smtp:User" "..."
dotnet user-secrets set "Authentication:Smtp:Password" "..."
dotnet user-secrets set "Authentication:Smtp:From" "noreply@example.com"
```

List / clear:

```powershell
dotnet user-secrets list
dotnet user-secrets clear
```

Connection strings for local Postgres/Redis/Mongo stay in `appsettings.json` / `appsettings.Development.json` (non-secret defaults) or can also be overridden via User Secrets (`ConnectionStrings:Postgres`, …).

Root `.env.example` exists only for **docker-compose** flat env mapping — not required for local `dotnet run`.

---

## Config key convention

Preferred section name: **`Authentication`**.

| User Secrets / appsettings | Railway / docker env |
|----------------------------|----------------------|
| `Authentication:Google:ClientId` | `Authentication__Google__ClientId` |
| `Authentication:Google:ClientSecret` | `Authentication__Google__ClientSecret` |
| `Authentication:Apple:ClientId` | `Authentication__Apple__ClientId` |
| `Authentication:Microsoft:ClientId` | `Authentication__Microsoft__ClientId` |
| `Authentication:Microsoft:TenantId` | `Authentication__Microsoft__TenantId` |
| `Authentication:RedirectOrigin` | `Authentication__RedirectOrigin` |
| `Authentication:Otp:Pepper` | `Authentication__Otp__Pepper` |
| `Authentication:Smtp:Host` | `Authentication__Smtp__Host` |

Legacy `Auth__*` / `Auth:*` still binds for backward compatibility; **`Authentication` wins** when both are set.

Optional flat aliases: `AUTH_OTP_PEPPER`, `AUTH_REDIRECT_ORIGIN`.

---

## Data Protection (critical on Railway)

Bearer and refresh tokens are protected by the ASP.NET Data Protection key ring.

- **With Postgres** (normal for this app): keys are stored in table `data_protection_keys` via `PersistKeysToDbContext<RightsDbContext>`.
- **Without Postgres connection string**: falls back to a filesystem folder (`DataProtection:KeysPath` or a temp path).

On Railway the container filesystem is **ephemeral** — a new deploy replaces the container. If keys lived only on disk, every deploy would invalidate all sessions and force every user to log in again. **Postgres persistence fixes that.** You do **not** need a `DataProtection__KeysPath` volume in production when Postgres is configured.

After deploy, startup logs should say:

`DataProtection: persisting keys to Postgres (data_protection_keys).`

If you still see `FileSystemXmlRepository` / `/tmp/rosh-shaket-dp-keys`, either the new build is not deployed or `ConnectionStrings__Postgres` is missing on the service.

No separate `SESSION_SECRET` env var is required.

---

## Mongo content (`/api/sources`, `/api/checklist`)

Editorial sources live in MongoDB. If `ConnectionStrings__Mongo` is wrong, unreachable, or the plugin is sleeping, those endpoints used to hang ~30s and return 500.

The API now uses short Mongo timeouts and serves an **embedded fallback** (checklist/sources still work in the app). Using the wizard or uploading a payslip does **not** create Mongo collections — only a successful API Mongo seed does.

On Railway, set on the **API** service (Variables → Variable Reference from the Mongo service):

| Variable | Value |
|----------|--------|
| `ConnectionStrings__Mongo` | `${{MongoDB.MONGO_URL}}` (internal) — not a pasted public URI with wrong password |
| `Mongo__Database` | `rosh_shaket` |
| `ConnectionStrings__Redis` | Redis plugin URL, or delete if pointing at `localhost` |

After redeploy, open `GET /api/content-status`:

- `"mongo":"ok"` + non-zero `sources`/`checklist` → Compass should show database `rosh_shaket` (Refresh in Compass).
- `"mongo":"unavailable"` → auth/URL still wrong; check API deploy logs for `Mongo content seed failed` / `SCRAM`.

Compass uses the **public** Mongo URL + password from the Mongo service. The API should use the **private** `MONGO_URL` via Variable Reference.

---

## API routes (actual)

| Method | Route | Auth | Notes |
|--------|-------|------|-------|
| GET | `/api/auth/providers` | Public | Enabled providers + public client ids |
| POST | `/api/auth/external` | Public | Google / Apple / Microsoft |
| POST | `/api/auth/email/start` | Public | Send OTP (204, no enumeration) |
| POST | `/api/auth/email/verify` | Public | Verify OTP → session |
| POST | `/api/auth/refresh` | Public | Rotates the refresh token. Reuse after the grace window revokes the session. |
| POST | `/api/auth/logout` | Public | Revoke refresh token and the whole session |
| GET | `/api/auth/me` | Bearer | Current user |
| GET | `/api/auth/identities` | Bearer | Linked providers |
| POST | `/api/auth/link` | Bearer | Link provider |
| DELETE | `/api/auth/link/{provider}` | Bearer | Unlink (keeps ≥1 method) |

There is **no** server redirect like `/auth/google/callback`. Web OAuth uses popup / GIS / MSAL; the backend only accepts verified tokens/codes.

---

## Local URLs

| Surface | URL |
|---------|-----|
| Frontend (`npm start`) | http://localhost:5051 |
| Backend API | http://localhost:5080 |
| Health | http://localhost:5080/health |
| Swagger | http://localhost:5080/swagger (Development only) |

`Authentication:RedirectOrigin=http://localhost:5051` → Apple/Microsoft `redirectUri` = `http://localhost:5051/login`.

Google web uses GIS popup code exchange with `redirect_uri=postmessage`.

---

## Production URLs

| Surface | URL |
|---------|-----|
| API (Railway) | https://rosh-shaket-production.up.railway.app |
| Frontend | Your Vercel (or other) deployment origin |

Allowed browser origins are `Cors:Origins` (exact) and `Cors:OriginPatterns` (this project's Vercel previews). A `*` in a pattern matches one or more characters other than `.`, so `https://*.vercel.app` is not allowed and is ignored if it is left in `Cors:Origins`. The defaults already include the production Vercel app, local dev, the iOS (`capacitor://localhost`) and Android (`https://localhost`) webviews, branch previews such as `https://rosh-shaket-git-<branch>-katani.vercel.app`, and deployment URLs such as `https://rosh-shaket-<id>-katani.vercel.app`. Add a custom domain with the next free index, for example `Cors__Origins__7=https://your.domain`.

---

## Railway environment variables

| Variable | Required | Purpose |
|----------|----------|---------|
| `Authentication__Google__ClientId` | For Google | Web OAuth client id |
| `Authentication__Google__ClientSecret` | For Google | Code exchange |
| `Authentication__Google__IosClientId` | Native iOS | Extra allowed `aud` |
| `Authentication__Apple__ClientId` | For Apple web | Services ID |
| `Authentication__Apple__BundleId` | Optional | Default `il.roshshaket.app` |
| `Authentication__Microsoft__ClientId` | For Microsoft | Entra app id |
| `Authentication__Microsoft__TenantId` | Optional | Default `common` |
| `Authentication__RedirectOrigin` | Apple/MS web | Frontend origin |
| `Authentication__Otp__Pepper` | **Prod yes** | HMAC pepper for OTP |
| `Authentication__Smtp__Host` | Prod email | SMTP |
| `Authentication__Smtp__Port` | Optional | Default `587` |
| `Authentication__Smtp__EnableSsl` | Optional | Default `true` |
| `Authentication__Smtp__User` / `Password` / `From` | As needed | SMTP |
| `ConnectionStrings__Postgres` | **Yes** | Users + **Data Protection keys** |
| `ConnectionStrings__Redis` | Strongly recommended | OTP + refresh denylist |
| `Cors__Origins__N` | When adding a domain | Exact origin. Defaults already list production Vercel, local dev, and the mobile webviews (indexes 0–6) |
| `Cors__OriginPatterns__N` | Optional | Preview-host pattern. `*` does not match `.`. Defaults cover this project's `katani` Vercel previews |
| `Swagger__Enabled` | Optional | `true` exposes Swagger outside Development. Unset: on in Development, off in Production |
| `Reminders__Enabled` | Optional | `true` turns on reminder emails (off by default) |
| `Reminders__PublicApiUrl` | With reminders | Public API address, e.g. `https://rosh-shaket-production.up.railway.app`. The "stop reminders" link in every email uses it |
| `Reminders__AppUrl` | With reminders | The frontend origin for the button in the email. Empty = `Authentication__RedirectOrigin` |
| `Authentication__Resend__Templates__ReviewReminder` | Optional | Resend template id for the "check again" reminder |
| `Authentication__Resend__Templates__YearEndReminder` | Optional | Resend template id for the Form 106 / annual report reminder |

On Railway use the `Reminders__*` names above directly. The flat `REMINDERS_*` names in `.env.example` exist only for docker compose, which maps them to `Reminders__*`.

**Do not rely on `DataProtection__KeysPath` on Railway** when Postgres is available.

---

## Provider console setup

### Google

1. [Google Cloud Console](https://console.cloud.google.com/) → Credentials.
2. OAuth consent screen.
3. OAuth client type **Web application**.
4. Authorized JavaScript origins: `http://localhost:5051` + production frontend.
5. Copy Client ID / Secret into User Secrets or Railway `Authentication__Google__*`.
6. iOS client id → `Authentication:Google:IosClientId` and `client/src/environments/native-auth.json`.

### Apple

1. App ID with Sign in with Apple.
2. Services ID → `Authentication:Apple:ClientId`.
3. Return URL: `{RedirectOrigin}/login` (local `http://localhost:5051/login`).
4. Identity key is Apple `sub`, not email (private relay / hidden email are normal).

### Microsoft

1. Entra app registration; SPA redirect `{RedirectOrigin}/login`.
2. Client ID → `Authentication:Microsoft:ClientId`.
3. Tenant must match `Authentication:Microsoft:TenantId` (`common` by default).

### Email (SMTP)

1. Set `Authentication:Smtp:*` via User Secrets locally / Railway in production.
2. Without SMTP host, codes are logged (`DEV login code…`) — development only.
3. OTP: 6 digits, HMAC with pepper, 10 min TTL, 5 attempts, ~60s cooldown, 5/hour/email.

#### Resend (SMTP)

Set on the .NET server (Railway) — and on Vercel if it also runs server-side code that sends mail:

| Variable | Value |
|---|---|
| `Authentication__Smtp__Host` | `smtp.resend.com` |
| `Authentication__Smtp__Port` | `587` |
| `Authentication__Smtp__EnableSsl` | `true` |
| `Authentication__Smtp__User` | `resend` |
| `Authentication__Smtp__Password` | Resend API key (`re_...`) |
| `Authentication__Smtp__From` | `onboarding@resend.dev` (testing only; use a verified domain in production) |

Never commit the API key.

#### Resend templates (designed in the dashboard)

SMTP cannot reference a Resend template, so when a Resend key is available the server sends through the
Resend **API** instead (`POST https://api.resend.com/emails`). With the SMTP settings above nothing else is
needed: the API reuses the same `re_...` key and `From`. Each email kind can then point at a template:

| Variable | Value |
|---|---|
| `Authentication__Resend__Templates__LoginCode` | Template id from the Resend editor URL (`/templates/<id>/editor`) |
| `Authentication__Resend__Templates__ReviewReminder` | Reminder to check again. HTML: `Auth/EmailTemplates/review-reminder.html`. Variables `{{{LINK}}}`, `{{{UNSUBSCRIBE_URL}}}`, `{{{EMAIL}}}` |
| `Authentication__Resend__Templates__YearEndReminder` | Form 106 / annual report reminder. HTML: `Auth/EmailTemplates/year-end-docs-reminder.html`. Variables `{{{YEAR}}}`, `{{{DOCS}}}`, `{{{HEADLINE}}}`, `{{{INTRO}}}`, `{{{LINK}}}`, `{{{UNSUBSCRIBE_URL}}}`, `{{{EMAIL}}}` |
| `Authentication__Resend__ApiKey` | Optional — only if it differs from the SMTP password |
| `Authentication__Resend__From` | Optional — only if it differs from the SMTP `From` |

In the template:

1. Put `{{{CODE}}}` where the 6-digit code goes (optionally `{{{EXPIRES_MINUTES}}}`). Variables without a fallback are required.
2. **Publish** the template — drafts cannot be sent.
3. Leave the subject empty or anything you like: the server always sends its own subject with the code in it.

An email kind with no template configured falls back to the built-in HTML, so adding a new email never
blocks on design. New kinds: add a factory in `EmailContent` (kind name + variables), then one
`Authentication__Resend__Templates__<Kind>` line.

---

## Security notes

- Raw OTP never stored; HMAC hash in Redis.
- Refresh logout denylists SHA-256(refreshToken) and revokes the session id, so the access token stops working immediately.
- Refresh rotates: the old token is remembered, and reuse after the grace window revokes that session id.
- OAuth: RS256 JWKS (issuer, audience, expiry, signature).
- Data Protection keys in Postgres survive deploys.
- `/email/start` returns 204 (no account enumeration).
- SPA responses send Content-Security-Policy (no `unsafe-inline` scripts), `nosniff`, `X-Frame-Options: DENY`, and a referrer policy. `frame-ancestors` is not in the meta tag (browsers ignore it there and log an error); clickjacking protection for the hosted site is `X-Frame-Options: DENY` plus the API's `frame-ancestors 'none'` header. The API sends `default-src 'none'` on its own responses.
- Forwarded client IPs are accepted only from loopback and configured proxies.

---

## Manual steps

- [ ] User Secrets locally (commands above)
- [ ] Google / Apple / Microsoft console setup
- [ ] SMTP for production OTP
- [ ] Railway: `Authentication__*` + Postgres + Redis + Cors
- [ ] Confirm `data_protection_keys` table exists after first API boot (`EnsureCreated`)

Code already wires login UI, OTP step, social providers, session restore, and guest continue.
