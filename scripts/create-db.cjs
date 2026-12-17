if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
const { Client } = require(require.resolve('pg', { paths: [require('node:path').join(__dirname, '../lib/db')] }));

async function main() {
    const client = new Client({
        connectionString: process.env.DATABASE_URL
    });
    await client.connect();
    try {
        await client.query('CREATE DATABASE sentinel_ai');
        console.log('Database sentinel_ai created successfully');
    } catch (e) {
        if (e.code === '42P07') {
            console.log('Database sentinel_ai already exists');
        } else {
            console.error('Error creating database:', e);
        }
    }
    await client.end();
}

main().catch(console.error);