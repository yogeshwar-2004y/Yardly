#!/usr/bin/env node
/* eslint-disable no-console */
import { execSync } from 'child_process';
import * as path from 'path';
import { runScan } from '../scanner/resultAggregator';
import { readProjectConfig } from '../hooks/projectConfig';
import { DEFAULT_PROJECT_CONFIG, Finding } from '../types';
import { logger } from '../utils/logger';

// The CLI logs straight to stdout/stderr instead of a vscode OutputChannel.
logger.attachSink((line) => console.log(line));

const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';

function color(text: string, code: string): string {
  // Respect NO_COLOR / non-TTY environments gracefully.
  if (process.env.NO_COLOR || !process.stdout.isTTY) return text;
  return `${code}${text}${RESET}`;
}

function scoreColor(score: number): string {
  if (score >= 80) return GREEN;
  if (score >= 50) return YELLOW;
  return RED;
}

function getStagedFiles(repoRoot: string): string[] {
  try {
    const out = execSync('git diff --cached --name-only --diff-filter=ACM', {
      cwd: repoRoot,
      encoding: 'utf-8'
    });
    return out
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((f) => path.join(repoRoot, f));
  } catch {
    return [];
  }
}

function printFinding(f: Finding, repoRoot: string): void {
  const sevColors: Record<string, string> = { critical: RED, high: RED, medium: YELLOW, low: CYAN };
  const badge = color(f.severity.toUpperCase().padEnd(8), sevColors[f.severity] ?? RESET);
  const rel = path.relative(repoRoot, f.file);
  console.log(`  ${badge} ${BOLD}${rel}:${f.line}${RESET}  ${DIM}[${f.category}/${f.ruleId}]${RESET}`);
  console.log(`           ${f.message}`);
  console.log(`           ${color('Tip:', DIM)} ${f.tip}`);
}

async function main(): Promise<number> {
  const repoRoot = process.argv[2] || process.cwd();
  console.log('');
  console.log(color('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', DIM));
  console.log(`${BOLD}🛡️  Code Guardian — pre-commit quality gate${RESET}`);
  console.log(color('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', DIM));

  const config = readProjectConfig(repoRoot, DEFAULT_PROJECT_CONFIG);
  const stagedFiles = getStagedFiles(repoRoot);

  if (stagedFiles.length === 0) {
    console.log('No staged files detected — skipping analysis.');
    return 0;
  }

  console.log(`Analyzing ${stagedFiles.length} staged file(s)...\n`);

  const report = await runScan({
    workspaceRoot: repoRoot,
    config,
    targets: stagedFiles
  });

  if (report.toolMissing) {
    console.log(color('⚠ Semgrep is not installed or not on PATH.', YELLOW));
    for (const e of report.errors) console.log(`  ${e}`);
    console.log(color('\nCommit allowed to proceed (analysis tool unavailable), but please install Semgrep.', YELLOW));
    return 0; // Do not block commits purely because the tool is missing locally.
  }

  if (report.errors.length > 0) {
    console.log(color('⚠ Scan warnings:', YELLOW));
    for (const e of report.errors) console.log(`  ${e}`);
    console.log('');
  }

  const { score, gateStatus, gateReasons, severityCounts } = report.score;
  const sc = scoreColor(score);

  console.log(`${BOLD}Score:${RESET} ${color(String(score) + '/100', sc)}  ${DIM}(grade ${report.score.grade})${RESET}`);
  console.log(
    `${BOLD}Findings:${RESET} ${severityCounts.total} total — ` +
      `${color(String(severityCounts.critical) + ' critical', RED)}, ` +
      `${color(String(severityCounts.high) + ' high', RED)}, ` +
      `${color(String(severityCounts.medium) + ' medium', YELLOW)}, ` +
      `${color(String(severityCounts.low) + ' low', CYAN)}`
  );
  console.log('');

  if (report.findings.length > 0) {
    const topFindings = report.findings.slice(0, 15);
    console.log(`${BOLD}Top findings:${RESET}`);
    for (const f of topFindings) {
      printFinding(f, repoRoot);
    }
    if (report.findings.length > topFindings.length) {
      console.log(color(`  ... and ${report.findings.length - topFindings.length} more. Open the Code Guardian dashboard for the full report.`, DIM));
    }
    console.log('');
  }

  if (gateStatus === 'PASS') {
    console.log(color(`✔ Quality gate PASSED. Proceeding with commit.`, GREEN));
    console.log(color('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n', DIM));
    return 0;
  }

  console.log(color(`✘ Quality gate FAILED. Commit blocked.`, RED));
  for (const reason of gateReasons) {
    console.log(color(`  - ${reason}`, RED));
  }
  console.log('');
  console.log('Fix the issues above, or:');
  console.log(`  • Adjust codeGuardian.scoreThreshold in VS Code settings if ${config.scoreThreshold} is not appropriate.`);
  console.log('  • Use "git commit --no-verify" to bypass this gate in an emergency (not recommended).');
  console.log(color('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n', DIM));
  return 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(color(`Code Guardian CLI crashed: ${err?.message ?? err}`, RED));
    // Never block a commit due to an internal tooling crash.
    process.exit(0);
  });
