// Package manager and lockfile detection
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm', 'remove', 'add'],
  ['yarn.lock', 'yarn', 'remove', 'add'],
  ['bun.lockb', 'bun', 'remove', 'add'],
  ['bun.lock', 'bun', 'remove', 'add'],
  ['package-lock.json', 'npm', 'uninstall', 'install']
];

export function detectPackageManager(startDir = process.cwd()) {
  let current = path.resolve(startDir);
  try {
    if (fs.statSync(current).isFile()) {
      current = path.dirname(current);
    }
  } catch {}

  const homeDir = path.resolve(os.homedir());
  const tmpDir = path.resolve(os.tmpdir());

  while (true) {
    for (const [file, name, removeCmd, addCmd] of LOCKFILES) {
      if (fs.existsSync(path.join(current, file))) {
        return { name, bin: name, removeCmd, addCmd, lockfile: file };
      }
    }

    // Stop at repository root or workspace boundary
    if (
      fs.existsSync(path.join(current, '.git')) ||
      fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))
    ) {
      break;
    }

    // Stop when reaching home directory or temp root from below
    if (current === homeDir || current === tmpDir) {
      break;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return { name: 'npm', bin: 'npm', removeCmd: 'uninstall', addCmd: 'install', lockfile: null };
}
