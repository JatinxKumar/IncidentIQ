const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl || !new URL(testUrl).pathname.endsWith('_test') || testUrl === process.env.DATABASE_URL) {
    throw new Error('Use a separate DATABASE_URL_TEST ending in _test');
}
const { Client } = require(require.resolve('pg', { paths: [require('path').join(__dirname, '../../../lib/db')] }));

async function main() {
    const client = new Client({
        connectionString: testUrl
    });
    await client.connect();

    // Step 1: Alter telemetry.repository_id from integer to uuid
    try {
        await client.query(
            'ALTER TABLE "telemetry" ALTER COLUMN "repository_id" TYPE uuid USING "repository_id"::uuid'
        );
        console.log('OK: Schema altered');
    } catch (e) {
        console.error('Schema alter failed:', e.message);
    }

    // Step 2: Clean up all test data
    const cleanupQueries = [
        'DELETE FROM "telemetry" WHERE repository_id IN (SELECT id FROM repositories WHERE name = \'test-repo\')',
        'DELETE FROM "repositories" WHERE "name" = \'test-repo\'',
        'DELETE FROM "users" WHERE "email" = \'test@example.com\''
    ];

    for (const sql of cleanupQueries) {
        try {
            await client.query(sql);
            console.log('OK:', sql);
        } catch (e) {
            console.error('Cleanup failed:', e.message);
        }
    }

    await client.end();
    console.log('DB operations complete');
}

main().catch(e => {
    console.error('Fatal error:', e);
    process.exit(1);
});
