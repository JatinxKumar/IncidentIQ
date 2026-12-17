import { sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";

export async function up(db: PgDatabase<any>) {
  await db.run(sql`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM telemetry WHERE repository_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Map repository IDs before conversion';
      END IF;
    END $$;
    ALTER TABLE telemetry
    ALTER COLUMN repository_id TYPE uuid USING NULL;
  `);
  await db.run(sql`
    ALTER TABLE telemetry
    ADD CONSTRAINT telemetry_repository_id_repositories_id_fk
    FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE SET NULL;
  `);
}

export async function down(db: PgDatabase<any>) {
  await db.run(sql`
    ALTER TABLE telemetry
    DROP CONSTRAINT IF EXISTS telemetry_repository_id_repositories_id_fk;
  `);
  await db.run(sql`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM telemetry WHERE repository_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Map repository IDs before conversion';
      END IF;
    END $$;
    ALTER TABLE telemetry
    ALTER COLUMN repository_id TYPE integer USING NULL;
  `);
}
