import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

let cachedVersion = '1.2.0';
try {
  const dir = dirname(fileURLToPath(import.meta.url));
  const pkg = JSON.parse(readFileSync(join(dir, '../package.json'), 'utf8'));
  if (pkg.version) cachedVersion = pkg.version;
} catch {
  // Fallback if package.json cannot be read
}

export const VERSION = cachedVersion;
