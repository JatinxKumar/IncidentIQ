if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const { Client } = require(require.resolve('pg', { paths: [require('node:path').join(__dirname, '../lib/db')] }));

async function main() {
    const client = new Client({
        connectionString: process.env.DATABASE_URL
    });
    await client.connect();

    // Alter telemetry.repository_id from integer to uuid
    try {
        await client.query(
            'ALTER TABLE "telemetry" ALTER COLUMN "repository_id" TYPE uuid USING "repository_id"::uuid'
        );
        console.log('Altered telemetry.repository_id to uuid');
    } catch (e) {
        console.error('Error altering column:', e.message);
    }

    await client.end();
}

main().catch(console.error);
