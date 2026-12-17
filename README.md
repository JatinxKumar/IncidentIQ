# IncidentIQ Enterprise

IncidentIQ monitors a repository's application, records operational evidence in PostgreSQL and links each detected incident to a report. The bundled ShopSphere app provides a local workload for demonstrating failure and recovery without sending load to production.

## Architecture

```mermaid
flowchart LR
  GitHub[GitHub] --> API[Express API · 3001]
  Vercel[Vercel] --> API
  API -->|HTTP probe| Demo[ShopSphere · 4999]
  Demo -->|Node.js agent| API
  API -->|Persist samples| DB[(PostgreSQL)]
  API -->|15 features| RF[FastAPI Random Forest · 8002]
  RF -->|Prediction and confidence| API
  API --> Rules[Measured thresholds and ML]
  Rules -->|Incident, evidence and recovery| DB
  API -->|SSE and authenticated queries| Web[React dashboard · 5173]
  Web --> PDF[Print or save PDF]
```

| Component | Implementation |
| --- | --- |
| Dashboard | React, TypeScript, Vite, TanStack Query, Recharts |
| API | Node.js, Express, Drizzle ORM, PostgreSQL, JWT authentication |
| Integrations | GitHub repository discovery and webhooks, Vercel project linking and deployment monitoring, AES-256-GCM encrypted provider tokens |
| Monitoring | Node.js SDK, HTTP checks, server-sent events and polling |
| Inference | Python 3.12, FastAPI, scikit-learn, pandas, NumPy, SciPy and joblib |

## Local setup on Windows

Use Node.js 24, pnpm, Python 3.12 and PostgreSQL. Run PowerShell commands from the repository root. The commands below assume a **new checkout**. Preserve existing private configuration and keys on an installed system.

```powershell
pnpm.cmd install --frozen-lockfile
$ml = "artifacts/artifacts/ml_service"
python -m venv "$ml/.venv"
& "$ml/.venv/Scripts/python.exe" -m pip install -r "$ml/requirements.txt" pytest
Copy-Item artifacts/api-server/.env.example artifacts/api-server/.env
Copy-Item artifacts/web/.env.example artifacts/web/.env
Copy-Item "$ml/.env.example" "$ml/.env"
Copy-Item scripts/.env.demo.example scripts/.env.demo.local
```

### Configuration

- Set `DATABASE_URL` in the private API environment to your local PostgreSQL connection URL. Use a dedicated application database and role. The local ML launcher passes this URL to FastAPI without printing it.
- Use a distinct random 32-byte Base64 value for each of `ENCRYPTION_KEY`, `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`. On a fresh installation, generate each separately with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` in a private terminal. Store them in a secret manager. Changing the encryption key requires re-encrypting provider tokens and updating agent keys. Changing the JWT keys invalidates previous sessions.
- Set a private `SECRET_KEY` in the ML environment. Keep Python dependencies in the project virtual environment. The pinned SciPy version was used on Windows with application control enabled.
- Set GitHub and Vercel client IDs, secrets and callback URLs from the respective developer consoles. Configure a distinct webhook secret. The provider integrations are optional for the local demo. Configure only public values in Vite variables.
- Keep credentials, session files, local database dumps and generated agent keys out of Git. Use HTTPS for remote ingestion. Run the demo on a trusted local machine.

### Database

For a **new empty database** create the PostgreSQL database first. Then apply the current schema.

```powershell
$env:DATABASE_URL = node --env-file=artifacts/api-server/.env -e "process.stdout.write(process.env.DATABASE_URL)"
pnpm.cmd --filter @workspace/db push
Remove-Item Env:DATABASE_URL
```

For existing installations, back up the database and review `scripts/migrations/` against the installed schema. The November migrations cover integrations, webhook deliveries and Vercel. The December UUID migration requires a mapping for populated legacy integer repository IDs. Preserve those references before conversion. The December 16 SQL migration adds the threshold incident source, increases error-rate precision and converts local telemetry timestamps to timezone-aware timestamps. Set the database session timezone to the original recording timezone before converting older timestamps. Apply only outstanding migrations. Never force a schema push against a populated installation.

## Start the four services

Start PostgreSQL first. Use a separate PowerShell terminal for each service.

**1. ML service** — [Readiness](http://127.0.0.1:8002/ml/api/v1/health)

```powershell
./scripts/start-local-ml.ps1
```

**2. API** — port 3001

```powershell
pnpm.cmd --filter @workspace/api-server build
pnpm.cmd --filter @workspace/api-server start
```

**3. Dashboard** — [Open IncidentIQ](http://localhost:5173/dashboard)

```powershell
pnpm.cmd --filter @workspace/web dev --host 127.0.0.1 --port 5173
```

**4. ShopSphere** — [Store](http://127.0.0.1:4999) and [workload controls](http://127.0.0.1:4999/control)

Sign in and connect a repository you control. Select it in Live Telemetry. Copy its agent key into `INCIDENTIQ_API_KEY` in `scripts/.env.demo.local`. Reuse an existing valid key when available. Then run the app.

```powershell
node scripts/demo-target-app.cjs
```

## Demonstration

1. In Repositories, enable monitoring for `http://127.0.0.1:4999`. Select the same repository on the dashboard. Verify both agent and uptime timestamps advance.
2. Wait for normal readings. Open the control panel and start **High** workload. Requests stay on loopback and stop automatically after 90 seconds.
3. Follow CPU, memory, request rate, latency and errors. Inspect the active incident, detection evidence and report. Continued breaches should update the same incident.
4. Select **Recovery**. Each affected source must record two consecutive healthy readings. If the HTTP probe also breached, allow at least two probe intervals.
5. Open **Reports** and select the incident. Review the IST timeline, before/during/after measurements, suspected causes and recovery duration. Choose **Print / Save PDF** and select the browser's PDF destination. An active preview follows the same report through resolution.

## Detection and measurement limits

The Node.js SDK in `artifacts/api-server/src/sdk/incidentiq-agent.cjs` measures process CPU, process RSS as a share of host memory, completed requests per elapsed second, response time and server errors. It samples every five seconds by default. CPU is capped at 100%. HTTP probes run every 30 seconds and cannot measure remote process resources. The dashboard uses separate freshness windows of 15 and 65 seconds. The demo measures ShopSphere, even when attached to a repository with another name.

| Measured signal | Trigger |
| --- | --- |
| CPU or memory | ≥ 80% |
| Response time | ≥ 1,000 ms |
| Server error rate | ≥ 20% |
| HTTP status | ≥ 500 |

A Random Forest anomaly or a measured breach can open an incident. Thresholds still run when inference returns normal, fails or exceeds three seconds. PostgreSQL advisory locks serialize decisions for the same repository. Healthy uptime checks cannot clear an agent breach. A reported cause is a hypothesis until logs or traces confirm it. Health is a category derived from fresh telemetry and active incidents. Missing measurements and undefined percentage changes are marked N/A.

## ML workflow and evaluation

The training entry point is `artifacts/artifacts/ml_service/ml/models/train.py`. It generates synthetic data, cleans it, engineers features and creates a seeded 80/20 split stratified by incident type. Training selects 15 inputs and uses a class-balanced Random Forest. Inference orders inputs to match training. Unsupported metrics receive model-only defaults, including zero for absent resource measures and normal HTTP and availability defaults. Stored evidence keeps unsupported metrics null.

The serving path is `artifacts/artifacts/ml_service/artifacts/ml-service/ml/models/`. Its saved metrics file reports the following results. These are stored benchmark results, not a fresh production evaluation.

| Accuracy | Precision | Recall | F1 | Confusion matrix |
| --- | --- | --- | --- | --- |
| 1.000 | 1.000 | 1.000 | 1.000 | [[800, 0], [0, 800]] |

The bundled model uses the target name `label`. The training source uses `anomaly`. Both represent binary classes 0 and 1. The saved evaluation has 1,600 observations. The current generator configuration would produce a different split size. Separate datasets and comparison results live under `ml_evaluation/ml_evaluation/`. Keep the serving model distinct from experimental artifacts. Load only trusted joblib and pickle files.

Synthetic classes can be easier to separate than real traffic. In a local workload the model classified a 97.55% CPU, 50% error sample as normal. Confidence describes the predicted class, not the probability of a confirmed root cause. Use the recorded detection source when reviewing a report.

## Verification

The API tests require a separate database with the current schema whose name ends in `_test`. Supply its URL as `DATABASE_URL_TEST` in a private `artifacts/api-server/.env.test` or the shell. Never run integration tests against application data.

```powershell
pnpm.cmd run typecheck:libs
pnpm.cmd --filter @workspace/web typecheck
pnpm.cmd --filter @workspace/web build
pnpm.cmd --filter @workspace/api-server typecheck
pnpm.cmd --filter @workspace/api-server build
pnpm.cmd --filter @workspace/api-server test
Push-Location artifacts/artifacts/ml_service
./.venv/Scripts/python.exe -m pytest ml/tests -q
Pop-Location
```

The frontend has no standalone unit-test script. Verify its live workflow in a browser using the steps above. Liveness is available at `GET /ml/healthz`. Readiness checks PostgreSQL and model loading. Inference uses `POST /ml/api/v1/predict`.
