const { spawnSync } = require('node:child_process');
const path = require('node:path');
const result = spawnSync('pnpm exec vitest run src/tests/telemetryController.test.ts', {
  cwd: path.join(__dirname, '../artifacts/api-server'), shell: true, stdio: 'inherit',
});
process.exitCode = result.status ?? 1;
