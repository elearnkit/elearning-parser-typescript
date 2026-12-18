import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const config = JSON.parse(readFileSync('deno.json', 'utf8'));
const entries = Object.values(config.exports);
const args = ['doc', '--no-lock'];

// Keep npm development types out of the JSR documentation graph.
const cwd = mkdtempSync(join(tmpdir(), 'parser-docs-'));
try {
  cpSync('deno.json', join(cwd, 'deno.json'));
  cpSync('src', join(cwd, 'src'), { recursive: true });

  // Deno checks symbol documentation, but JSR also requires an overview per entry point.
  execFileSync('deno', [...args, '--lint', ...entries], { cwd, stdio: 'inherit' });
  const { nodes } = JSON.parse(execFileSync('deno', [...args, '--json', ...entries], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }));
  for (const file of entries) {
    if (!nodes[pathToFileURL(join(cwd, file)).href]?.module_doc?.doc?.trim()) {
      throw new Error(`Missing @module overview for ${file}`);
    }
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
