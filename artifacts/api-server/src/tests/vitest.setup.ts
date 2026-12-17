import { randomBytes } from 'node:crypto';
import { config } from 'dotenv';

config({ path: '.env.test', quiet: true });
const url = process.env.DATABASE_URL_TEST;
if (url && !new URL(url).pathname.endsWith('_test')) throw new Error('Test database name must end in _test');
process.env.DATABASE_URL = url || 'postgresql://127.0.0.1:1/disabled_test';
process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
process.env.JWT_REFRESH_SECRET = randomBytes(32).toString('hex');
