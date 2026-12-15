# Cognify

Cognify is an adaptive technical skill evaluation and AI learning roadmap platform built with **Node.js**, **Express.js**, **MySQL / TiDB Cloud**, **HTML/CSS/JavaScript**, and the **Google Gemini API**.

---

## Local Development

### Prerequisites
- Node.js `>= 18.0.0` (LTS recommended)
- Local MySQL 8.x server with a database named `learnmate` (or another name configured via `DB_NAME`)

### Setup
1. Copy `.env.example` to `.env` and fill in your local database and Gemini credentials:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Open `http://localhost:3000`.

During startup, `initDatabase()` in [db.js](./db.js) verifies connectivity, creates any missing tables/columns/indexes safely, and seeds any missing baseline skill questions.

---

## Database Schema & Migration (`learnmate` -> TiDB Cloud Starter)

Schema files are located in [`database/`](./database/):
- [`database/schema.sql`](./database/schema.sql) — Full non-destructive schema (`users`, `questions`, `assessments`, `assessment_responses`) using `utf8mb4_unicode_ci` for compatibility with both MySQL 8.0 and TiDB Cloud Starter.
- [`database/migrate_existing.sql`](./database/migrate_existing.sql) — Safe alignment notes for existing databases.

### Migrating Local `learnmate` Data Safely
1. **Create a local backup** (read-only export; does not modify local `learnmate`):
   ```bash
   mysqldump -u root -p --single-transaction --routines --triggers --set-gtid-purged=OFF --no-tablespaces learnmate > learnmate_backup.sql
   ```
2. **Convert MySQL 8.0 collation for TiDB compatibility**:
   Local MySQL 8.0 dumps contain `utf8mb4_0900_ai_ci`, which TiDB does not support. Replace it with `utf8mb4_unicode_ci` before importing (in PowerShell):
   ```powershell
   (Get-Content .\learnmate_backup.sql -Raw) -replace 'utf8mb4_0900_ai_ci','utf8mb4_unicode_ci' | Set-Content .\learnmate_tidb_import.sql -Encoding UTF8
   ```
   *(Do not commit `learnmate_backup.sql` or `learnmate_tidb_import.sql` — both are excluded by `.gitignore`.)*
3. **Import into TiDB Cloud Starter** (or let `schema.sql` + `initDatabase()` initialize an empty database):
   ```bash
   mysql --ssl-mode=VERIFY_IDENTITY -h <TIDB_HOST> -P 4000 -u <TIDB_USER> -p <TIDB_DB_NAME> < database/schema.sql
   mysql --ssl-mode=VERIFY_IDENTITY -h <TIDB_HOST> -P 4000 -u <TIDB_USER> -p <TIDB_DB_NAME> < learnmate_tidb_import.sql
   ```

---

## Cloud Database Setup (TiDB Cloud Starter — Free Tier)

1. Sign in to [TiDB Cloud](https://tidbcloud.com/) and create a **TiDB Cloud Starter** cluster (free tier).
2. Create a database (for example, `cognify`).
3. Create/generate a SQL user password in the cluster **Connect** dialog and allow access from Render (or `0.0.0.0/0` with TLS required, as TiDB Cloud Starter enforces TLS + password auth).
4. Copy the connection parameters from the **Node.js (mysql2)** / **Standard** tab:
   - `DB_HOST`: e.g. `gateway01.<region>.prod.aws.tidbcloud.com`
   - `DB_PORT`: `4000`
   - `DB_USER`: e.g. `<prefix>.root`
   - `DB_PASSWORD`: your generated cluster password
   - `DB_NAME`: `cognify` (or your chosen database name)
   - `DB_SSL`: `true`
   - `DB_SSL_REJECT_UNAUTHORIZED`: `true`

---

## Deploying to Render (Free Web Service)

1. Push your `Projects` repository root to `https://github.com/radha777pandey-blip/cognify`.
2. In the [Render Dashboard](https://dashboard.render.com/), choose **New + -> Web Service** (or **Blueprint** using [`render.yaml`](./render.yaml)).
3. Connect the `radha777pandey-blip/cognify` repository and configure:
   - **Runtime**: `Node`
   - **Plan**: `Free`
   - **Build Command**: `npm ci`
   - **Start Command**: `npm start`
   - **Health Check Path**: `/api/health`
4. Configure the environment variables below in Render's **Environment** tab.
5. Deploy and verify `GET https://<your-service>.onrender.com/api/health` returns `200 OK` with `"database": "connected"`.

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | Render sets automatically | `3000` | HTTP port bound by Express (`0.0.0.0`) |
| `NODE_ENV` | Recommended (`production`) | `development` | Enables production cookie `Secure` flag and strict session secret handling |
| `TRUST_PROXY` | Recommended (`true`) | `true` | Trusts Render's TLS reverse proxy for `req.secure` and rate-limit IP detection |
| `DB_HOST` | Yes (unless `DATABASE_URL`) | `localhost` | MySQL / TiDB hostname |
| `DB_PORT` | Yes for TiDB (`4000`) | `3306` | Database port (`4000` for TiDB Cloud Starter) |
| `DB_USER` | Yes (unless `DATABASE_URL`) | `root` | Database username |
| `DB_PASSWORD` | Yes (unless `DATABASE_URL`) | `""` | Database password |
| `DB_NAME` | Yes | `learnmate` | Target database name |
| `DB_SSL` | Yes (`true` for TiDB) | auto for `*.tidbcloud.com` | Enables TLS connection to the database |
| `DB_SSL_REJECT_UNAUTHORIZED` | Optional | `true` | Verifies database TLS certificate chain |
| `DB_SSL_CA` | Optional | unset | Custom CA certificate path or PEM string if required by another provider |
| `DB_POOL_LIMIT` | Optional | `10` | Maximum pooled connections |
| `DB_CONNECT_TIMEOUT_MS` | Optional | `10000` | MySQL/TiDB TCP/TLS connect timeout in ms |
| `DATABASE_URL` | Optional | unset | Full `mysql://` URI (overrides individual `DB_*` host/port/user/pass/name) |
| `GEMINI_API_KEY` | Recommended | unset | Google Gemini API key; if absent or rate-limited, local curated banks & roadmaps run automatically |
| `GEMINI_MODEL` | Optional | `gemini-flash-latest` | Gemini model identifier |
| `GEMINI_TIMEOUT_MS` | Optional | `6500` | Per-request Gemini HTTP timeout in ms |
| `SESSION_SECRET` | Yes in production | auto-generated | 32+ char random secret used to sign `cognify_session` tokens |
| `CORS_ORIGIN` | Optional | unset | Comma-separated allowed cross-origin URLs (leave blank if frontend is served from the same Render URL) |
| `COOKIE_SECURE` | Optional | auto (`req.secure` / prod) | Override `Secure` attribute on session cookies (`true`/`false`) |

---

## Verification & Checks

Run syntax checks:
```bash
npm run check
```

Run the end-to-end and password-reset test suites against a running local server:
```bash
node scratch/test_cognify_e2e.js
node scratch/test_forgot_password_and_theme.js
```
