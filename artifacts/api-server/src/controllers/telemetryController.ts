import { Request, Response } from 'express';
import { db } from '@workspace/db';
import { telemetryTable, repositoriesTable } from '@workspace/db/schema';
import { eq, desc, and } from 'drizzle-orm';
import { z } from 'zod';
import { publishTelemetry, subscribeTelemetry } from '../services/telemetryStreamService.js';

// Schema for telemetry validation.
// Nullable fields mean the source genuinely cannot measure that metric
// (for example CPU/memory/request-rate for uptime-only static-site checks).
// Null is persisted and displayed as N/A; it is never fabricated as 0.
export const telemetrySchema = z.object({
  repositoryId: z.string().uuid().optional(),
  cpuUsage: z.number().min(0).max(100).nullable().optional(),
  memoryUsage: z.number().min(0).max(100).nullable().optional(),
  diskUsage: z.number().min(0).max(100).nullable().optional(),
  networkLatency: z.number().min(0),
  requestRate: z.number().min(0).nullable().optional(),
  errorRate: z.number().min(0).max(1),
  responseTime: z.number().min(0),
  httpStatus: z.number().int().min(100).max(599).nullable().optional(),
  serviceAvailability: z.number().min(0).max(100).nullable().optional(),
  dbConnections: z.number().min(0).nullable().optional(),
  queryLatency: z.number().min(0).nullable().optional(),
  cacheHitRatio: z.number().min(0).max(1).nullable().optional(),
  restartCount: z.number().int().min(0).nullable().optional(),
  deploymentIndicator: z.boolean(),
  telemetrySource: z.string().max(50)
});

async function findOwnedRepository(repositoryId: string, userId: string) {
  const rows = await db
    .select()
    .from(repositoriesTable)
    .where(and(eq(repositoriesTable.id, repositoryId), eq(repositoriesTable.userId, userId)))
    .limit(1);
  return rows.length > 0 ? rows[0] : null;
}

import { detectTelemetry } from '../services/telemetryDetection.js';

// POST /api/telemetry and POST /api/telemetry/agent
// Ingest telemetry with validation, persistence, ML prediction,
// automatic incident creation, and automatic recovery on normal readings.
export const handleTelemetry = async (req: Request, res: Response) => {
  try {
    const validatedData = telemetrySchema.parse(req.body);
    const userId = (req as any).user?.id as string | undefined;

    if (validatedData.telemetrySource === 'nodejs_process_agent') {
      if (validatedData.cpuUsage == null || validatedData.memoryUsage == null || validatedData.requestRate == null) {
        res.status(400).json({ error: 'Validation failed', details: 'Process agent telemetry must include measured cpuUsage, memoryUsage and requestRate' });
        return;
      }
    }
    if (validatedData.telemetrySource === 'uptime_monitor') {
      if (validatedData.httpStatus == null) {
        res.status(400).json({ error: 'Validation failed', details: 'Uptime telemetry must include measured httpStatus' });
        return;
      }
    }

    if (validatedData.repositoryId) {
      if (!userId) {
        res.status(401).json({ error: 'Unauthenticated' });
        return;
      }
      const owned = await findOwnedRepository(validatedData.repositoryId, userId);
      if (!owned) {
        res.status(404).json({ error: 'Repository not found' });
        return;
      }
    }

    const [telemetry] = await db
      .insert(telemetryTable)
      .values({
        repositoryId: validatedData.repositoryId ?? null,
        cpuUsage: validatedData.cpuUsage != null ? validatedData.cpuUsage.toFixed(2) : null,
        memoryUsage: validatedData.memoryUsage != null ? validatedData.memoryUsage.toFixed(2) : null,
        diskUsage: validatedData.diskUsage != null ? validatedData.diskUsage.toFixed(2) : null,
        networkLatency: validatedData.networkLatency.toFixed(2),
        requestRate: validatedData.requestRate != null ? validatedData.requestRate.toFixed(2) : null,
        errorRate: validatedData.errorRate.toFixed(4),
        responseTime: validatedData.responseTime.toFixed(2),
        httpStatus: validatedData.httpStatus ?? null,
        serviceAvailability: validatedData.serviceAvailability != null ? validatedData.serviceAvailability.toFixed(2) : null,
        dbConnections: validatedData.dbConnections != null ? String(Math.round(validatedData.dbConnections)) : null,
        queryLatency: validatedData.queryLatency != null ? validatedData.queryLatency.toFixed(2) : null,
        cacheHitRatio: validatedData.cacheHitRatio != null ? validatedData.cacheHitRatio.toFixed(4) : null,
        restartCount: validatedData.restartCount ?? null,
        deploymentIndicator: validatedData.deploymentIndicator,
        telemetrySource: validatedData.telemetrySource,
      })
      .returning();

    publishTelemetry(telemetry);

    const decision = userId ? await detectTelemetry(telemetry, userId) : {};
    res.status(201).json({ message: 'Telemetry data persisted and processed',
      id: telemetry.id, createdAt: telemetry.createdAt, ...decision });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: 'Validation failed',
        details: error.errors
      });
    } else {
      console.error('Telemetry persistence error:', error);
      res.status(500).json({
        error: 'Failed to persist telemetry data'
      });
    }
  }
};

// GET /api/telemetry/recent/:repositoryId
// Historical telemetry for repository-specific graphs (newest first).
export const getRecentTelemetry = async (req: Request, res: Response) => {
  try {
    const repositoryId = z.string().uuid().parse(req.params.repositoryId);
    const userId = (req as any).user?.id as string | undefined;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated' });
      return;
    }
    const owned = await findOwnedRepository(repositoryId, userId);
    if (!owned) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    let limit = 100;
    const rawLimit = Number(req.query.limit);
    if (Number.isFinite(rawLimit) && rawLimit > 0) limit = Math.floor(rawLimit);
    if (limit > 500) limit = 500;

    const telemetry = await db
      .select()
      .from(telemetryTable)
      .where(eq(telemetryTable.repositoryId, repositoryId))
      .orderBy(desc(telemetryTable.createdAt))
      .limit(limit);

    res.status(200).json(telemetry);
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        error: 'Invalid repository ID'
      });
    } else {
      console.error('Error fetching telemetry:', error);
      res.status(500).json({
        error: 'Failed to fetch telemetry data'
      });
    }
  }
};

// GET /api/telemetry/stream/:repositoryId
// Server-Sent Events live stream of newly persisted telemetry rows.
export const streamTelemetry = async (req: Request, res: Response) => {
  try {
    const repositoryId = z.string().uuid().parse(req.params.repositoryId);
    const userId = (req as any).user?.id as string | undefined;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated' });
      return;
    }
    const owned = await findOwnedRepository(repositoryId, userId);
    if (!owned) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('event: ready\ndata: ' + JSON.stringify({ repositoryId }) + '\n\n');

    const unsubscribe = subscribeTelemetry(repositoryId, (row: any) => {
      res.write('event: telemetry\ndata: ' + JSON.stringify(row) + '\n\n');
    });
    const heartbeat = setInterval(() => {
      res.write(': heartbeat\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ error: 'Invalid repository ID' });
    } else {
      console.error('Error streaming telemetry:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Failed to stream telemetry' });
    }
  }
};
