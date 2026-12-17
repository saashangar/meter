// Frees a dev port before a dev server starts, so a stale run never blocks it.
// Usage: node free-port.mjs <env-file> <KEY>   (run from the component folder)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [file, key] = process.argv.slice(2);
const line = readFileSync(file, 'utf8')
  .split('\n')
  .find((l) => l.startsWith(`${key}=`));
if (!line) throw new Error(`${key} is not set in ${file}`);
const port = line.slice(key.length + 1).trim();

try {
  execFileSync('fuser', ['-k', `${port}/tcp`], { stdio: 'ignore' });
  console.log(`freed port ${port}`);
} catch {
  // nothing was listening, or fuser is not installed
}
