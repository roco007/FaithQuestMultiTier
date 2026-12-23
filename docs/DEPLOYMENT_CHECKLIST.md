# Production Deployment & Live-Event Checklist

Concise audit of the FaithQuest hosting topology, cold-start risks, environment contract, health checks, and pre-event backup/rollback runbook.

---

## 1. Current Topology & Region Audit

| Layer | Host | Current Region / Endpoint | Observed Status |
| :--- | :--- | :--- | :--- |
| **Frontend** | Vercel | Global CDN — served from **`bom1` (Mumbai)** (`x-vercel-id`) | `HTTP 200`, edge-cached |
| **Backend API** | Render (Docker, Node 22) | `https://faithquestmultitier.onrender.com` (Free tier) | **`HTTP 429` (`x-render-routing: hibernate-rate-limited`)** — hibernating |
| **Database** | Supabase Postgres 17 | **`eu-west-1` (Ireland)** (`aws-1-eu-west-1.pooler.supabase.com`) | Healthy, **high RTT from India** |

> [!WARNING]
> Every API request from India currently travels **India → Render → Ireland (`eu-west-1`)** and back. Even a single `SELECT 1` or `/discover` transaction pays cross-continent round-trip latency, and Render's Free tier is actively hibernating and returning `429 hibernate-rate-limited` during this audit.

### Recommended Region Pairing

Render offers 5 web-service regions (`oregon`, `ohio`, `virginia`, `frankfurt`, `singapore`) and **does not have a Mumbai region** (changing a Render service's region requires creating a new service; changing a Supabase project's region requires creating a new project and restoring a `pg_dump`).

| Target Audience | Supabase Region | Render Region | Notes |
| :--- | :--- | :--- | :--- |
| **India (recommended)** | **`ap-south-1` (Mumbai)** | **`singapore`** | Cuts DB RTT sharply vs `eu-west-1`. *(If sub-10 ms API↔DB RTT is ever needed, deploy the same `backend/Dockerfile` to Cloud Run `asia-south1` or Fly.io `bom`.)* |
| **Europe (current DB)** | `eu-west-1` (Ireland) | **`frankfurt`** | Keep Render in Frankfurt if staying on `eu-west-1`. |
| **US East / West** | `us-east-1` / `us-west-2` | **`virginia` / `oregon`** | Co-locate API and DB on the same coast. |

Vercel serves static assets and cached routes from the nearest edge POP (`bom1` for India). Also update `API_PROXY_TARGET` on Vercel whenever the Render service URL changes.

---

## 2. Always-On vs Free-Tier Trade-offs (Live Events)

| Setting | Free Tier | Always-On Paid Tier (Recommended for Events) |
| :--- | :--- | :--- |
| **Render Web Service** | Sleeps after 15 min idle; 30–60 s cold starts; can return `429 hibernate-rate-limited` (observed live) | **Starter (`\$7/mo`, 0.5 vCPU / 512 MB RAM)** — never sleeps, instant responses for `JoinPreflight`, GPS pings, and 3 s host polling |
| **Supabase Postgres** | Pauses after 7 days idle; no PITR; limited daily recovery | **Pro** — never pauses, automatic daily backups, optional Point-in-Time Recovery (PITR) |
| **Startup Migrations** | `backend/Dockerfile` runs `prisma migrate deploy && node dist/main.js` — slow cold starts risk port-scan timeouts | Always-on keeps the process booted; migrations run only on deploys |

**Recommendation:** Upgrade Render to **Starter** at least **24 hours before** any live event (and confirm Supabase is unpaused). You can downgrade afterward if budgets are tight, or leave Starter running for predictable availability.

---

## 3. `render.yaml` Blueprint Snippet

Commit this at the repo root only when you want Render Blueprint-managed deploys (never hardcode secrets here):

```yaml
services:
  - type: web
    name: faithquest-api
    runtime: docker
    rootDir: backend
    dockerfilePath: ./Dockerfile
    region: singapore # change to frankfurt if keeping Supabase eu-west-1
    plan: starter     # always-on for live events; never use free during events
    healthCheckPath: /api/v1/health
    autoDeploy: true
    envVars:
      - key: NODE_ENV
        value: production
      - key: PORT
        value: "3001"
      - key: DATABASE_URL
        sync: false # Transaction pooler :6543/postgres?pgbouncer=true
      - key: DIRECT_URL
        sync: false # Session pooler / direct :5432/postgres (Prisma CLI migrations)
      - key: JWT_SECRET
        sync: false # openssl rand -base64 48 (min 24 chars)
      - key: JWT_REFRESH_SECRET
        sync: false # openssl rand -base64 48 (distinct from JWT_SECRET)
      - key: JWT_ACCESS_TTL
        value: 15m
      - key: JWT_REFRESH_TTL
        value: 30d
      - key: CORS_ORIGIN
        sync: false # https://faith-quest-multi-tier.vercel.app,https://faith-quest-multi-tier-*.vercel.app
      - key: FRONTEND_ORIGIN
        sync: false # https://faith-quest-multi-tier.vercel.app
      - key: SENTRY_DSN
        sync: false # optional
      - key: SENTRY_ENVIRONMENT
        value: production
      - key: SUPABASE_URL
        sync: false # optional — required for PHOTO_PROOF uploads
      - key: SUPABASE_SERVICE_ROLE_KEY
        sync: false # optional — server-side only, never expose to frontend
      - key: SUPABASE_STORAGE_BUCKET
        value: photo-proofs
```

---

## 4. Environment Variable Matrix

> [!CAUTION]
> Always **percent-encode** reserved characters in Postgres passwords (e.g. `$` → `%24`, `@` → `%40`, `#` → `%23`). Rotate any password or secret that was ever pasted into a tracked file (restore placeholders in `backend/.env.example` before committing).

### Backend (Render)

| Variable | Required | Format / Value | Purpose |
| :--- | :---: | :--- | :--- |
| `DATABASE_URL` | Yes | `postgresql://postgres.<ref>:<PW>@<pooler>:6543/postgres?pgbouncer=true` | Runtime pooled connection (`PrismaPg` adapter) |
| `DIRECT_URL` | Yes (for DDL) | `postgresql://postgres.<ref>:<PW>@<pooler>:5432/postgres` | Session-mode / direct connection used by `prisma.config.ts` for `prisma migrate deploy` (bypasses PgBouncer transaction pooling) |
| `JWT_SECRET` | Yes | `openssl rand -base64 48` (≥ 24 chars; placeholders rejected in prod) | Access-token signing secret |
| `JWT_REFRESH_SECRET` | Yes | `openssl rand -base64 48` (distinct from `JWT_SECRET`) | Refresh-token signing secret |
| `JWT_ACCESS_TTL` | No | `15m` | Access JWT lifetime |
| `JWT_REFRESH_TTL` | No | `30d` | Refresh session lifetime |
| `NODE_ENV` | Yes | `production` | Enables strict validation, Helmet CSP, hides Swagger UI |
| `PORT` | No | `3001` (Render may override; server binds `0.0.0.0:$PORT`) | HTTP listen port |
| `CORS_ORIGIN` | Yes | Comma-separated exact origins + anchored wildcards (avoid `*` in prod) | Allowed browser origins (e.g. `https://faith-quest-multi-tier.vercel.app,https://faith-quest-multi-tier-*.vercel.app`) |
| `FRONTEND_ORIGIN` | No | `https://faith-quest-multi-tier.vercel.app` | Base URL for server-generated links |
| `SENTRY_DSN` / `SENTRY_ENVIRONMENT` / `SENTRY_RELEASE` | No | Unset = no-op | Scrubbed backend exception reporting |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_STORAGE_BUCKET` | Only for `PHOTO_PROOF` | Service role key (backend only); bucket defaults to `photo-proofs` | Supabase Storage upload + 7-day signed URLs |

### Frontend (Vercel)

| Variable | Scope | Value / Notes |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_API_URL` | Build + client | Public API base URL (or blank when proxying same-origin via `next.config.mjs`) |
| `API_PROXY_TARGET` | Server-only (`next.config.mjs`) | Render backend origin (`https://faithquestmultitier.onrender.com`) — update on region migration |
| `NEXT_PUBLIC_API_PROXY` | Build + client | Optional proxy toggle when routing through Next.js rewrites |
| `NEXT_PUBLIC_SITE_URL` | Build + server | Canonical frontend origin for OG/Twitter share previews |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Build + client | Maps key restricted by HTTP referrer to your Vercel/custom domains |
| `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Optional | Client/server error tracking (no-op when unset) |
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` / `NEXT_PUBLIC_ANALYTICS_DEBUG` | Optional | Funnel analytics sink (no-op when unset) |

### Secret Rotation Cadence
- **DB password:** Rotate in Supabase → Settings → Database, update both `DATABASE_URL` and `DIRECT_URL` on Render, redeploy.
- **JWT secrets:** Generate with `openssl rand -base64 48`, update on Render **before** an event (rotating invalidates all active player/creator logins — **never rotate mid-event**).
- **Supabase service role key:** Rotate only alongside a planned Render env update if compromised.

---

## 5. Health Check & Smoke-Test URLs

- **Direct backend:** `GET https://faithquestmultitier.onrender.com/api/v1/health`
- **Frontend proxy aliases:** `GET https://faith-quest-multi-tier.vercel.app/api/health` and `/health`
- **Implementation:** `@Public()` + `@SkipThrottle()` — executes a live `SELECT 1` query against Postgres.
  - Healthy: `{"status":"ok","database":"connected"}`
  - DB failure: `{"status":"degraded","database":"disconnected"}`

```bash
# 1. Liveness + DB round-trip (expect HTTP 200, "connected", < 1s warm)
curl -sS -w "\nHTTP %{http_code} in %{time_total}s\n" \
  https://faithquestmultitier.onrender.com/api/v1/health

# 2. Public share preview must NEVER leak keys, clues, questions, or coordinates
curl -sS https://faithquestmultitier.onrender.com/api/v1/hunts/by-code/<SHARE_CODE>

# 3. CORS preflight from production Vercel origin
curl -i -sS -X OPTIONS \
  -H "Origin: https://faith-quest-multi-tier.vercel.app" \
  -H "Access-Control-Request-Method: POST" \
  https://faithquestmultitier.onrender.com/api/v1/hunts/join
```

---

## 6. Pre-Event Backup, Readiness & Rollback Checklist

### T − 24 Hours (Before Every Live Event)
- [ ] **Render:** Confirmed on **Starter** (no sleep), `healthCheckPath: /api/v1/health`, latest CI green.
- [ ] **Database backup (port 5432 `DIRECT_URL`):**
  ```bash
  pg_dump "$DIRECT_URL" --format=custom --no-owner --no-acl \
    --file="faithquest_backup_$(date +%Y%m%d_%H%M%S).dump"
  ```
- [ ] **Migrations:** Run `cd backend && npx prisma migrate status` — confirm all migrations are applied and zero pending.
- [ ] **Secrets & CORS:** `DATABASE_URL` uses `:6543?pgbouncer=true`, `DIRECT_URL` uses `:5432`, `CORS_ORIGIN` excludes `*`, `backend/.env.example` contains only placeholders.
- [ ] **Media & previews:** Open `/g/<SHARE_CODE>` on WhatsApp/Slack to verify OG card, and test one hunt start on **both iOS Safari** (`.mov` HEVC alpha) and **Android Chrome** (`.webm` VP9 alpha).
- [ ] **Smoke tests:** All 3 `curl` checks above pass with HTTP 200 and low latency.

### During the Event
- **Do not** rotate `JWT_SECRET` / `JWT_REFRESH_SECRET` or DB passwords.
- **Do not** add/remove stops on the active hunt (replacing stops clears routes, resets scores/hints/progress, and deletes checkpoints). Reordering stops via `PATCH /hunts/:huntId/stops/order` is safe.

### Rollback Steps
1. **Backend regression:** Render Dashboard → **Events / Deploys** → **Rollback** to the last green Docker image. Verify `/api/v1/health` returns `connected`.
2. **Frontend regression:** Vercel Dashboard → **Deployments** → **Instant Rollback** to the previous production deployment.
3. **Database corruption / bad migration:** Because Prisma migrations are forward-only, do **not** run ad-hoc `DROP` SQL during an event. Instead:
   - Restore the pre-event `.dump` via `DIRECT_URL` (port 5432) — or trigger Supabase Dashboard daily backup / PITR restore (Pro plan):
     ```bash
     pg_restore --clean --if-exists --no-owner --no-acl \
       --dbname="$DIRECT_URL" faithquest_backup_<TIMESTAMP>.dump
     ```
   - Re-verify `npx prisma migrate status` and `/api/v1/health`.

### Post-Event
- [ ] Download the CSV report from `HuntPlayersPanel` before resetting or archiving the hunt.
- [ ] Archive completed test/event hunts and check Sentry logs for any unhandled client/API errors.
- [ ] Keep backups offline/encrypted (never commit `.dump` files to Git).
