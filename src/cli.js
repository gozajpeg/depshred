import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { statSync } from 'node:fs';
import pc from './colors.js';
import { auditProject } from './audit.js';
import { printScorecard, evaluateExitCode } from './reporter.js';
import { runInteractive } from './interactive.js';
import { checkPackageUsage, printCheckReport, EXIT_CODES } from './checker.js';
import { generateMigrationPatch } from './patcher.js';
import { VERSION } from './version.js';

const HELP_TEXT = `
${pc.bold('depshred')} - Shred dependency bloat. Embrace modern Node.

${pc.bold('USAGE:')}
  npx depshred [options] [path]

${pc.bold('OPTIONS:')}
  --check               CI mode. Exits with code 1 if critical or unused packages exist.
  --strict              With --check, also exits with code 1 on advisory warnings.
  --json                Output audit data in structured JSON format.
  --no-interactive      Disable the interactive TUI menu and output a summary report.
  --path <dir>          Target directory to audit (defaults to current working directory).
  --dormant-years <n>   Threshold in years to flag unmaintained packages (default: 3).
  --ignore <pkgs>       Comma-separated list of packages to ignore.
  --from-knip <path>    Ingest upstream Knip JSON report (knip --reporter json).
  --patch [file]        Generate a unified git patch file (default: depshred-migration.patch).

COMMANDS:
  check <package>       Inspect API usage of a specific package and emit verdict (safe|not a drop-in|can't determine).
  -h, --help            Show command help.
  -v, --version         Show version number.

${pc.bold('EXAMPLES:')}
  npx depshred
  npx depshred --check
  npx depshred ./path/to/your-project --json
`;

function normalizeTargetDir(inputPath) {
  const resolved = resolve(inputPath || process.cwd());
  try {
    if (statSync(resolved).isFile()) {
      return dirname(resolved);
    }
  } catch {
    if (resolved.endsWith('package.json') || resolved.endsWith('.json')) {
      return dirname(resolved);
    }
  }
  return resolved;
}

export async function run(rawArgs = []) {
  const args = [...rawArgs];

  const optionsConfig = {
    check: { type: 'boolean', default: false },
    strict: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    'no-interactive': { type: 'boolean', default: false },
    path: { type: 'string' },
    'dormant-years': { type: 'string', default: '3' },
    ignore: { type: 'string' },
    'from-knip': { type: 'string' },
    patch: { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
    version: { type: 'boolean', short: 'v', default: false }
  };

  let parsed;
  try {
    parsed = parseArgs({ args, options: optionsConfig, allowPositionals: true });
  } catch (err) {
    console.error(pc.red(`Error: ${err.message}`));
    console.log(HELP_TEXT);
    process.exit(1);
  }

  const { values, positionals } = parsed;

  if (values.help) {
    console.log(HELP_TEXT);
    return;
  }

  if (values.version) {
    console.log(`depshred v${VERSION}`);
    return;
  }

  // Handle "depshred check <package>" command
  if (positionals[0] === 'check') {
    const pkgName = positionals[1];
    if (!pkgName) {
      console.error(pc.red('Error: Please specify package to check. Usage: depshred check <package>'));
      process.exit(1);
    }
    const checkDir = normalizeTargetDir(values.path || positionals[2] || process.cwd());
    const report = await checkPackageUsage(checkDir, pkgName);
    if (values.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printCheckReport(report);
    }
    process.exit(EXIT_CODES[report.verdict] ?? 1);
  }

  const targetPath = normalizeTargetDir(values.path || positionals[0] || process.cwd());
  const dormantYears = Number(values['dormant-years']) || 3;
  const ignoreList = values.ignore ? values.ignore.split(',').map((s) => s.trim()) : [];
  const isNoInteractive = values['no-interactive'] || values.check || values.json || !process.stdout.isTTY;

  try {
    const auditData = await auditProject({
      path: targetPath,
      dormantYears,
      ignore: ignoreList,
      strict: values.strict,
      fromKnip: values['from-knip']
    });

    let patchResult = null;
    if (values.patch !== undefined) {
      const patchFileName = typeof values.patch === 'string' && values.patch ? values.patch : undefined;
      patchResult = await generateMigrationPatch(targetPath, { outputFileName: patchFileName });
    }

    if (values.json) {
      const outputJson = patchResult ? { ...auditData, patch: patchResult } : auditData;
      console.log(JSON.stringify(outputJson, null, 2));
      process.exit(values.check ? evaluateExitCode(auditData, values.strict) : 0);
    }

    if (isNoInteractive) {
      printScorecard(auditData);
      if (patchResult) {
        if (patchResult.patchPath) {
          console.log(pc.green(`\nMigration patch generated: ${patchResult.patchPath}`));
          console.log(pc.gray(`Changed files: ${patchResult.changedFiles.join(', ')}`));
          console.log(pc.gray(`Verify with:  git apply --check ${patchResult.patchPath}`));
          console.log(pc.gray(`Apply with:   git apply ${patchResult.patchPath}\n`));
        } else {
          console.log(pc.gray('\nNo mechanical native migrations detected. No patch generated.\n'));
        }
      }
      if (values.check) {
        process.exit(evaluateExitCode(auditData, values.strict));
      }
      return;
    }

    const interactiveLaunched = await runInteractive(auditData);
    if (!interactiveLaunched) {
      printScorecard(auditData);
      if (patchResult && patchResult.patchPath) {
        console.log(pc.green(`\nMigration patch generated: ${patchResult.patchPath}`));
        console.log(pc.gray(`Verify with: git apply --check ${patchResult.patchPath}\n`));
      }
    }
  } catch (err) {
    console.error(pc.red(`Audit error: ${err.message}`));
    process.exit(1);
  }
}