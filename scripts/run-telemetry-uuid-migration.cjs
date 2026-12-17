if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const path = require('node:path');
const pg = require(require.resolve('pg', { paths: [require('node:path').join(__dirname, '../lib/db')] }));

async function main() {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL
  });
  await client.connect();

  const res = await client.query('SELECT repository_id FROM telemetry LIMIT 1');
  const oid = res.fields[0].dataTypeID;
  console.log('Current telemetry.repository_id OID:', oid);

  if (oid === 23) {
    if ((await client.query('SELECT 1 FROM telemetry WHERE repository_id IS NOT NULL LIMIT 1')).rowCount) throw new Error('Map existing repository IDs to UUIDs before migration');
    await client.query('ALTER TABLE telemetry ALTER COLUMN repository_id TYPE uuid USING NULL');
    console.log('OK: Altered telemetry.repository_id to uuid');
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'telemetry_repository_id_repositories_id_fk') THEN
          ALTER TABLE telemetry
          ADD CONSTRAINT telemetry_repository_id_repositories_id_fk
          FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE SET NULL;
        END IF;
      END $$;
    `);
    console.log('OK: Added foreign key constraint');
  } else {
    console.log('Already uuid (OID ' + oid + '), skipping');
  }

  await client.end();
}

main().catch(err => {
  console.error('Migration failed:', err);
  process.exit(1);
});
