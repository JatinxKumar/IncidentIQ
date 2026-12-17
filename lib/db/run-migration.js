import { execSync } from 'node:child_process';
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
execSync('pnpm run push', { cwd: import.meta.dirname, stdio: 'inherit' });
