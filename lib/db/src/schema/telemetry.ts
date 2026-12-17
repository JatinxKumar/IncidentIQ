import { pgTable, serial, uuid, integer, numeric, timestamp, varchar, boolean } from 'drizzle-orm/pg-core';
import { repositoriesTable } from './repositories';

// Main telemetry table
// Nullable columns mean the metric is genuinely unsupported by the source
// (for example CPU/memory/request-rate for uptime-only static-site checks).
// Null is stored and displayed as N/A; it is never fabricated as 0.
export const telemetryTable = pgTable('telemetry', {
    id: serial('id').primaryKey(),
    repositoryId: uuid('repository_id').references(() => repositoriesTable.id),
    cpuUsage: numeric('cpu_usage', { precision: 5, scale: 2 }),
    memoryUsage: numeric('memory_usage', { precision: 5, scale: 2 }),
    diskUsage: numeric('disk_usage', { precision: 5, scale: 2 }),
    networkLatency: numeric('network_latency', { precision: 10, scale: 2 }).notNull(),
    requestRate: numeric('request_rate', { precision: 10, scale: 2 }),
    errorRate: numeric('error_rate', { precision: 5, scale: 4 }).notNull(),
    responseTime: numeric('response_time', { precision: 10, scale: 2 }).notNull(),
    httpStatus: integer('http_status'),
    serviceAvailability: numeric('service_availability', { precision: 5, scale: 2 }),
    dbConnections: numeric('db_connections', { precision: 10, scale: 2 }),
    queryLatency: numeric('query_latency', { precision: 10, scale: 2 }),
    cacheHitRatio: numeric('cache_hit_ratio', { precision: 5, scale: 2 }),
    restartCount: integer('restart_count'),
    deploymentIndicator: boolean('deployment_indicator').notNull(),
    telemetrySource: varchar('telemetry_source', { length: 50 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull()
});

// Indexes for performance
export const telemetryIndexes = [
    { name: 'telemetry_repository_id_idx', columns: ['repositoryId'] },
    { name: 'telemetry_created_at_idx', columns: ['createdAt'] }
];
