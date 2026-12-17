/**
 * IncidentIQ Demo Target Application (isolated local app, port 4999)
 * - Realistic user website at /
 * - Workload control panel at /control (Start/Stop/Recovery, bounded intensity)
 * - Instrumented with the IncidentIQ Agent SDK: real CPU/RAM/request-rate/
 *   latency/error telemetry is POSTed to IncidentIQ every AGENT_INTERVAL_MS.
 * - Workload is generated server-side against this app's own /api/work
 *   endpoint only (127.0.0.1), with concurrency caps and a 90s safety timeout.
 *   It never touches any external/public service.
 */
const http = require('http');
const path = require('path');
const { startIncidentIQAgent } = require(path.join(__dirname, '..', 'artifacts', 'api-server', 'src', 'sdk', 'incidentiq-agent.cjs'));

const PORT = 4999;
// Optional local configuration for subsequent demo launches. Shell values win.
const demoEnv = path.join(__dirname, '.env.demo.local');
if (require('fs').existsSync(demoEnv)) process.loadEnvFile(demoEnv);
const AGENT_INTERVAL_MS = Number(process.env.AGENT_INTERVAL_MS || 5000);
const MAX_WORKLOAD_MS = 90000;

const agentMiddleware = startIncidentIQAgent({
  endpoint: process.env.INCIDENTIQ_ENDPOINT || 'http://127.0.0.1:3001/api/telemetry/agent',
  apiKey: process.env.INCIDENTIQ_API_KEY || '',
  intervalMs: AGENT_INTERVAL_MS,
});

let mode = 'normal';
const workload = { running: false, intensity: 'medium', startedAt: null, generated: 0, timer: null };

const INTENSITY = {
  low:    { concurrency: 2,  cpuMs: 20,  delayMs: 50,  errorRate: 0 },
  medium: { concurrency: 5,  cpuMs: 80,  delayMs: 200, errorRate: 0.2 },
  high:   { concurrency: 10, cpuMs: 200, delayMs: 500, errorRate: 0.5 },
};

function burnCpu(ms) {
  const end = Date.now() + ms;
  let x = 0;
  while (Date.now() < end) { x += Math.sqrt(x + 1); }
  return x;
}

function stopWorkload(reason) {
  workload.running = false;
  if (workload.timer) { clearTimeout(workload.timer); workload.timer = null; }
  console.log('Workload stopped (' + reason + '), generated=' + workload.generated);
}

async function workerLoop() {
  while (workload.running) {
    try {
      await fetch('http://127.0.0.1:' + PORT + '/api/work');
      workload.generated += 1;
    } catch (e) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

function startWorkload(intensity) {
  const cfg = INTENSITY[intensity] || INTENSITY.medium;
  workload.intensity = intensity;
  workload.running = true;
  workload.startedAt = new Date().toISOString();
  workload.generated = 0;
  if (workload.timer) clearTimeout(workload.timer);
  workload.timer = setTimeout(() => stopWorkload('safety timeout 90s'), MAX_WORKLOAD_MS);
  for (let i = 0; i < cfg.concurrency; i++) { workerLoop(); }
  console.log('Workload started intensity=' + intensity + ' concurrency=' + cfg.concurrency);
}

const PRODUCTS = [
  { id: 1, name: 'Aurora Wireless Headphones', price: 129, category: 'Audio' },
  { id: 2, name: 'Nebula Mechanical Keyboard', price: 89, category: 'Computing' },
  { id: 3, name: 'Pulse Fitness Tracker', price: 59, category: 'Wearables' },
  { id: 4, name: 'Halo Smart Lamp', price: 45, category: 'Smart Home' },
  { id: 5, name: 'Vertex USB-C Hub', price: 39, category: 'Computing' },
  { id: 6, name: 'Echo Portable Speaker', price: 79, category: 'Audio' },
];

const siteHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ShopSphere - Demo Store</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 0; background: #f6f7fb; color: #111827; }
  header { background: #111827; color: #fff; padding: 18px 32px; display: flex; justify-content: space-between; align-items: center; }
  header h1 { margin: 0; font-size: 20px; }
  header a { color: #93c5fd; text-decoration: none; font-size: 13px; }
  .hero { padding: 36px 32px; background: linear-gradient(120deg, #1d4ed8, #7c3aed); color: #fff; }
  .hero h2 { margin: 0 0 8px; font-size: 28px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px; padding: 24px 32px; }
  .card { background: #fff; border-radius: 12px; padding: 18px; box-shadow: 0 2px 10px rgba(0,0,0,0.06); }
  .card h3 { margin: 0 0 6px; font-size: 15px; }
  .price { color: #1d4ed8; font-weight: 700; }
  .cat { color: #6b7280; font-size: 12px; }
  #status { padding: 0 32px 20px; font-size: 13px; color: #374151; }
</style>
</head>
<body>
<header><h1>ShopSphere</h1><a href="/control">Workload Control Panel</a></header>
<div class="hero"><h2>Winter Sale - up to 40% off</h2><p>Quality tech products, delivered fast.</p></div>
<div class="grid" id="grid">Loading products...</div>
<div id="status"></div>
<script>
  async function load() {
    const t0 = Date.now();
    try {
      const res = await fetch('/api/products');
      const data = await res.json();
      const ms = Date.now() - t0;
      document.getElementById('grid').innerHTML = data.products.map(function(p) {
        return '<div class="card"><h3>' + p.name + '</h3><div class="cat">' + p.category + '</div><div class="price">$' + p.price + '</div></div>';
      }).join('');
      document.getElementById('status').textContent = 'Products loaded in ' + ms + 'ms (HTTP ' + res.status + ')';
    } catch (e) {
      document.getElementById('status').textContent = 'Failed to load products: ' + e.message;
    }
  }
  load();
  setInterval(load, 5000);
</script>
</body>
</html>`;

const controlHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>IncidentIQ Workload Control Panel</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0a0e1a; color: #e5e7eb; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; }
  .card { background: #111827; border: 1px solid #1f2937; border-radius: 12px; padding: 28px; width: 420px; box-shadow: 0 20px 40px rgba(0,0,0,0.4); }
  h1 { font-size: 18px; margin: 0 0 8px; color: #fff; }
  p { font-size: 13px; color: #9ca3af; margin: 0 0 16px; }
  .status { padding: 10px 12px; border-radius: 8px; font-size: 13px; font-weight: 600; margin-bottom: 16px; background: #1f2937; }
  .btn { width: 100%; padding: 11px; border: none; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; margin-bottom: 10px; }
  .start { background: #ef4444; color: #fff; }
  .stop { background: #f59e0b; color: #451a03; }
  .recovery { background: #10b981; color: #052e16; }
  select { width: 100%; padding: 10px; border-radius: 8px; margin-bottom: 12px; background: #1f2937; color: #fff; border: 1px solid #374151; }
  a { color: #93c5fd; font-size: 13px; }
</style>
</head>
<body>
<div class="card">
  <h1>IncidentIQ Workload Control</h1>
  <p>Bounded local workload against this demo app only (127.0.0.1). Auto-stops after 90 seconds. Watch live graphs on the IncidentIQ Dashboard.</p>
  <div id="status" class="status">Loading status...</div>
  <label for="intensity" style="font-size:13px;color:#9ca3af;">Intensity</label>
  <select id="intensity">
    <option value="low">Low (2 concurrent, mild)</option>
    <option value="medium" selected>Medium (5 concurrent, noticeable)</option>
    <option value="high">High (10 concurrent, strong degradation)</option>
  </select>
  <button class="btn start" onclick="startWorkload()">Start Workload</button>
  <button class="btn stop" onclick="stopWorkload()">Stop Workload</button>
  <button class="btn recovery" onclick="recover()">Recovery (restore normal)</button>
  <p><a href="/">Open demo website</a> | <a href="http://localhost:5173/dashboard" target="_blank">IncidentIQ Dashboard</a></p>
</div>
<script>
  async function refresh() {
    try {
      const res = await fetch('/workload/status');
      const d = await res.json();
      document.getElementById('status').textContent = d.running
        ? 'WORKLOAD RUNNING (' + d.intensity + ') - generated ' + d.generated + ' requests since ' + d.startedAt
        : 'Idle - workload stopped. Generated ' + d.generated + ' requests in last run.';
    } catch (e) {
      document.getElementById('status').textContent = 'Status unavailable: ' + e.message;
    }
  }
  async function startWorkload() {
    const intensity = document.getElementById('intensity').value;
    await fetch('/workload/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intensity: intensity }) });
    refresh();
  }
  async function stopWorkload() {
    await fetch('/workload/stop', { method: 'POST' });
    refresh();
  }
  async function recover() {
    await fetch('/workload/stop', { method: 'POST' });
    await fetch('/mode?state=normal', { method: 'POST' });
    refresh();
  }
  refresh();
  setInterval(refresh, 2000);
</script>
</body>
</html>`;

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { resolve({}); }
    });
  });
}

const server = http.createServer((req, res) => {
  agentMiddleware(req, res, () => {});
  const url = new URL(req.url, 'http://127.0.0.1:' + PORT);

  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(siteHtml);
    return;
  }

  if (url.pathname === '/control') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(controlHtml);
    return;
  }

  if (url.pathname === '/api/products') {
    const delay = workload.running ? 300 : 20;
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ products: PRODUCTS, mode: mode, workloadRunning: workload.running }));
    }, delay);
    return;
  }

  if (url.pathname === '/api/work') {
    const cfg = INTENSITY[workload.intensity] || INTENSITY.medium;
    const active = workload.running || mode === 'anomaly';
    if (!active) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', idle: true }));
      return;
    }
    burnCpu(cfg.cpuMs);
    setTimeout(() => {
      const fail = mode === 'anomaly' ? true : Math.random() < cfg.errorRate;
      if (fail) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', error: 'simulated overload failure' }));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
      }
    }, cfg.delayMs);
    return;
  }

  if (url.pathname === '/workload/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ running: workload.running, intensity: workload.intensity, startedAt: workload.startedAt, generated: workload.generated, mode: mode }));
    return;
  }

  if (url.pathname === '/workload/start' && req.method === 'POST') {
    readBody(req).then((body) => {
      const intensity = ['low', 'medium', 'high'].includes(body.intensity) ? body.intensity : 'medium';
      startWorkload(intensity);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ running: true, intensity: intensity }));
    });
    return;
  }

  if (url.pathname === '/workload/stop' && req.method === 'POST') {
    stopWorkload('manual stop from control panel');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ running: false, generated: workload.generated }));
    return;
  }

  if (url.pathname === '/mode' && req.method === 'POST') {
    const state = url.searchParams.get('state');
    mode = state === 'anomaly' ? 'anomaly' : 'normal';
    if (mode === 'normal') stopWorkload('recovery mode');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ mode: mode }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('IncidentIQ Demo Target running at http://127.0.0.1:' + PORT + '/control');
  console.log('Agent interval=' + AGENT_INTERVAL_MS + 'ms keyConfigured=' + Boolean(process.env.INCIDENTIQ_API_KEY));
});
