if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const { Client } = require(require.resolve('pg', { paths: [require('node:path').join(__dirname, '../lib/db')] }));
async function main() {
    const client = new Client({
        connectionString: process.env.DATABASE_URL
    });
    await client.connect();
    try {
        const r = await client.query('SELECT datname FROM pg_database WHERE datname LIKE "%sentinel%"');
        console.log('Databases:', r.rows);
    } catch (e) {
        console.error('Query error:', e.message);
    }
    await client.end();
}
main().catch(e => console.error('Connect error:', e.message));
