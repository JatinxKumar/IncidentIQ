const testUrl = process.env.DATABASE_URL_TEST;
if (!testUrl || !new URL(testUrl).pathname.endsWith('_test') || testUrl === process.env.DATABASE_URL) {
    throw new Error('Use a separate DATABASE_URL_TEST ending in _test');
}
const { Client } = require(require.resolve('pg', { paths: [require('path').join(__dirname, '../lib/db')] }));

async function main() {
    const client = new Client({
        connectionString: testUrl
    });
    await client.connect();

    const queries = [
        // Delete telemetry records
        'DELETE FROM "telemetry" WHERE repository_id IN (SELECT id FROM repositories WHERE name = \'test-repo\')',
        // Delete test repositories
        'DELETE FROM "repositories" WHERE "name" = \'test-repo\'',
        // Delete test users
        'DELETE FROM "users" WHERE "email" = \'test@example.com\''
    ];

    for (const query of queries) {
        try {
            await client.query(query);
            console.log('Executed:', query);
        } catch (e) {
            console.error('Error:', e.message);
        }
    }

    console.log('Test data cleaned up');
    await client.end();
}

main().catch(console.error);
