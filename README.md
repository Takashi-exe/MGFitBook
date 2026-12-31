# MG Fit Book

Customer measurement app for **Mode Glamour**, a fashion design business in Nigeria.
Built mobile-first for an iPhone used while holding a measuring tape, and designed to
work offline.

**Current state: Phases 1, 2 and 3 complete.** The app is a local-first installable PWA
with a full offline app shell, plus a Django/DRF/Postgres backend and offline-first sync.

## What works

**Phase 1 — local data**
- Customer list with search by name or phone; add, edit and delete (soft delete)
- Duplicate-phone warning when adding or editing a customer (warns, still allows saving)
- Customer page with latest measurements, full immutable history and notes
- Measurement form for the customer's gender, pre-filled from the latest saved set
- Draft of the measurement form saved on every change, restored after an interruption
- Measurement fields per gender: add, rename, reorder and soft-delete
- JSON backup export, plus import with Merge (newest `updated_at` wins) or Replace
- Light / Dark / System theme switcher, remembered on the device, applied before first paint
- Everything is stored in IndexedDB on the device through Dexie; no network calls yet

**Phase 2 — installable offline PWA**
- Web app manifest and icons (192, 512 and maskable) so the app installs like a native app
- iOS home screen meta tags and an Apple touch icon for "Add to Home Screen"
- Service worker precaches the whole app shell; every screen opens and saves data fully offline
- `navigator.storage.persist()` requested on startup to protect IndexedDB from cleanup
- Settings → **Install on your phone** with short iPhone (Safari) and Android (Chrome)
  instructions plus a storage-protection status line
- Downloaded updates activate automatically at a safe moment (never while typing)

**Phase 3 — backend and sync**
- Django + DRF + Postgres API with client-generated UUID primary keys, soft deletes and
  `server_updated_at` cursors
- Single designer account created with `manage.py create_designer`; token login survives
  offline, no public sign-up
- Fixed-UUID seed fields seeded on the server exactly as on the device (`seed_fields`)
- Offline outbox (one row per changed record) inside the same IndexedDB transaction as
  every write; push is idempotent and newest `updated_at` wins
- Pull from a `(server_updated_at, id)` keyset cursor with pagination; every non-empty page
  returns the cursor of its last row (the final page too), with full microsecond precision;
  pulled records never re-enter the outbox
- Login is rate-limited per IP (default 5/min, `LOGIN_THROTTLE_RATE`)
- Django serves the built PWA itself (`/` and every app route return `index.html`), with
  HTTPS redirect, secure cookies and HSTS on by default when `DEBUG=0`, and a gunicorn
  config for production
- Sync on app open, on return to the foreground, on reconnect and from **Sync now**
  (iPhone has no Background Sync)
- Settings → **Sync**: sign in/out, connection state, last synced time, pending count

## Quick start

### Frontend

Requirements: **Node 22.22+** (Vite 8 requirement) and npm. Tested with Node 26.

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run the data-logic test suite once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Typecheck, then build the production app into `frontend/dist/` |
| `npm run preview` | Serve the production build locally |

### Backend (Phase 3 sync)

Requirements: **Python 3.12+** and **PostgreSQL** (tested with Python 3.15 and Django 5.2).
Create a Postgres database and user first, for example:

```bash
sudo -u postgres psql -c "CREATE USER mgfitbook WITH PASSWORD 'mgfitbook';"
sudo -u postgres psql -c "CREATE DATABASE mgfitbook OWNER mgfitbook;"
```

Then:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # edit POSTGRES_* and DJANGO_SECRET_KEY
python manage.py makemigrations sync   # first time only: create sync/migrations/0001_initial.py
python manage.py migrate
python manage.py create_designer --username designer   # prompts for a password
python manage.py runserver 127.0.0.1:8000
```

**If `migrate` says `connection to server at "127.0.0.1", port 5432 failed: Connection
refused`**, the Postgres server is not running (or not installed). Check and start it:

```bash
pg_isready                          # "accepting connections" means it is up
sudo systemctl enable --now postgresql
sudo -u postgres psql -c "SELECT version();"
```

If that says `command not found`, install Postgres first (Arch/Omarchy:
`sudo pacman -S postgresql`, then `sudo -u postgres initdb -D /var/lib/postgres/data`
and `sudo systemctl enable --now postgresql`; Debian/Ubuntu: `sudo apt install postgresql`).
Then create the user and database exactly as shown above and re-run `migrate`.

- `create_designer` creates the single account and seeds the 27 fixed fields for it.
  Use `--superuser` if you also want to sign in to `/admin/`.
- `python manage.py seed_fields` re-adds missing seed fields without touching renamed or
  deleted ones.
- Backend tests: `python manage.py test sync`. Without Postgres available, add
  `TEST_DATABASE_SQLITE=1` in front of the command to run the same suite on SQLite.
- The Vite dev and preview servers proxy `/api` to `http://127.0.0.1:8000` (see
  `vite.config.ts`), so run both and open the frontend as usual. When the frontend is
  hosted separately, set `VITE_API_BASE_URL` (see `frontend/.env.example`) and list the
  frontend origin in `CORS_ALLOWED_ORIGINS` / `CSRF_TRUSTED_ORIGINS` in `backend/.env`.

API endpoints (all under `/api/`):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `health/` | Liveness check, no auth |
| `POST` | `auth/login/` | `{username, password}` → `{token, username}`; throttled per IP |
| `POST` | `auth/logout/` | Revoke the token |
| `GET` | `auth/me/` | Current username |
| `POST` | `sync/push/` | `{fields, customers, measurement_sets}` → per-record `created`/`updated`/`ignored` |
| `GET` | `sync/pull/?since=&since_id=&limit=` | Changes ordered by `(server_updated_at, id)` with `next_cursor` (on every non-empty page) and `has_more` |

Timestamps sent to the API must include a timezone (`Z` or a `+HH:MM` offset); naive
timestamps are rejected with `400`. Record timestamps are returned in UTC with millisecond
precision; only the pull cursor keeps full microsecond precision.

### Deploy on Render (free web service) with Neon Postgres

This is the easiest way to put MG Fit Book online: one free Render **Python** web service
serves the Django API **and** the built React PWA from the same origin, and the database is
a free **Neon** Postgres project. `render.yaml` and `build.sh` at the repo root describe
the whole deploy; no secrets are stored in them.

Free-tier caveats (from Render's and Neon's docs): Render's free web service **spins down
after 15 minutes without traffic** and takes about a minute to wake on the next request;
it has **no shell/SSH**, no background workers and no one-off jobs. Neon's free plan
suspends compute after **5 minutes of inactivity** (it wakes on the next query) and has
1 GB storage / 100 CU-hours per month. The service filesystem is ephemeral — everything
persistent lives in Neon.

#### 1. Create the Neon database

1. Sign up at <https://console.neon.tech>, create a project (choose a region near Render's
   `oregon`, e.g. `aws-us-west-2` or `aws-us-east-2`).
2. In the Neon Console click **Connect** and copy the connection string. It looks like:

   ```text
   postgresql://USER:PASSWORD@ep-xxxx-REGION.aws.neon.tech/DBNAME?sslmode=require&channel_binding=require
   ```

   Keep **Connection pooling** on (the `-pooler` hostname) or off — both work. The backend
   automatically disables Django server-side cursors for a `-pooler` host (Neon's pooler is
   PgBouncer in transaction mode). Keep the `sslmode=require` in the URL.
3. Keep the string safe — it is the `DATABASE_URL` secret. Do not commit it.

#### 2. Push the repo to GitHub/GitLab and create the Blueprint

1. Commit `render.yaml`, `build.sh`, `backend/` and `frontend/` to the repository's default
   branch. Confirm `backend/.env` is **not** tracked (`git ls-files backend/.env` must be
   empty — `.gitignore` already excludes it).
2. In the Render Dashboard: **New → Blueprint**, select the repository. Render reads
   `render.yaml` and creates one free web service named `mg-fit-book` in `oregon`.
3. Render prompts for the variables marked `sync: false` (only on this first setup):
   paste `DATABASE_URL` from Neon. `DJANGO_SECRET_KEY` is generated by Render; the other
   values come from `render.yaml`.
4. Click **Apply**. The first build runs `./build.sh`:

   ```text
   npm ci --include=dev && npm run build   # builds frontend/dist (Vite + PWA)
   pip install -r backend/requirements.txt
   python manage.py collectstatic --no-input
   python manage.py migrate --noinput
   python manage.py seed_fields --skip-if-no-users   # no-op until create_designer runs
   ```

   Render's Python runtime includes Node/npm, so the frontend build works in the same
   build. The first deploy can take a few minutes; later builds are faster.

#### 3. Environment variables

All values except `DATABASE_URL` are already in `render.yaml`; you can also set them in the
dashboard under **Environment**. Never commit real secrets.

| Variable | Value | Why |
| --- | --- | --- |
| `DATABASE_URL` | Neon connection string (**secret**, `sync: false`) | Postgres host, user, password, database; `sslmode` comes from the URL |
| `PGSSLMODE` | `require` | Forces TLS when `DATABASE_URL` has no `sslmode`; Neon requires SSL |
| `DJANGO_SECRET_KEY` | generated by Render (`generateValue: true`) | Django secret; Render creates a random 256-bit value |
| `DJANGO_DEBUG` | `0` | Production mode; turns on HTTPS redirect, secure cookies and HSTS |
| `GUNICORN_BIND` | `0.0.0.0:10000` | Render forwards traffic to `$PORT` (default `10000`) on `0.0.0.0`; used by the start command |
| `PYTHON_VERSION` | `3.14.10` | Render's current default Python (must be fully qualified) |
| `NODE_VERSION` | `26.15.1` | Node used for the frontend build (matches the tested version) |
| `DJANGO_ALLOWED_HOSTS` | *(optional)* `fitbook.example.com` | Only for a custom domain; `RENDER_EXTERNAL_HOSTNAME` is added automatically |
| `CSRF_TRUSTED_ORIGINS` | *(optional)* `https://fitbook.example.com` | Only for a custom domain; `RENDER_EXTERNAL_URL` is added automatically |
| `LOGIN_THROTTLE_RATE` | *(optional)* `5/min` | Login attempts per IP (DRF throttle) |
| `WEB_CONCURRENCY` | *(optional)* Render sets `1` on free | Gunicorn worker count (`GUNICORN_WORKERS` overrides it) |
| `FORWARDED_ALLOW_IPS` | *(set by Render to `*`)* | Lets gunicorn trust Render's load balancer's `X-Forwarded-Proto`; `gunicorn.conf.py` falls back to `127.0.0.1` locally |
| `DJANGO_SECURE_SSL_REDIRECT`, `DJANGO_SESSION_COOKIE_SECURE`, `DJANGO_CSRF_COOKIE_SECURE`, `DJANGO_SECURE_HSTS_SECONDS` | *(optional overrides)* | Default to `1`/`31536000` with `DJANGO_DEBUG=0`; only set to `0` for plain-HTTP testing |

Render's dashboard **Environment** page shows the values; use **Save, rebuild, and deploy**
after changing them. Render's own variables `RENDER_EXTERNAL_HOSTNAME` and
`RENDER_EXTERNAL_URL` are added to `ALLOWED_HOSTS` / `CSRF_TRUSTED_ORIGINS` by the backend
automatically, so the `onrender.com` URL works without extra configuration.

#### 4. Create the designer account from your laptop (no Render shell)

The free tier has no shell, and `create_designer` needs to run once against Neon. Run it
from your laptop using the same Neon `DATABASE_URL`:

1. In the Neon Console, click **Connect** and copy the connection string for the project
   (either the pooled or direct one — `migrate` has already run on Render).
2. From the repository root on your laptop, with the backend virtualenv installed
   (`cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`):

   ```bash
   cd backend
   export DATABASE_URL='postgresql://USER:PASSWORD@ep-xxxx-REGION.aws.neon.tech/DBNAME?sslmode=require&channel_binding=require'
   .venv/bin/python manage.py create_designer --username designer
   ```

   It prompts for the password twice (hidden), creates the account and seeds the 27 fixed
   measurement fields for it. To also use `/admin/`, add `--superuser`.
   Use a temporary `export` (or a local `.env` you never commit) so the Neon URL is not
   left in your shell history or in git. `PGSSLMODE=require` is optional here because the
   Neon URL already contains `sslmode=require`; if you paste a URL without it, set
   `export PGSSLMODE=require`.
3. Verify from the laptop (optional):

   ```bash
   .venv/bin/python manage.py seed_fields --username designer   # "0 created ... 27 already present"
   ```

   Or simply sign in from the app once the Render deploy is live.
4. If you ever lose the password, run the same `create_designer` command again — it
   updates the password without re-seeding or deleting data.

#### 5. Point the app at Render and check it

1. Open `https://mg-fit-book.onrender.com` (the first request may take ~1 minute while the
   free service wakes). The PWA loads, and `https://mg-fit-book.onrender.com/api/health/`
   returns `{"ok": true}`.
2. On the phone/desktop, open the URL in Safari/Chrome, add to Home Screen if desired, then
   **Settings → Sync**, enter the designer username/password and tap **Sync now**.
3. The health check path is `/api/health/` (already set in `render.yaml`); Render marks the
   deploy healthy once it answers `2xx` within 5 seconds. `DJANGO_DEBUG=0` keeps the SPA
   fallback working: `/settings` returns `index.html`, while `/api/...` and `/assets/...`
   stay JSON/static.
4. **Custom domain (optional):** in Render add the domain, then set
   `DJANGO_ALLOWED_HOSTS=fitbook.example.com` and
   `CSRF_TRUSTED_ORIGINS=https://fitbook.example.com` in the dashboard and redeploy.

**Troubleshooting:** `DisallowedHost` / `400` on the `onrender.com` URL means
`RENDER_EXTERNAL_HOSTNAME` was not picked up (check the service's environment); a database
connection error usually means `DATABASE_URL` is missing/typo'd or `sslmode` was stripped —
keep `PGSSLMODE=require`. If the build fails at `npm run build`, check the build log for
Node version (`NODE_VERSION=26.15.1`).

### Deployment (self-hosted, production)

One server serves both the API and the built PWA on the same origin. nginx terminates
HTTPS and proxies to gunicorn.

1. **Build the frontend:** `cd frontend && npm ci && npm run build`. Django then serves
   `frontend/dist` for `/` and every app route (`index.html` fallback, so a hard reload on
   `/settings` works with `DEBUG=0`), and WhiteNoise serves the hashed assets under
   `/assets` plus the root files (`sw.js`, manifest, icons). A missing build or a missing
   asset returns 404, never `index.html`.
2. **Configure `backend/.env`:**

   ```bash
   DJANGO_DEBUG=0
   DJANGO_SECRET_KEY=...                      # long random string, never commit it
   DJANGO_ALLOWED_HOSTS=fitbook.example.com
   POSTGRES_DB=mgfitbook
   POSTGRES_USER=mgfitbook
   POSTGRES_PASSWORD=...
   CSRF_TRUSTED_ORIGINS=https://fitbook.example.com
   ```

   With `DJANGO_DEBUG=0` these default on: `SECURE_SSL_REDIRECT` (HTTP → HTTPS),
   `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, one-year `SECURE_HSTS_SECONDS` and
   `SECURE_PROXY_SSL_HEADER` (trusts `X-Forwarded-Proto: https` from the proxy). Every flag
   has an env override (`DJANGO_SECURE_SSL_REDIRECT=0`, `DJANGO_SECURE_HSTS_SECONDS=0`, …)
   — only use them for plain-HTTP LAN testing or a different TLS setup.
   `LOGIN_THROTTLE_RATE` (default `5/min`) sets the per-IP login limit.
3. **Prepare Django:**

   ```bash
   cd backend
   source .venv/bin/activate
   pip install -r requirements.txt
   python manage.py collectstatic --noinput   # admin static files with DEBUG=0
   python manage.py migrate
   python manage.py create_designer --username designer
   ```

4. **Run gunicorn** (`backend/gunicorn.conf.py` binds `127.0.0.1:8000` with two workers and
   logs to stdout/stderr):

   ```bash
   .venv/bin/gunicorn -c gunicorn.conf.py config.wsgi:application
   ```

   To keep it running, a systemd unit such as `/etc/systemd/system/mgfitbook.service`:

   ```ini
   [Unit]
   Description=MG Fit Book backend
   After=network.target postgresql.service

   [Service]
   User=mgfitbook
   WorkingDirectory=/srv/mgfitbook/backend
   ExecStart=/srv/mgfitbook/backend/.venv/bin/gunicorn -c gunicorn.conf.py config.wsgi:application
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

   The service user needs read access to `backend/`, `backend/.env` and `frontend/dist`.
5. **Put nginx with TLS in front** (for example `sudo certbot --nginx -d fitbook.example.com`):

   ```nginx
   server {
       listen 443 ssl;
       server_name fitbook.example.com;

       location / {
           proxy_pass http://127.0.0.1:8000;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

   nginx must send `X-Forwarded-Proto`, otherwise Django's HTTPS redirect loops. If you
   host the frontend separately instead, set `VITE_API_BASE_URL` (see
   `frontend/.env.example`) and add the frontend origin to `CORS_ALLOWED_ORIGINS` /
   `CSRF_TRUSTED_ORIGINS`.
6. **Check:** `https://fitbook.example.com/` and `/settings` load the app, `/api/health/`
   answers `{"ok": true}` over HTTPS, plain `http://` redirects to `https://`, and
   Settings → Sync signs in and syncs. After deploying a new build, restart gunicorn and
   run `python manage.py migrate` if models changed.

### Database backups

Postgres is the server's authoritative copy; every phone also keeps a copy in IndexedDB.
Back up the database regularly and keep copies off the server.

- **One-off backup** (custom compressed format, restored with `pg_restore`):

  ```bash
  mkdir -p ~/mgfitbook-backups
  pg_dump -Fc -U mgfitbook -h 127.0.0.1 -d mgfitbook \
    -f ~/mgfitbook-backups/mgfitbook-$(date +%Y%m%d-%H%M).dump
  ```

  Put the password in `~/.pgpass` (mode `600`) or set `PGPASSWORD` for the command.
- **Nightly backup with 30-day retention** (`crontab -e`):

  ```cron
  17 2 * * * pg_dump -Fc -U mgfitbook -h 127.0.0.1 -d mgfitbook -f /home/mgfitbook/mgfitbook-backups/mgfitbook-$(date +\%Y\%m\%d-\%H\%M).dump && find /home/mgfitbook/mgfitbook-backups -name 'mgfitbook-*.dump' -mtime +30 -delete
  ```

  Also copy the dumps to another machine or storage service (rsync, any S3-compatible
  storage); a backup that only lives on the server is not a backup.
- **Restore** into a fresh database first, verify it, then switch:

  ```bash
  createdb -U mgfitbook -h 127.0.0.1 mgfitbook_restore
  pg_restore -U mgfitbook -h 127.0.0.1 -d mgfitbook_restore mgfitbook-20260101-0217.dump
  python manage.py migrate --check   # with POSTGRES_DB=mgfitbook_restore
  ```

  To restore over the current database instead, use `pg_restore --clean --if-exists`
  with gunicorn stopped, then start it again.
- **Recovery with an empty database:** devices hold their own copy. After `migrate` and
  `create_designer`, **sign out and sign in again** on each device — sign-in resets the
  initial-upload flag, so the next sync uploads all local records and nothing is lost even
  without a recent dump.
- **Per-device backup:** Settings → Backup & restore still exports a JSON file of
  everything on that phone (including soft deletes).

### Testing the PWA on an iPhone

The service worker needs a **secure context**: HTTPS, or `localhost` on the same machine.
A plain `http://<LAN-IP>:5173` dev address on the phone will load the app online but the
service worker cannot register, so nothing is cached for offline use.

Options, easiest first:

1. **HTTPS tunnel (recommended):** run `cd frontend && npm run build && npm run preview -- --host`
   and expose it with a tunnel such as `npx localtunnel --port 4173` or `cloudflared tunnel --url http://localhost:4173`.
   Open the HTTPS URL in Safari on the iPhone.
2. **Deploy the `frontend/dist` folder** to any static HTTPS host (Netlify, Cloudflare
   Pages, Vercel, GitHub Pages with a base path). Because the app uses browser-history
   routes, the host must serve `index.html` for unknown paths (a "SPA fallback").
3. **For layout-only testing over LAN HTTP:** `npm run dev -- --host` on
   `http://<LAN-IP>:5173` still works for everything except offline caching and install.
   `crypto.randomUUID()` is also missing in that context, so the app falls back to
   `crypto.getRandomValues()`.

Once the HTTPS build has loaded fully **once** while online, turn on Airplane Mode,
reopen the app from the home screen and check that customers and measurements still open
and save.

### iPhone: Add to Home Screen

1. Open the app in **Safari** (not Chrome — only Safari can add to the home screen on iPhone).
2. Tap the **Share** button (square with an up arrow; on newer iOS it may be in the bottom
   toolbar or behind ••• in the address bar).
3. Scroll down and tap **Add to Home Screen**.
4. Tap **Add** in the top-right corner.

The same steps are shown in the app under **Settings → Install on your phone**, together
with a line saying whether this browser reports your data as persistent.

### How sync works (Phase 3)

The UI still reads and writes only IndexedDB. Sync runs beside it and never blocks a save.

1. **Outbox.** Every local create/update/soft-delete writes one outbox row
   (`entity:record_id`) in the same Dexie transaction as the record itself. One row per
   record means `outbox.count()` is exactly the pending-change count, and the latest
   version is always what gets sent. Seed inserts and pulled records are never queued.
2. **Push.** `POST /api/sync/push/` sends fields → customers → measurement sets. The server
   upserts by client UUID in one transaction; if the incoming `updated_at` is strictly
   newer it replaces the stored row and bumps `server_updated_at`, otherwise it answers
   `ignored`. Replaying the same push is a no-op, and the outbox row is only removed when
   no newer local edit arrived while the request was in flight.
3. **Pull.** `GET /api/sync/pull/?since=&since_id=&limit=` returns records ordered by
   `(server_updated_at, id)` with a keyset cursor, so a client resumes without gaps or
   repeats. Every non-empty page — including the last one — returns `next_cursor` for its
   last row, and the client saves it after each page, so a sync with fewer records than a
   page does not download them again next time. The cursor keeps full microsecond
   precision (record timestamps stay millisecond ISO strings). Pulled changes are merged
   with newest `updated_at` winning (local wins ties) and are **not** put back in the
   outbox. The cursor is stored in `sync_meta`.
4. **First sign-in.** If the phone already had data, the first sync queues everything once
   and uploads it; ids are client UUIDs so it is uploaded without duplicating anything and
   is safe to repeat if the app is closed mid-way.
5. **When it runs.** App open, return to foreground (`visibilitychange`), reconnect
   (`online` event) and the **Sync now** button. iPhone has no Background Sync, so those
   are the hooks; overlapping triggers share one in-flight sync.
6. **Auth.** `manage.py create_designer` makes the single account; signing in stores the
   DRF token in IndexedDB, so the app stays signed in offline. A 401 marks the session
   expired and asks you to sign in again; local data is untouched. Signing out removes
   only the token.

If both devices edit the same record, the later `updated_at` wins; the loser sees the
winner's version after the next pull. Soft deletes are ordinary updates (a `deleted_at`
timestamp), so they sync the same way. Drafts are local-only and never synced.

### Sync notes and limits

- Fields are seeded on each device and on the server with the same fixed UUIDs and the
  same timestamp (`2026-01-01T00:00:00.000Z`), so untouched seed fields agree everywhere.
  If you change a seed field's name or position on one device, that edit wins after sync;
  deleting a field is a soft delete that syncs to the other device too.
- A measurement set references its customer by UUID. If a set reached the server before
  its customer, the push is rejected with a clear message; the client sends customers
  first, and a later sync retries.
- Tokens are long-lived and sent over `Authorization: Token …`; use HTTPS in production
  (the PWA already requires HTTPS for the service worker, and Django's production defaults
  enforce the redirect). Rotate the token by signing in again after deleting it in the
  admin. Login attempts are throttled per IP (`5/min` by default, `LOGIN_THROTTLE_RATE`).
- Pull pages are capped at 200 records per call (500 max) and the client loops until
  `has_more` is false. `next_cursor` is returned on every non-empty page, including the
  last, so the saved cursor advances after a single-page sync.
- Timestamps must carry a timezone (`Z` or `+HH:MM`); the API rejects naive timestamps.

## Folder structure

```text
MGFitBook/
├── README.md
├── render.yaml                   # Render Blueprint: free Python web service serving API + PWA
├── build.sh                      # Render build: frontend build, pip install, migrate, seed_fields
├── .gitignore
└── frontend/
    ├── index.html                  # viewport-fit=cover, iOS meta tags, pre-paint theme script
    ├── package.json
    ├── vite.config.ts              # Vite + React + Tailwind + VitePWA manifest & workbox; Vitest
    ├── public/
    │   ├── favicon.svg
    │   ├── apple-touch-icon.png    # 180×180, iOS home screen
    │   ├── pwa-192x192.png
    │   ├── pwa-512x512.png
    │   └── pwa-maskable-512x512.png
    └── src/
        ├── main.tsx                # apply theme, seed fields, mount app + PWA registration
        ├── App.tsx                 # routes
        ├── vite-env.d.ts           # vite-plugin-pwa client types
        ├── styles/
        │   ├── theme.css           # ALL theme colour tokens (light + dark)
        │   └── index.css           # Tailwind import, token mapping, base styles
        ├── db/
        │   ├── db.ts               # Dexie schema v1 + v2 (outbox, sync_meta)
        │   ├── types.ts            # Customer, MeasurementField, MeasurementSet, Draft
        │   ├── seedFields.ts       # fixed-UUID seed fields + idempotent seeding
        │   ├── customers.ts        # repo functions for customers
        │   ├── fields.ts           # repo functions for fields
        │   ├── measurementSets.ts  # repo functions + prefill/draft helpers
        │   ├── drafts.ts           # measurement draft storage
        │   ├── outbox.ts           # pending-change queue (one row per record)
        │   ├── syncMeta.ts         # token, cursor, last_synced_at, ... in IndexedDB
        │   ├── merge.ts            # newest-updated_at-wins helper shared with sync
        │   └── backup.ts           # backup format, validation, export, merge/replace
        ├── sync/                   # Phase 3 sync engine (never touches the UI directly)
        │   ├── api.ts              # fetch wrapper, ApiError, API base URL
        │   ├── auth.ts             # sign in/out, token storage
        │   ├── engine.ts           # initial upload, push outbox, pull pages, apply
        │   ├── status.ts           # useSyncStatus hook
        │   ├── stores.ts           # reactive online / syncing booleans
        │   └── triggers.ts         # app open, foreground, reconnect triggers
        ├── lib/
        │   ├── ids.ts              # UUID v4 with non-secure-context fallback
        │   ├── phone.ts            # phone digit normalisation
        │   ├── customerSearch.ts   # search + duplicate-phone matching
        │   ├── numbers.ts          # strict positive-decimal parsing
        │   ├── time.ts             # timestamps, dates, relative-time helpers
        │   ├── theme.ts            # theme store, persistence, system listener
        │   ├── pwa.ts              # storage persistence + "is user busy" update guard
        │   ├── pwaRegister.ts      # service worker registration (uses virtual:pwa-register)
        │   ├── install.ts          # platform detection for install instructions
        │   ├── files.ts            # file download helper
        │   ├── errors.ts, cx.ts    # small helpers
        │   └── *.test.ts           # helper tests
        ├── components/             # Button, Screen, PageHeader, SegmentedControl,
        │                           # ConfirmDialog, FormField, Notice, EmptyState, icons
        ├── features/
        │   ├── customers/          # CustomerListPage, CustomerFormPage, CustomerDetailPage
        │   ├── measurements/       # MeasurementFormPage
        │   ├── fields/             # FieldsPage
        │   ├── settings/           # SettingsPage (theme switcher + links)
        │   ├── sync/               # SyncPage (sign in/out, status, Sync now)
        │   ├── install/            # InstallPage (Add to Home Screen help + storage status)
        │   ├── backup/             # BackupPage
        │   └── NotFoundPage.tsx
        └── test/                   # fake-indexeddb setup, DB reset, factories

backend/                            # Phase 3 sync server
├── manage.py, requirements.txt, gunicorn.conf.py, .env.example
├── config/                         # settings (from env), urls, wsgi/asgi
│   └── views.py                    # serves frontend/dist/index.html for app routes
└── sync/
    ├── models.py                   # SyncRecord base + Customer, MeasurementField, MeasurementSet
    ├── serializers.py              # validation for push/pull (timezone required)
    ├── views_auth.py               # login (rate-limited) / logout / me / health
    ├── views_sync.py               # push upserts, pull cursor stream
    ├── seed.py                     # the same 27 fixed field UUIDs
    ├── management/commands/        # create_designer, seed_fields
    └── tests/                      # auth, push, pull, commands, frontend serving, production, render
```

## How the data layer works

The screens **never read or write IndexedDB directly**. They call small functions in
`src/db/`, and reads use `useLiveQuery` (from `dexie-react-hooks`) so a screen updates by
itself when its table changes. Those same write functions add outbox rows, so sync needed
no changes in any screen.

### Records and tables

All domain records have `id` (UUID made on the device), `created_at`, `updated_at` and
`deleted_at` (timestamp while soft-deleted, `null` while live). Timestamps are ISO
strings in UTC; on the server they also have `owner` and `server_updated_at`.

| Dexie table | Key / indexes | Contents |
| --- | --- | --- |
| `customers` | `id`, `name`, `updated_at` | `name, phone, gender (M/F), notes` |
| `fields` | `id`, `gender`, `[gender+position]`, `updated_at` | `name, gender, position` |
| `measurement_sets` | `id`, `customer_id`, `taken_at`, `updated_at` | `customer_id, taken_at, unit (in/cm), values {field_id: number}, notes` |
| `measurement_drafts` | `customer_id` | unsaved form state; **not** a synced record |
| `outbox` | `id` (`entity:record_id`), `entity`, `record_id`, `updated_at` | pending changes waiting for push |
| `sync_meta` | `key` | `token`, `username`, `cursor`, `last_synced_at`, `last_error`, `initial_upload_done`, `needs_sign_in` |

Schema versioning lives in `db.ts`: version 1 is the Phase 1 schema and version 2 adds
`outbox` and `sync_meta` (with an upgrade step that normalises untouched seed-field
timestamps). Add `this.version(3)` for future changes — never edit an old version, or
existing phones cannot upgrade.

### Seeding and fixed IDs

`seedFields.ts` hard-codes the 27 seed fields with fixed UUIDs (UUID v5 of
`field/<gender>/<slug>`). Seeding runs on every launch and only inserts IDs that are
missing. A seed field that was renamed stays renamed; one that was soft-deleted is not
brought back. `backend/sync/seed.py` holds the same 27 entries for the server, and both
sides stamp new seed rows with `2026-01-01T00:00:00.000Z` so every device and the server
agree on their version. Measurement sets refer to fields by ID, so never regenerate them.

### Soft deletes

- **Customer:** `deleted_at` is set, the customer disappears from the list, and their
  draft is removed. Their measurement sets stay in the database so backups and later sync
  keep history.
- **Field:** `deleted_at` is set, so it vanishes from new measurement forms and from the
  field manager. The row stays, so older sets still resolve the field's ID to its name.
  Renaming a field updates how old sets display it, because sets store IDs, not names.
- **Backup:** includes soft-deleted rows as tombstones so a restore is faithful. Drafts
  are intentionally excluded — they are unsaved working state, not customer data.

### Measurement sets

- Saving always **inserts a new set**; history is never edited or overwritten.
- A new form is pre-filled from the customer's latest set by `taken_at` (ties broken by
  `created_at`). Only fields that are still live for the customer's current gender are
  copied. With no previous set it starts blank in inches.
- One unit per set. Numbers are parsed as positive decimals (`15`, `15.25`) and stored
  unchanged in that unit. **Switching the unit does not convert existing numbers.**
- Blank fields are allowed; at least one measurement is required. Invalid entries show a
  per-field message and nothing is saved.
- `taken_at` defaults to now (date picker can change it). Backdated sets sort by
  `taken_at`, so the newest date is still "Latest measurements".
- Changing a customer's gender is allowed with a warning: old sets keep showing their
  original fields, new forms use the new gender's fields, and a pending draft for that
  customer is discarded on save.

### Duplicate phone numbers

Phone is optional and **not unique**. The warning compares normalised digits and treats
`0803 123 4567`, `2348031234567` and `+234 803 123 4567` as the same Nigerian number.
The customer being edited is excluded. The same normalisation powers phone search,
including partial numbers and the `+234` / leading-`0` forms.

### Drafts

The measurement form writes a draft on every change — values as **raw text** (so `"15."`
survives), plus date, unit and notes. Reopening the form restores it and shows a
"Discard draft" option. Saving a set deletes the draft in the same IndexedDB transaction,
so an interruption can never leave both. Deleting the customer or changing their gender
also clears the draft. Leaving the form without editing creates no draft.

### Backup format and import

```json
{
  "format": "mg-fit-book-backup",
  "version": 1,
  "exported_at": "2026-12-28T10:00:00.000Z",
  "data": {
    "customers": [],
    "fields": [],
    "measurement_sets": []
  }
}
```

- Export writes every row of the three domain tables (including tombstones), sorted by
  ID. On iPhone the file lands in Downloads (Files app) or opens the share sheet.
- Import reads the whole file first, validates every field, type, UUID, timestamp,
  duplicate ID and reference (sets → customers and fields, values → fields) before
  touching the database. Any problem rejects the file with a readable message.
- **Merge** keeps local records and only writes incoming records that are missing or have
  a strictly newer `updated_at`. A local record wins a timestamp tie. Drafts for
  customers who end up deleted are removed.
- **Replace** asks for confirmation, clears customers, fields, sets and drafts, and
  restores the backup exactly.
- Both modes run in one transaction. The file includes soft-deleted tombstones, so the
  "live" counts shown in the UI can be lower than the raw row counts in the JSON.

## Theme and colours

All app colours live in **`frontend/src/styles/theme.css`** as CSS variables. Tailwind
maps them to semantic classes (`bg-bg`, `bg-surface`, `text-text`, `text-muted`,
`text-accent`, `bg-primary`, `text-on-primary`, `border-border`, `bg-danger`,
`text-on-danger`) in `styles/index.css`. Change the hex values in `theme.css` and the
whole app re-colours.

| Role | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--mg-bg` | `#FFFFFF` | `#16121C` | Page background, input wells, selected labels |
| `--mg-surface` | `#F7F3FB` | `#211B2A` | Cards, segmented tracks, notices |
| `--mg-primary` | `#B794D6` | `#C9ACE8` | Primary button / selected segment background |
| `--mg-on-primary` | `#241B2F` | `#241B2F` | Text and icons on primary |
| `--mg-accent` | `#6B4A8E` | `#C9ACE8` | Eyebrows, links, badges, warnings, focus outline |
| `--mg-text` | `#241B2F` | `#F4F0F8` | Main text |
| `--mg-muted` | `#6E6479` | `#B3A9BF` | Hints, dates, placeholders, secondary text |
| `--mg-border` | `#E6DCF0` | `#362D43` | Borders and dividers |
| `--mg-danger` | `#A1263D` | `#FF9EAD` | Delete buttons, error text, invalid borders |
| `--mg-on-danger` | `#FFFFFF` | `#241B2F` | Text on danger buttons |

`--mg-danger` / `--mg-on-danger` are the only additions beyond the supplied palette,
needed for destructive actions and error messages.

**Contrast (WCAG 2.1, AA needs 4.5:1 for normal text).** The pale primary lilac is never
used as text on a light background; it is only a button background with `#241B2F` text.

| Pair | Light | Dark |
| --- | --- | --- |
| Text on background | 16.5 | 16.4 |
| Text on surface | 15.1 | 14.9 |
| Muted on background | 5.6 | 8.2 |
| Muted on surface | 5.1 | 7.5 |
| Accent on background | 7.0 | 9.3 |
| Accent on surface | 6.4 | 8.4 |
| `on-primary` on primary | 6.5 | 8.3 |
| `on-danger` on danger | 7.3 | 8.4 |
| Danger on surface | 6.7 | 8.6 |

### Theme switcher

- Options are **Light, Dark, System**; default is **System** (follows
  `prefers-color-scheme` and reacts when the phone switches appearance while the app is
  open). The choice is stored in `localStorage` under `mgfb.theme`.
- **No flash:** a small inline script in `index.html` runs in `<head>` before the
  stylesheet and sets `<html data-theme="light|dark">` from the saved choice (or the
  system setting). `theme.css` switches tokens on `html[data-theme="dark"]`.
- `src/lib/theme.ts` reads the resolved background from the `--mg-bg` CSS variable and
  updates `<meta name="theme-color">`; the static value in `index.html` is only a
  pre-script fallback.
- Works offline: it uses only CSS variables, `localStorage` and `matchMedia`.
- The switcher is on **Settings**. If `localStorage` is blocked, the choice still applies
  for the session.

## How the PWA works

- **Manifest** is generated by `vite-plugin-pwa` from `vite.config.ts`
  (`registerType: 'prompt'`, `injectRegister: null`). Name, short name, standalone
  display, portrait orientation, theme/background colour `#ffffff` and three icons:
  `pwa-192x192.png` (`any`), `pwa-512x512.png` (`any`), `pwa-maskable-512x512.png`
  (`maskable`, glyph kept inside the safe zone). Icons are generated from the same
  letter-M mark as `favicon.svg`; regenerate PNGs with `rsvg-convert` if the brand mark
  changes.
- **Service worker** (`dist/sw.js`, Workbox `generateSW`) precaches everything matched by
  `**/*.{html,js,css,svg,png,webmanifest}` (the app shell, CSS, JS, icons and manifest) and
  uses `navigateFallback: '/index.html'` with `/api/` excluded, so any in-app URL opens
  from cache when offline. `cleanupOutdatedCaches` and `clientsClaim` are on.
  `skipWaiting` is deliberately **not** set: a newly downloaded worker waits until the app
  asks it to activate (see Updates below). `/api/` is never cached by the service worker
  and is excluded from the navigation fallback — sync requests always go to the network.
- **Registration** happens once after React mounts (`src/lib/pwaRegister.ts` calling
  `registerSW({ immediate: true })` from `virtual:pwa-register`; types come from
  `vite-plugin-pwa/client` in `src/vite-env.d.ts`). The virtual module only exists in Vite
  builds/dev, so the pure helpers (`pwa.ts`, `install.ts`) are kept separate and unit-tested.
- **Updates:** in prompt mode a new worker installs and waits. `onNeedRefresh` fires, and
  the app calls `updateServiceWorker(true)` once no dialog is open and no input, textarea or
  select is focused (`isBusyForUpdate`) — first attempt 4 s after the callback, then every
  1.5 s while busy. The worker activates and the page reloads only at that quiet moment, so
  an update never wipes text being typed in the measurement form (the draft is saved to
  IndexedDB anyway). The next launch — even offline — is on the new version. Tests
  verified the waiting state and activation path; the visual reload on a physical iPhone
  is still worth a quick check.
- **Storage persistence:** `navigator.storage.persist()` is requested once at startup and
  the result of `navigator.storage.persisted()` is shown on the Install page. iOS Safari
  does not expose the Storage API the same way; installed home-screen apps are treated as
  persistent by the operating system. Both calls are wrapped in try/catch — failures never
  block the app.
- **iOS meta tags** in `index.html`: `viewport-fit=cover`, `mobile-web-app-capable`,
  `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` ("MG Fit Book"),
  `apple-mobile-web-app-status-bar-style` (`default`, so the status bar follows the light
  page background), `<link rel="apple-touch-icon" href="/apple-touch-icon.png">` (180×180,
  full-bleed so iOS applies its own mask) and `<meta name="theme-color">`. `theme.ts` still
  updates `theme-color` from `--mg-bg` at runtime, so the browser bar matches the chosen
  light/dark theme.
- **Install help:** `Settings → Install on your phone` (`features/install/InstallPage.tsx`)
  shows iPhone (Safari) steps — Share → Add to Home Screen → Add — or Android (Chrome)
  steps depending on the user agent (`lib/install.ts`), offers the Chromium install prompt
  when the browser provides it, and reports the storage-protection status. When already
  launched from the home screen (`display-mode: standalone` or iOS `navigator.standalone`)
  it says so instead.
- **Dependency note:** `vite-plugin-pwa` 1.3.0 pulls `workbox-build` 7.4.1, whose
  transitive `glob`/`minimatch` versions had moderate npm audit advisories. `package.json`
  pins patched majors via `overrides` (`glob ^15.0.17`, `minimatch ^11.0.28`);
  `npm audit` is clean. Check the override again when upgrading the plugin.
- **Verification:** the production build was tested in headless Chromium at 375×812 with an
  iPhone user agent: manifest and icons fetched, service worker activated, all precache
  entries present, data created online, then the network set to offline — full reload on
  the customer page, in-app navigation to routes never visited online, hard reload on a
  deep route, back navigation, saving measurements and draft restore all worked, with no
  console errors. Not yet exercised on a physical iPhone or Safari.

## Notes for React / TypeScript / Dexie newcomers

- **Components and hooks.** Each screen is a function that returns JSX. `useState` holds
  values that change (form fields, dialogs); `useEffect` runs side effects such as loading
  initial data or showing a native `<dialog>`. Everything is typed, and
  `npm run typecheck` (also part of `npm run build`) catches mistakes.
- **Live reads with Dexie.** `useLiveQuery(() => listCustomers(), [])` runs an IndexedDB
  query and re-runs it automatically when the underlying tables change. That is why
  saving a field or importing a backup updates lists without manual refreshes. The
  measurement form deliberately loads once with `useEffect` instead, so draft writes
  cannot reset what is being typed.
- **Why client UUIDs?** Records must be creatable offline and uploaded later without
  asking the server for an ID. IDs are therefore made on the device; the server upserts by
  this ID. The `getRandomValues` fallback exists for plain-HTTP LAN testing on iPhone.
- **How the app reacts to sync state.** `useSyncStatus()` combines live Dexie queries
  (`useLiveQuery` over `outbox` and `sync_meta`) with tiny `useSyncExternalStore` booleans
  for "online" and "syncing". No polling is used: IndexedDB writes from the engine wake the
  UI and browser `online`/`offline`/`visibilitychange` events drive the triggers.
- **Why raw strings in drafts?** Converting to numbers too early would lose unfinished
  input like `"15."`. Parsing happens only on save.
- **Tailwind v4 tokens.** `styles/index.css` imports Tailwind and maps each `--mg-*`
  variable to a Tailwind colour with `@theme inline`, which is why utilities like
  `bg-surface` follow theme switches at runtime without rebuilding CSS.
- **Custom utilities.** `pt-safe`, `pb-safe`, `pb-safe-bar` and `pb-safe-content` add
  `env(safe-area-inset-*)` padding for the notch and home indicator; the sticky header
  and bottom action bars use them.
- **Routing.** `react-router` renders each screen on its own URL (browser back/forward
  work). `ScrollToTop` resets scroll on navigation. When deploying to a static host,
  configure a fallback of unknown paths to `index.html`; offline, the service worker's
  `navigateFallback` already does the same.
- **Native dialog.** `ConfirmDialog` uses the browser's `<dialog>` element for focus
  trapping, backdrop and Escape handling instead of a custom modal.
- **Testing.** Vitest runs in Node against `fake-indexeddb`, so the real Dexie code is
  exercised without a browser. Tests cover the fixed seed fields, customer/field/measurement
  repositories, drafts, pre-fill rules, backup validation, merge/replace, phone/search,
  number parsing, dates, theme resolution, install-platform detection, the outbox, and the
  sync engine with a scripted fake server (initial upload, push failures, 401, pull paging,
  newest-wins merge, soft-delete pull, last-page cursor, `VITE_API_BASE_URL`). The Django
  suite covers auth and login throttling, push/pull, timestamp validation, seed fields,
  management commands, SPA serving with `DEBUG=0`, production settings (HTTPS
  redirect, secure cookies, HSTS), Neon `DATABASE_URL`/`PGSSLMODE` handling, Render host
  auto-trust, and the `render.yaml`/`build.sh` deployment files. UI, PWA and sync behaviour
  were additionally verified in headless Chromium at 375 px wide.

## Manual test checklist (Phase 2)

Run these against the **production build** (`npm run build && npm run preview`) over
HTTPS or localhost — the dev server does not register a service worker.

1. **Install on desktop/Android:** open the preview URL in Chrome. The address bar shows
   an install icon / "Install" option; Settings → Install on your phone explains the
   browser prompt.
2. **First load caches the app:** open DevTools → Application → Service Workers (activated
   and controlling) and Cache Storage (`workbox-precache-…` contains `index.html`, the CSS/JS
   bundles, `manifest.webmanifest` and the icons).
3. **Offline launch:** add a customer and a measurement set, then DevTools → Network →
   Offline (or Airplane Mode on a phone). Reload — the customer page loads from cache with
   its measurements. Navigate to Settings → Install, hard-reload on `/settings/backup`,
   press Back — all still work. Add another set or edit a draft offline — it saves and
   survives a reload.
4. **iPhone install:** open the HTTPS URL in Safari → Share → Add to Home Screen → Add.
   The lilac M icon appears on the home screen and the app opens without browser bars,
   using the `default` status-bar style. It shows the "installed" notice on the Install page.
5. **Theme:** while installed, switch Dark in Settings; the browser/status bar colour
   follows (`#16121c` in dark, `#ffffff` in light).
6. **Update flow (optional):** change any visible text, rebuild (`npm run build`), refresh
   online while the tab is open; after the update check the new text appears once you are
   not typing in an input.

The Phase 1 checklist below still applies unchanged.

## Manual test checklist (Phase 3)

Start Postgres, the Django server and the frontend (`npm run dev`), and make sure you ran
`manage.py migrate` and `manage.py create_designer`.

1. **Offline-first still works:** add/edit a customer before signing in. Everything saves
   locally; Settings → Sync shows "Sign in to sync".
2. **Sign in:** Settings → Sync → enter the designer username and password. After sign-in
   the first sync uploads the data already on the phone. The card shows "Last synced just
   now", "Pending changes 0" and Online. In Django admin the customer appears with the
   same UUID as on the phone.
3. **No duplicates:** press **Sync now** again — nothing new is created on the server
   (counts stay the same).
4. **Second device:** open the app in a fresh browser profile (or private window), sign in
   with the same account. Customers, fields and measurement sets from the server appear.
5. **Offline edits:** set DevTools → Network → Offline (or turn on Airplane Mode on the
   phone) and add a measurement set. Settings → Sync shows "Offline" and "Pending changes 1".
   Go back online (the `online` event or **Sync now**) — pending drops to 0 and last-synced
   updates. On the other device press **Sync now** to pull it.
6. **Conflicts:** offline on device A rename customer X to "A", offline on device B rename
   the same customer to "B". Bring both online and sync. Both devices end up with whichever
   edit has the latest `updated_at` on the client clock.
7. **Soft deletes:** delete a customer on one device and sync the other — it disappears from
   the list there too, while its measurement sets stay locally and in the backup.
8. **Expired session:** delete the token in Django admin (or sign out on the server) and
   press **Sync now** — you are asked to sign in again; local data is untouched.
9. **Sign out:** Settings → Sync → Sign out. Data stays usable offline; signing in again
   resumes syncing without re-uploading everything.

## Manual test checklist (Phase 1)

1. **Theme:** open Settings. Pick Dark → app turns dark immediately and the browser bar
   colour follows; reload → still dark. Pick System and change the phone's appearance →
   app follows. Pick Light. Clear storage / use a fresh tab → defaults to System.
2. **Fields:** Settings → Measurement fields. Switch Female/Male. Add a field, try a
   duplicate name (error), rename, move up/down, delete one and read the confirmation.
3. **Customers:** add a customer. Add a second using the first one's phone written as
   `+234…` → duplicate warning appears, saving still works. Search by partial name and by
   phone digits.
4. **Measurements:** open a customer → Take measurements. Fill some fields (leave others
   blank), try `15.` then Save → validation message. Reload the page mid-entry → draft
   is restored with raw text, unit, date and notes. Fix and Save → new set appears as
   Latest measurements. Take another set → fields are pre-filled, switching unit does not
   convert numbers, and the first set moves to History (expand it).
5. **Deleted field:** delete `waist` in Settings → Fields. Existing sets still show
   "waist" and its values; a new measurement form no longer has it.
6. **Gender change:** edit a customer with measurements, switch gender → warning shown;
   existing sets remain and new forms use the new gender's fields.
7. **Backup:** Settings → Backup & restore → Export backup → JSON file downloads. Add a
   temporary customer, then import the file with Merge (temporary customer stays; existing
   records kept as identical) and again with Replace (temporary customer disappears).
   Try importing a non-JSON or unrelated JSON file → clear error, no changes.
8. **Delete:** edit a customer → Delete customer → confirm. They leave the list.

## Not built yet

Staff accounts, orders, payments, photos and customer-facing pages are out of scope for now.
Sign-up and password reset are not exposed in the app: the designer account is created with
`manage.py create_designer`.
