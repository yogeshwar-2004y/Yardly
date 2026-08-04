import { Finding, FindingSource, ProjectConfig, ScanReport } from '../types';
import { checkSemgrepAvailable, runSemgrep } from './semgrepRunner';
import { runSonarScanner } from './sonarRunner';
import { computeScore, sortFindings } from './scoring';
import { logger } from '../utils/logger';

export interface RunScanParams {
  workspaceRoot: string;
  config: ProjectConfig;
  /** Optional: restrict scan to specific files (used for single-file/save-triggered scans). */
  targets?: string[];
}

/**
 * Orchestrates a full analysis run: Semgrep (required/primary) plus an
 * optional SonarScanner pass, merges + dedupes findings, and computes the
 * final score and quality gate verdict. Designed to never throw — all
 * failure modes are captured into `report.errors` / `report.toolMissing` so
 * callers (UI or CLI) can render a graceful, informative state.
 */
export async function runScan(params: RunScanParams): Promise<ScanReport> {
  const start = Date.now();
  const { workspaceRoot, config, targets } = params;
  const errors: string[] = [];
  const toolsUsed: FindingSource[] = [];
  let toolMissing = false;

  const availability = await checkSemgrepAvailable(config.semgrepPath);
  if (!availability.available) {
    toolMissing = true;
    errors.push(
      `Semgrep is not available (looked for "${config.semgrepPath}"). Install it with "pip install semgrep" (or "brew install semgrep" on macOS), then re-run the scan. See https://semgrep.dev/docs/getting-started/ for details.`
    );
    return buildReport({ workspaceRoot, findings: [], config, start, errors, toolsUsed, toolMissing });
  }

  logger.info(`Semgrep available: ${availability.version ?? 'unknown version'}`);

  const semgrepResult = await runSemgrep({
    semgrepPath: config.semgrepPath,
    config: config.semgrepConfig,
    cwd: workspaceRoot,
    targets,
    excludePatterns: config.excludePatterns,
    timeoutSeconds: config.scanTimeoutSeconds
  });

  toolsUsed.push('semgrep');
  errors.push(...semgrepResult.errors);
  let findings: Finding[] = [...semgrepResult.findings];

  if (config.useSonarScanner) {
    const sonarResult = await runSonarScanner({
      sonarScannerPath: config.sonarScannerPath,
      cwd: workspaceRoot,
      timeoutSeconds: config.scanTimeoutSeconds
    });
    toolsUsed.push('sonarscanner');
    errors.push(...sonarResult.errors);
    findings = mergeFindings(findings, sonarResult.findings);
  }

  return buildReport({ workspaceRoot, findings, config, start, errors, toolsUsed, toolMissing });
}

function buildReport(args: {
  workspaceRoot: string;
  findings: Finding[];
  config: ProjectConfig;
  start: number;
  errors: string[];
  toolsUsed: FindingSource[];
  toolMissing: boolean;
}): ScanReport {
  const sorted = sortFindings(args.findings);
  const score = computeScore(sorted, args.config.scoreThreshold, args.config.blockOnCritical);

  return {
    generatedAt: new Date().toISOString(),
    workspaceRoot: args.workspaceRoot,
    durationMs: Date.now() - args.start,
    findings: sorted,
    score,
    toolsUsed: args.toolsUsed,
    errors: args.errors,
    toolMissing: args.toolMissing
  };
}

/** Merges findings from multiple engines, de-duplicating near-identical
 * hits (same file + line + overlapping message) so the same real issue
 * isn't double-counted against the score. */
function mergeFindings(a: Finding[], b: Finding[]): Finding[] {
  const merged = [...a];
  for (const candidate of b) {
    const isDuplicate = a.some(
      (existing) =>
        existing.file === candidate.file &&
        Math.abs(existing.line - candidate.line) <= 1 &&
        similar(existing.message, candidate.message)
    );
    if (!isDuplicate) {
      merged.push(candidate);
    }
  }
  return merged;
}

function similar(a: string, b: string): boolean {
  const na = a.toLowerCase().slice(0, 40);
  const nb = b.toLowerCase().slice(0, 40);
  return na === nb;
}
