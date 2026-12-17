import { detectTelemetry } from './telemetryDetection.js';
import { db } from '@workspace/db';
import { repositoriesTable, telemetryTable } from '@workspace/db/schema';
import { eq } from 'drizzle-orm';
import { publishTelemetry } from './telemetryStreamService.js';

let isPolling = false;
let workerTimer: NodeJS.Timeout | null = null;

/**
 * Validate target URL for uptime monitoring with SSRF protections.
 * Blocks cloud metadata endpoints and non-HTTP(S) schemes.
 */
export function validateMonitorUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are supported for monitoring');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host === '0.0.0.0'
  ) {
    throw new Error('Target host is blocked by SSRF policy');
  }
  return parsed;
}

/**
 * Perform a single real HTTP uptime check against a repository's deployed URL,
 * persist telemetry, and trigger ML prediction + incident creation if anomalous.
 */
export async function checkRepositoryUptime(repo: {
  id: string;
  name: string;
  userId: string;
  vercelDeploymentUrl: string | null;
}) {
  if (!repo.vercelDeploymentUrl) return null;

  let targetUrl: URL;
  try {
    targetUrl = validateMonitorUrl(repo.vercelDeploymentUrl);
  } catch (err) {
    console.warn(`Skipping invalid monitor URL for repo ${repo.id}:`, err instanceof Error ? err.message : err);
    return null;
  }

  const start = Date.now();
  let httpStatus = 0;
  let errorRate = 0;
  let serviceAvailability = 100;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(targetUrl.toString(), {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(timeout);
    httpStatus = res.status;
    if (httpStatus >= 500) {
      errorRate = 1;
      serviceAvailability = 0;
    } else if (httpStatus >= 400) {
      errorRate = 0.5;
      serviceAvailability = 50;
    }
  } catch {
    httpStatus = 503;
    errorRate = 1;
    serviceAvailability = 0;
  }

  const responseTime = Math.max(1, Date.now() - start);

  // Persist real uptime telemetry. CPU/memory/request-rate are genuinely
  // unavailable for an external HTTP-only check of a static site, so they
  // are stored as NULL (displayed as N/A) and never fabricated as 0.
  const [telemetry] = await db
    .insert(telemetryTable)
    .values({
      repositoryId: repo.id,
      cpuUsage: null,
      memoryUsage: null,
      diskUsage: null,
      networkLatency: responseTime.toFixed(2),
      requestRate: null,
      errorRate: errorRate.toFixed(4),
      responseTime: responseTime.toFixed(2),
      httpStatus,
      serviceAvailability: serviceAvailability.toFixed(2),
      dbConnections: null,
      queryLatency: null,
      cacheHitRatio: null,
      restartCount: null,
      deploymentIndicator: false,
      telemetrySource: 'uptime_monitor',
    })
    .returning();

  publishTelemetry(telemetry);

  await db
    .update(repositoriesTable)
    .set({ lastScan: new Date() })
    .where(eq(repositoriesTable.id, repo.id));

  await detectTelemetry(telemetry, repo.userId);

  return { telemetry, httpStatus, responseTime, serviceAvailability };
}

/**
 * Start background uptime polling worker (every 30 seconds).
 * Prevents overlapping runs via `isPolling` lock.
 */
export function startUptimeWorker(intervalMs = 30_000) {
  if (workerTimer) return;
  workerTimer = setInterval(async () => {
    if (isPolling) return;
    isPolling = true;
    try {
      const repos = await db
        .select({
          id: repositoriesTable.id,
          name: repositoriesTable.name,
          userId: repositoriesTable.userId,
          vercelDeploymentUrl: repositoriesTable.vercelDeploymentUrl,
        })
        .from(repositoriesTable)
        .where(eq(repositoriesTable.monitoringEnabled, true));

      for (const repo of repos) {
        if (repo.vercelDeploymentUrl) {
          await checkRepositoryUptime(repo);
        }
      }
    } catch (err) {
      console.error('Uptime worker error:', err);
    } finally {
      isPolling = false;
    }
  }, intervalMs);
}
