import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { Finding, Severity, Category } from '../types';
import { logger } from '../utils/logger';
import { RunResult } from './semgrepRunner';

export interface SonarOptions {
  sonarScannerPath: string;
  cwd: string;
  timeoutSeconds: number;
}

const SONAR_SEVERITY_MAP: Record<string, Severity> = {
  BLOCKER: 'critical',
  CRITICAL: 'critical',
  MAJOR: 'high',
  MINOR: 'medium',
  INFO: 'low'
};

const SONAR_TYPE_TO_CATEGORY: Record<string, Category> = {
  VULNERABILITY: 'Security',
  SECURITY_HOTSPOT: 'Security',
  BUG: 'Reliability',
  CODE_SMELL: 'Code Smells'
};

interface SonarIssuesReport {
  issues: Array<{
    engineId: string;
    ruleId: string;
    severity: string;
    type: string;
    primaryLocation: {
      message: string;
      filePath: string;
      textRange?: { startLine: number; startColumn?: number; endLine?: number; endColumn?: number };
    };
  }>;
}

/**
 * Runs `sonar-scanner`. SonarScanner itself does not print machine-readable
 * issues to stdout — it uploads results to a SonarQube/SonarCloud server.
 * However, when run with local analysis mode it can produce a
 * `.scannerwork/sonar-issues.json` style report on some setups, or the
 * project may already have one from a previous CI run. We look for that
 * report and parse it; if absent, we still run the scanner (to power the
 * server-side dashboard/quality gate teams may rely on separately) and
 * report that no local issues were available to merge, rather than failing.
 */
export function runSonarScanner(options: SonarOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    let settled = false;
    logger.info(`Running: ${options.sonarScannerPath} (cwd=${options.cwd})`);

    const child = spawn(options.sonarScannerPath, [], {
      cwd: options.cwd,
      shell: process.platform === 'win32'
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve({ findings: [], raw: null, errors: [`SonarScanner timed out after ${options.timeoutSeconds}s.`], missing: false });
      }
    }, options.timeoutSeconds * 1000);

    let stderr = '';
    child.stderr?.on('data', (c) => (stderr += c.toString()));

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const missing = err.code === 'ENOENT';
      resolve({
        findings: [],
        raw: null,
        errors: [
          missing
            ? `sonar-scanner not found at "${options.sonarScannerPath}". Install it or disable codeGuardian.useSonarScanner.`
            : `Failed to launch sonar-scanner: ${err.message}`
        ],
        missing
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const findings = tryParseLocalIssuesReport(options.cwd);
      const errors: string[] = [];
      if (code !== 0) {
        errors.push(`sonar-scanner exited with code ${code}. ${stderr.trim().slice(0, 500)}`);
      }
      if (findings.length === 0) {
        errors.push(
          'No local SonarScanner issues report found to merge (results were likely published to a SonarQube/SonarCloud server instead). Semgrep results are unaffected.'
        );
      }
      resolve({ findings, raw: null, errors, missing: false });
    });
  });
}

function tryParseLocalIssuesReport(cwd: string): Finding[] {
  const candidatePaths = [
    path.join(cwd, '.scannerwork', 'sonar-issues.json'),
    path.join(cwd, '.scannerwork', 'issues-report.json')
  ];

  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      try {
        const content = JSON.parse(fs.readFileSync(p, 'utf-8')) as SonarIssuesReport;
        return (content.issues ?? []).map((issue, idx) => {
          const severity = SONAR_SEVERITY_MAP[issue.severity?.toUpperCase()] ?? 'medium';
          const category = SONAR_TYPE_TO_CATEGORY[issue.type?.toUpperCase()] ?? 'Code Smells';
          const file = path.isAbsolute(issue.primaryLocation.filePath)
            ? issue.primaryLocation.filePath
            : path.join(cwd, issue.primaryLocation.filePath);
          const line = issue.primaryLocation.textRange?.startLine ?? 1;
          const column = issue.primaryLocation.textRange?.startColumn ?? 1;
          return {
            id: `sonarscanner:${issue.ruleId}:${file}:${line}:${column}:${idx}`,
            source: 'sonarscanner' as const,
            ruleId: issue.ruleId,
            severity,
            category,
            message: issue.primaryLocation.message,
            file,
            line,
            column,
            tip: `Review this ${issue.type.toLowerCase().replace('_', ' ')} flagged by SonarScanner rule ${issue.ruleId} and address the reported condition.`,
            references: []
          };
        });
      } catch (e) {
        logger.warn(`Failed to parse SonarScanner local report at ${p}: ${(e as Error).message}`);
      }
    }
  }
  return [];
}
