// Runs the whole test suite once per time zone: UTC, America/Los_Angeles, Asia/Manila.
// TZ is set from Node (not the shell), so this works the same on Windows, macOS and Linux.
// Usage: npm run test:tz            (extra arguments are passed to vitest)
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TIME_ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Manila'];
const vitest = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url));
const extraArgs = process.argv.slice(2);
const results = [];

for (const tz of TIME_ZONES) {
  console.log(`\n===== TZ=${tz} =====`);
  const run = spawnSync(process.execPath, [vitest, 'run', ...extraArgs], { stdio: 'inherit', env: { ...process.env, TZ: tz } });
  results.push({ tz, status: run.status ?? 1 });
}

console.log('\n===== Summary by time zone =====');
for (const { tz, status } of results) console.log(`${status === 0 ? 'PASS' : 'FAIL'}  ${tz}`);
process.exit(results.every((r) => r.status === 0) ? 0 : 1);
