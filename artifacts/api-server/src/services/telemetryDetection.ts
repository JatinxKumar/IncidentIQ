import { db } from '@workspace/db';
import { telemetryTable, incidentsTable, reportsTable, repositoriesTable } from '@workspace/db/schema';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Request, Response } from 'express';

type Sample = typeof telemetryTable.$inferSelect;
type Prediction = { data: { prediction: number; confidence?: number; anomaly_status?: string } };
const mlState = new Map<string, { available: boolean; at: number }>();

function thresholds(t: Sample) {
  const breaches: string[] = [];
  if (Number(t.cpuUsage) >= 80) breaches.push('CPU ' + t.cpuUsage + '% >= 80%');
  if (Number(t.memoryUsage) >= 80) breaches.push('Memory ' + t.memoryUsage + '% >= 80%');
  if (Number(t.responseTime) >= 1000) breaches.push('Latency ' + t.responseTime + 'ms >= 1000ms');
  if (Number(t.errorRate) >= 0.2) breaches.push('Errors ' + (Number(t.errorRate)*100).toFixed(2) + '% >= 20%');
  if (Number(t.httpStatus) >= 500) breaches.push('HTTP ' + t.httpStatus + ' >= 500');
  return breaches;
}

function critical(t: Sample) {
  return Number(t.cpuUsage) >= 95 || Number(t.memoryUsage) >= 95 ||
    Number(t.errorRate) >= 0.2 || Number(t.httpStatus) >= 500;
}

async function predict(t: Sample): Promise<Prediction | null> {
  // Model-only defaults for unsupported features. Reports keep the measured nulls.
  try {
    const response = await fetch('http://127.0.0.1:8002/ml/api/v1/predict', {
      method: 'POST', signal: AbortSignal.timeout(3000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cpu_usage: Number(t.cpuUsage), memory_usage: Number(t.memoryUsage),
        disk_usage: Number(t.diskUsage), network_latency: Number(t.networkLatency),
        request_rate: Number(t.requestRate), error_rate: Number(t.errorRate),
        response_time: Number(t.responseTime), http_status: t.httpStatus ?? 200,
        service_availability: Number(t.serviceAvailability ?? 100),
        db_connections: Number(t.dbConnections), query_latency: Number(t.queryLatency),
        cache_hit_ratio: Number(t.cacheHitRatio), restart_count: t.restartCount ?? 0,
        deployment_indicator: Number(t.deploymentIndicator),
      }),
    });
    if (!response.ok) return null;
    const result = await response.json() as Prediction;
    return [0, 1].includes(result?.data?.prediction) ? result : null;
  } catch { return null; }
}

export async function detectTelemetry(t: Sample, userId: string) {
  const scope = userId + ':' + (t.repositoryId ?? t.telemetrySource);
  const source = t.telemetrySource;
  const thresholdBreaches = thresholds(t);
  return db.transaction(async tx => {
    // Serialize decisions across the agent and probe, including concurrent API workers.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${scope}, 0))`);
    const prediction = await predict(t);
    mlState.set(userId, { available: !!prediction, at: Date.now() });
    const ml = prediction?.data;
    const anomalous = ml?.prediction === 1 || thresholdBreaches.length > 0;
    const detectionSource = ml?.prediction === 1
      ? 'Random Forest' + (thresholdBreaches.length ? ' + measured thresholds' : '')
      : thresholdBreaches.length ? 'Measured thresholds (' + (ml ? 'ML normal' : 'ML unavailable') + ')' : null;
    const result = { prediction, predictionError: ml ? null : 'ML unavailable', detectionSource,
      thresholdBreaches, incidentCreated: false, recoveredIncidents: 0 };
    const [active] = await tx.select({ incident: incidentsTable, report: reportsTable })
      .from(incidentsTable).innerJoin(reportsTable, eq(reportsTable.incidentId, incidentsTable.id))
      .where(and(eq(incidentsTable.createdBy, userId), inArray(incidentsTable.status, ['open', 'investigating']),
        inArray(incidentsTable.source, ['ml_detected', 'threshold_detected']),
        t.repositoryId ? sql`${reportsTable.content}->>'repositoryId' = ${t.repositoryId}`
          : sql`${reportsTable.content}->>'repositoryId' is null and ${reportsTable.content}->'during'->>'telemetrySource' = ${source}`
      )).limit(1);
    const severity = critical(t) ? 'critical' : 'high';
    const evidence = { detectionSource, thresholdBreaches, mlPrediction: ml?.prediction ?? null,
      mlConfidence: Number.isFinite(ml?.confidence) ? ml?.confidence : null,
      mlAnomalyStatus: ml ? ml.anomaly_status : 'unavailable' };
    if (!active) {
      if (!anomalous) return result;
      const [before] = t.repositoryId ? await tx.select().from(telemetryTable)
        .where(and(eq(telemetryTable.repositoryId, t.repositoryId), eq(telemetryTable.telemetrySource, source),
          lt(telemetryTable.id, t.id))).orderBy(desc(telemetryTable.id)).limit(1) : [];
      const title = (ml?.prediction === 1 ? '[ML] ' : '[Threshold] ') + source + ' anomaly';
      const rootCause = thresholdBreaches.length ? 'Observed at onset: ' + thresholdBreaches.join(', ')
        : 'Random Forest flagged the measured sample. Cause requires investigation.';
      const recommendedAction = 'Compare request volume, resource usage and failing requests with logs at the recorded time.';
      const description = ['Detection: ' + detectionSource, 'Telemetry ID: ' + t.id,
        t.repositoryId && 'Repository ID: ' + t.repositoryId, 'Root cause: ' + rootCause,
        'Recommended action: ' + recommendedAction].filter(Boolean).join(' | ');
      const [incident] = await tx.insert(incidentsTable).values({
        title, description, severity, createdBy: userId, rootCause, createdAt: t.createdAt,
        source: ml?.prediction === 1 ? 'ml_detected' : 'threshold_detected',
      }).returning();
      await tx.insert(reportsTable).values({
        title: 'Incident Report: ' + title, incidentId: incident.id, generatedBy: userId, type: 'incident_summary',
        content: { generatedAt: new Date().toISOString(), repositoryId: t.repositoryId,
          incident: { ...incident, recommendedAction, ...evidence }, before: before ?? null,
          during: t, after: null, recovery: null, streaks: { [source]: 0 },
          lastIds: { [source]: t.id }, breachesBySource: { [source]: { sample: t, ...evidence } } },
      });
      return { ...result, incident, incidentCreated: true };
    }

    const { incident, report } = active;
    const content: any = report.content;
    const streaks: Record<string, number> = content.streaks ?? { [content.during.telemetrySource]: 0 };
    const lastIds = content.lastIds ?? {};
    if (lastIds[source] >= t.id || (!anomalous && !Object.hasOwn(streaks, source))) return { ...result, incident };
    lastIds[source] = t.id;
    // Only a source which breached can clear its own condition.
    streaks[source] = anomalous ? 0 : Math.min(2, streaks[source] + 1);
    content.streaks = streaks;
    content.lastIds = lastIds;
    if (anomalous) {
      content.breachesBySource = { ...content.breachesBySource, [source]: { sample: t, ...evidence } };
      if (severity === 'critical' && incident.severity !== 'critical') {
        await tx.update(incidentsTable).set({ severity, updatedAt: new Date() }).where(eq(incidentsTable.id, incident.id));
        content.incident.severity = severity;
      }
    } else {
      content.healthyBySource = { ...content.healthyBySource, [source]: t };
      if (Object.values(streaks).every(value => value >= 2)) {
        const resolvedAt = t.createdAt;
        await tx.update(incidentsTable).set({ status: 'resolved', resolvedAt, updatedAt: resolvedAt })
          .where(eq(incidentsTable.id, incident.id));
        content.incident.status = 'resolved';
        content.incident.resolvedAt = resolvedAt;
        content.after = content.healthyBySource[content.during.telemetrySource];
        content.recovery = { resolvedAt, healthyStreakRequired: 2,
          durationMs: resolvedAt.getTime() - incident.createdAt.getTime() };
        result.recoveredIncidents = 1;
      }
    }
    await tx.update(reportsTable).set({ content }).where(eq(reportsTable.id, report.id));
    return { ...result, incident: content.incident };
  });
}

export async function systemStatus(req: Request, res: Response) {
  const userId = (req as any).user.id;
  const repos = await db.select({ id: repositoriesTable.id }).from(repositoriesTable).where(eq(repositoriesTable.userId, userId));
  const ids = repos.map(r => r.id);
  const incidents = await db.select().from(incidentsTable).where(inArray(incidentsTable.createdBy, [userId, ...ids]))
    .orderBy(desc(incidentsTable.createdAt));
  const active = incidents.filter(i => i.status === 'open' || i.status === 'investigating');
  const latest = ids.length ? await db.selectDistinctOn([telemetryTable.repositoryId, telemetryTable.telemetrySource])
    .from(telemetryTable).where(inArray(telemetryTable.repositoryId, ids))
    .orderBy(telemetryTable.repositoryId, telemetryTable.telemetrySource, desc(telemetryTable.createdAt)) : [];
  const fresh = latest.filter(t => Date.now() - t.createdAt.getTime() <= (t.telemetrySource === 'uptime_monitor' ? 65000 : 15000));
  const health = active.some(i => i.severity === 'critical') || fresh.some(critical) ? 'Critical'
    : active.length || fresh.some(t => thresholds(t).length) ? 'Degraded' : fresh.length ? 'Healthy' : 'No recent data';
  const state = mlState.get(userId);
  res.json({ health, incidents, activeCount: active.length, totalRepositories: ids.length,
    mlAvailable: state && Date.now() - state.at <= 65000 ? state.available : null });
}
