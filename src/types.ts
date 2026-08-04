/**
 * Core domain types shared between the extension host, the pure scanning
 * engine, and the standalone CLI used by the Git pre-commit hook.
 *
 * IMPORTANT: This file must remain free of any `vscode` imports so it can be
 * reused verbatim by the standalone CLI (src/cli/analyzeCli.ts), which runs
 * outside the VS Code extension host (e.g. inside a Git hook).
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low';

export type Category = 'Security' | 'Reliability' | 'Maintainability' | 'Code Smells';

export type FindingSource = 'semgrep' | 'sonarscanner';

/** A single normalized issue found by any underlying engine. */
export interface Finding {
  /** Stable id: `${source}:${ruleId}:${file}:${line}:${col}` */
  id: string;
  source: FindingSource;
  ruleId: string;
  severity: Severity;
  category: Category;
  message: string;
  /** Absolute file path. */
  file: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  /** Short, specific, actionable remediation advice. */
  tip: string;
  /** CWE / OWASP references if available, for extra context. */
  references?: string[];
}

export interface SeverityCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
  total: number;
}

export interface CategoryCounts {
  Security: number;
  Reliability: number;
  Maintainability: number;
  'Code Smells': number;
}

export type QualityGateStatus = 'PASS' | 'FAIL';

export interface ScoreResult {
  /** Final score, 0-100, clamped. */
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  gateStatus: QualityGateStatus;
  gateReasons: string[];
  threshold: number;
  severityCounts: SeverityCounts;
  categoryCounts: CategoryCounts;
}

export interface ScanReport {
  generatedAt: string;
  workspaceRoot: string;
  durationMs: number;
  findings: Finding[];
  score: ScoreResult;
  toolsUsed: FindingSource[];
  errors: string[];
  /** True if the underlying scan tool(s) could not be located/run at all. */
  toolMissing: boolean;
}

/** Persisted, hook-readable project configuration written by the extension. */
export interface ProjectConfig {
  scoreThreshold: number;
  blockOnCritical: boolean;
  semgrepPath: string;
  semgrepConfig: string;
  useSonarScanner: boolean;
  sonarScannerPath: string;
  excludePatterns: string[];
  scanTimeoutSeconds: number;
}

export const DEFAULT_PROJECT_CONFIG: ProjectConfig = {
  scoreThreshold: 80,
  blockOnCritical: true,
  semgrepPath: 'semgrep',
  semgrepConfig: 'auto',
  useSonarScanner: false,
  sonarScannerPath: 'sonar-scanner',
  excludePatterns: ['**/node_modules/**', '**/dist/**', '**/out/**', '**/build/**', '**/.git/**'],
  scanTimeoutSeconds: 180
};
