import { Request, Response } from 'express';
import { db } from '@workspace/db';
import {
    incidentsTable,
    reportsTable,
    telemetryTable,
    repositoriesTable,
} from '@workspace/db/schema';
import { eq, desc, and, inArray, asc, gte, lte } from 'drizzle-orm';
import { z } from 'zod';

// Validation schema for report generation
const generateReportSchema = z.object({
    incidentIds: z.array(z.string()).optional(),
    timeRange: z.object({
        start: z.string().datetime(),
        end: z.string().datetime(),
    }).optional(),
    reportType: z.enum(['summary', 'detailed', 'trend']).default('summary'),
});

export const listReports = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?.id;
        if (!userId) {
            return res.status(401).json({ error: 'Unauthenticated' });
        }

        const reports = await db
            .select()
            .from(reportsTable)
            .where(eq(reportsTable.generatedBy, userId))
            .orderBy(desc(reportsTable.createdAt));

        return res.json(reports);
    } catch (error) {
        console.error('Error listing reports:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const generateReport = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?.id;
        if (!userId) {
            return res.status(401).json({ error: 'Unauthenticated' });
        }

        const parseResult = generateReportSchema.safeParse(req.body);
        if (!parseResult.success) {
            return res.status(400).json({
                error: 'Invalid request body',
                details: parseResult.error.errors
            });
        }

        const { incidentIds, timeRange, reportType } = parseResult.data;
        const dbType = reportType === 'detailed' ? 'incident_summary' : reportType === 'trend' ? 'anomaly_trend' : 'incident_summary';

        // Evidence-based report: real incidents + telemetry snapshots.
        let incidentRows: any[] = [];
        if (incidentIds && incidentIds.length > 0) {
            incidentRows = await db.select().from(incidentsTable)
                .where(and(eq(incidentsTable.createdBy, userId), inArray(incidentsTable.id, incidentIds)))
                .orderBy(desc(incidentsTable.createdAt));
        } else {
            incidentRows = await db.select().from(incidentsTable)
                .where(eq(incidentsTable.createdBy, userId))
                .orderBy(desc(incidentsTable.createdAt))
                .limit(20);
        }
        const repoIds = Array.from(new Set(incidentRows.map((i: any) => {
            const m = String(i.description ?? '').match(/Repository ID: ([0-9a-f-]{36})/i);
            return m ? m[1] : null;
        }).filter(Boolean))) as string[];
        let telemetryEvidence: any[] = [];
        if (repoIds.length > 0) {
            telemetryEvidence = await db.select().from(telemetryTable)
                .where(inArray(telemetryTable.repositoryId, repoIds))
                .orderBy(desc(telemetryTable.createdAt))
                .limit(100);
        }
        const content = {
            generatedAt: new Date().toISOString(),
            reportType,
            timeRange: timeRange ?? null,
            incidentCount: incidentRows.length,
            bySeverity: incidentRows.reduce((acc: any, i: any) => { acc[i.severity] = (acc[i.severity] ?? 0) + 1; return acc; }, {}),
            byStatus: incidentRows.reduce((acc: any, i: any) => { acc[i.status] = (acc[i.status] ?? 0) + 1; return acc; }, {}),
            incidents: incidentRows,
            telemetryEvidence,
        };

        const reportResult = await db.insert(reportsTable)
            .values({
                generatedBy: userId,
                title: `${reportType} report (${incidentRows.length} incidents)`,
                type: dbType as any,
                content,
            })
            .returning();

        const report = reportResult[0];
        return res.status(201).json(report);
    } catch (error) {
        console.error('Error generating report:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const getReportById = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?.id;
        if (!userId) {
            return res.status(401).json({ error: 'Unauthenticated' });
        }

        const reportId = String(req.params.id);
        if (!reportId) {
            return res.status(400).json({ error: 'Report ID is required' });
        }

        const report = await db
            .select()
            .from(reportsTable)
            .where(
                and(
                    eq(reportsTable.id, reportId),
                    eq(reportsTable.generatedBy, userId)
                )
            )
            .limit(1);

        if (report.length === 0) {
            return res.status(404).json({ error: 'Report not found' });
        }

        // Load evidence only when a report is opened, never on the list polling path.
        const row = report[0];
        const content = row.content as any;
        if (!row.incidentId || !content?.repositoryId) return res.json(row);
        const [repo] = await db.select({ name: repositoriesTable.name })
            .from(repositoriesTable).where(and(eq(repositoriesTable.id, content.repositoryId),
                eq(repositoriesTable.userId, userId))).limit(1);
        if (!repo) return res.json(row);
        const [incident] = await db.select().from(incidentsTable)
            .where(and(eq(incidentsTable.id, row.incidentId), eq(incidentsTable.createdBy, userId))).limit(1);
        if (!incident) return res.json(row);
        const start = new Date(content.during?.createdAt ?? incident.createdAt);
        const end = new Date(content.recovery?.resolvedAt ?? incident.resolvedAt ?? Date.now());
        const samples = await db.select().from(telemetryTable)
            .where(and(eq(telemetryTable.repositoryId, content.repositoryId),
                gte(telemetryTable.createdAt, new Date(start.getTime() - 65000)),
                lte(telemetryTable.createdAt, end)))
            .orderBy(asc(telemetryTable.createdAt), asc(telemetryTable.id));
        return res.json({ ...row, applicationName: repo.name, samples,
            content: { ...content, incident: { ...content.incident, status: incident.status,
                severity: incident.severity, resolvedAt: incident.resolvedAt } } });
    } catch (error) {
        console.error('Error getting report by ID:', error);
        return res.status(500).json({ error: 'Internal server error' });
    }
};