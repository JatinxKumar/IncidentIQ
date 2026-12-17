ALTER TYPE incident_source ADD VALUE IF NOT EXISTS 'threshold_detected';
ALTER TABLE telemetry ALTER COLUMN error_rate TYPE numeric(5,4);
-- Interpret existing local timestamps in the database session time zone.
ALTER TABLE telemetry ALTER COLUMN created_at TYPE timestamptz USING created_at::timestamptz;
