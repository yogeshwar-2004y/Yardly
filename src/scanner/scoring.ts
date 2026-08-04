import { Category, CategoryCounts, Finding, ScoreResult, Severity, SeverityCounts } from '../types';

/**
 * Deduction weights per severity. Tuned so that:
 *  - A single critical finding drops the score sharply (fail-fast signal).
 *  - Many small/low issues erode the score gradually (maintainability signal).
 * Deductions are also subject to diminishing returns per severity bucket so
 * that e.g. 50 low-severity style nits don't mathematically dominate a
 * single critical vulnerability, while still meaningfully penalizing scale.
 */
const BASE_WEIGHTS: Record<Severity, number> = {
  critical: 20,
  high: 9,
  medium: 4,
  low: 1.25
};

/** After this many findings in a severity bucket, additional findings of
 * that severity count at a reduced (diminished) weight. */
const DIMINISH_AFTER: Record<Severity, number> = {
  critical: 2,
  high: 4,
  medium: 8,
  low: 15
};
const DIMINISH_FACTOR = 0.35;

function severityDeduction(severity: Severity, countAtThisSeverity: number): number {
  const base = BASE_WEIGHTS[severity];
  const threshold = DIMINISH_AFTER[severity];
  if (countAtThisSeverity <= threshold) {
    return base;
  }
  return base * DIMINISH_FACTOR;
}

function computeSeverityCounts(findings: Finding[]): SeverityCounts {
  const counts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0, total: findings.length };
  for (const f of findings) {
    counts[f.severity]++;
  }
  return counts;
}

function computeCategoryCounts(findings: Finding[]): CategoryCounts {
  const counts: CategoryCounts = { Security: 0, Reliability: 0, Maintainability: 0, 'Code Smells': 0 };
  for (const f of findings) {
    counts[f.category]++;
  }
  return counts;
}

function gradeFor(score: number): ScoreResult['grade'] {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 65) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

/**
 * Compute the aggregate score and quality gate verdict for a set of findings.
 */
export function computeScore(findings: Finding[], threshold: number, blockOnCritical: boolean): ScoreResult {
  const severityCounts = computeSeverityCounts(findings);
  const categoryCounts = computeCategoryCounts(findings);

  // Deduct per-finding, in order encountered per severity, using diminishing
  // weights for large volumes within a single severity bucket.
  const runningCountBySeverity: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  let totalDeduction = 0;

  for (const f of findings) {
    runningCountBySeverity[f.severity]++;
    totalDeduction += severityDeduction(f.severity, runningCountBySeverity[f.severity]);
  }

  const rawScore = 100 - totalDeduction;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  const gateReasons: string[] = [];
  if (score < threshold) {
    gateReasons.push(`Score ${score} is below the required threshold of ${threshold}.`);
  }
  if (blockOnCritical && severityCounts.critical > 0) {
    gateReasons.push(
      `${severityCounts.critical} critical severity finding${severityCounts.critical === 1 ? '' : 's'} must be resolved.`
    );
  }

  const gateStatus = gateReasons.length === 0 ? 'PASS' : 'FAIL';

  return {
    score,
    grade: gradeFor(score),
    gateStatus,
    gateReasons,
    threshold,
    severityCounts,
    categoryCounts
  };
}

/** Utility: sort findings for stable, predictable UI display —
 * most severe first, then by file, then by line. */
export function sortFindings(findings: Finding[]): Finding[] {
  const severityRank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return [...findings].sort((a, b) => {
    if (severityRank[a.severity] !== severityRank[b.severity]) {
      return severityRank[a.severity] - severityRank[b.severity];
    }
    if (a.file !== b.file) {
      return a.file.localeCompare(b.file);
    }
    return a.line - b.line;
  });
}

export const CATEGORY_LIST: Category[] = ['Security', 'Reliability', 'Maintainability', 'Code Smells'];
