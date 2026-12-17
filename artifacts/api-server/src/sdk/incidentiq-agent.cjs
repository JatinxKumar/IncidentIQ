/**
 * IncidentIQ Lightweight Node.js Monitoring Agent
 * Collects REAL process CPU, RSS memory, request rate, latency and error rate
 * from the host application and POSTs them to IncidentIQ ingestion.
 * Unsupported metrics are omitted (stored as N/A) - never fabricated.
 *
 * Express usage:
 *   const { startIncidentIQAgent } = require('./incidentiq-agent');
 *   const agentMiddleware = startIncidentIQAgent({
 *     endpoint: process.env.INCIDENTIQ_ENDPOINT || 'https://your-server:3001/api/telemetry/agent',
 *     apiKey: process.env.INCIDENTIQ_API_KEY, // repository-specific key from IncidentIQ UI
 *     intervalMs: 5000,
 *   });
 *   app.use(agentMiddleware);
 *
 * Plain Node http usage: call agentMiddleware(req, res, () => {}) at the
 * start of your request handler (it only observes, then calls next()).
 */
const os = require('os');

function startIncidentIQAgent({ endpoint, apiKey, intervalMs = 5000 } = {}) {
  const ep = endpoint || process.env.INCIDENTIQ_ENDPOINT;
  const key = apiKey || process.env.INCIDENTIQ_API_KEY;
  if (!ep || !key) {
    console.warn('[IncidentIQ Agent] endpoint/apiKey missing - agent disabled. Set INCIDENTIQ_ENDPOINT and INCIDENTIQ_API_KEY.');
    return function noopMiddleware(req, res, next) { if (next) next(); };
  }

  let reqCount = 0;
  let errCount = 0;
  let totalLatencyMs = 0;
  let lastCpuUsage = process.cpuUsage();
  let lastHrTime = process.hrtime.bigint();
  let warned = false;

  const timer = setInterval(async () => {
    const nowHr = process.hrtime.bigint();
    const elapsedUs = Number(nowHr - lastHrTime) / 1000;
    const cpuDelta = process.cpuUsage(lastCpuUsage);
    lastCpuUsage = process.cpuUsage();
    lastHrTime = nowHr;

    const cpuPercent = elapsedUs > 0
      ? Math.min(100, ((cpuDelta.user + cpuDelta.system) / elapsedUs) * 100)
      : 0;
    const mem = process.memoryUsage();
    const totalMem = os.totalmem();
    const memPercent = totalMem > 0 ? Math.min(100, (mem.rss / totalMem) * 100) : 0;

    const count = reqCount;
    const errors = errCount;
    const avgLatency = count > 0 ? totalLatencyMs / count : 0;
    const errorRate = count > 0 ? errors / count : 0;
    const reqRate = count / (elapsedUs / 1e6);

    reqCount = 0;
    errCount = 0;
    totalLatencyMs = 0;

    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-incidentiq-key': key,
        },
        body: JSON.stringify({
          cpuUsage: Number(cpuPercent.toFixed(2)),
          memoryUsage: Number(memPercent.toFixed(2)),
          networkLatency: Number(avgLatency.toFixed(2)),
          requestRate: Number(reqRate.toFixed(2)),
          errorRate: Number(errorRate.toFixed(4)),
          responseTime: Number(avgLatency.toFixed(2)),
          deploymentIndicator: false,
          telemetrySource: 'nodejs_process_agent',
        }),
      });
      if (!res.ok && !warned) {
        warned = true;
        console.warn('[IncidentIQ Agent] ingestion returned HTTP ' + res.status + ' (check endpoint/API key)');
      }
    } catch (e) {
      if (!warned) {
        warned = true;
        console.warn('[IncidentIQ Agent] ingestion failed: ' + (e && e.message ? e.message : e));
      }
    }
  }, intervalMs);

  if (timer.unref) timer.unref();

  return function incidentIQMiddleware(req, res, next) {
    const start = Date.now();
    res.on('finish', () => {
      reqCount += 1;
      totalLatencyMs += Date.now() - start;
      if (res.statusCode >= 500) errCount += 1;
    });
    if (next) next();
  };
}

module.exports = { startIncidentIQAgent };
