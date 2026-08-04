import { spawn } from 'child_process';
import * as path from 'path';
import { Finding } from '../types';
import { buildTip, extractReferences, mapCategory, mapSemgrepSeverity } from './mapping';
import { logger } from '../utils/logger';

export interface SemgrepOptions {
  semgrepPath: string;
  config: string;
  cwd: string;
  /** Absolute paths to restrict the scan to (single-file scans, etc). If empty, scans the whole cwd. */
  targets?: string[];
  excludePatterns: string[];
  timeoutSeconds: number;
}

export interface RunResult {
  findings: Finding[];
  raw: unknown;
  errors: string[];
  missing: boolean;
}

interface SemgrepRawResult {
  check_id: string;
  path: string;
  start: { line: number; col: number };
  end: { line: number; col: number };
  extra: {
    message: string;
    severity: string;
    metadata?: Record<string, unknown>;
    fix?: string;
    lines?: string;
  };
}

interface SemgrepOutput {
  results: SemgrepRawResult[];
  errors?: Array<{ message?: string; long_msg?: string }>;
}

/**
 * Runs Semgrep against the given cwd/targets and returns normalized findings.
 * Never throws for "semgrep not installed" or "scan failed" — instead
 * returns a RunResult describing the problem so callers can render a
 * graceful, actionable error state instead of crashing.
 */
export function runSemgrep(options: SemgrepOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    const args = ['--config', options.config, '--json', '--quiet', '--no-git-ignore'];

    // Semgrep's registry-backed "auto" config requires anonymous metrics to
    // remain enabled (it refuses to run otherwise). For any explicit,
    // non-registry config (a local ruleset path, "p/ci", etc.) we disable
    // metrics for privacy, since no registry call is being made on our behalf.
    if (options.config !== 'auto') {
      args.push('--metrics=off');
    }

    for (const pattern of options.excludePatterns) {
      args.push('--exclude', pattern);
    }

    const targets = options.targets && options.targets.length > 0 ? options.targets : ['.'];
    args.push(...targets);

    logger.info(`Running: ${options.semgrepPath} ${args.join(' ')} (cwd=${options.cwd})`);

    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = spawn(options.semgrepPath, args, {
      cwd: options.cwd,
      shell: process.platform === 'win32'
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve({
          findings: [],
          raw: null,
          errors: [`Semgrep scan timed out after ${options.timeoutSeconds}s.`],
          missing: false
        });
      }
    }, options.timeoutSeconds * 1000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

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
            ? `Semgrep executable not found at "${options.semgrepPath}". Install it with "pip install semgrep" or "brew install semgrep", or set codeGuardian.semgrepPath.`
            : `Failed to launch Semgrep: ${err.message}`
        ],
        missing
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      // Semgrep exits non-zero when findings exist (that's expected) — only
      // treat it as a hard failure if we got no parseable JSON at all.
      let parsed: SemgrepOutput | null = null;
      try {
        parsed = JSON.parse(stdout) as SemgrepOutput;
      } catch {
        parsed = null;
      }

      if (!parsed) {
        resolve({
          findings: [],
          raw: null,
          errors: [
            `Semgrep did not return valid JSON (exit code ${code}). ${stderr.trim().slice(0, 500)}`
          ],
          missing: false
        });
        return;
      }

      const findings: Finding[] = [];
      for (const r of parsed.results) {
        const metadata = r.extra.metadata ?? {};
        const category = mapCategory(metadata);
        const severity = mapSemgrepSeverity(r.extra.severity, metadata);
        const references = extractReferences(metadata);
        const absFile = path.isAbsolute(r.path) ? r.path : path.join(options.cwd, r.path);

        findings.push({
          id: `semgrep:${r.check_id}:${absFile}:${r.start.line}:${r.start.col}`,
          source: 'semgrep',
          ruleId: r.check_id,
          severity,
          category,
          message: r.extra.message.trim(),
          file: absFile,
          line: r.start.line,
          column: r.start.col,
          endLine: r.end.line,
          endColumn: r.end.col,
          tip: buildTip({ message: r.extra.message, category, severity, fix: r.extra.fix, references }),
          references
        });
      }

      const errors = (parsed.errors ?? [])
        .map((e) => e.long_msg || e.message)
        .filter((m): m is string => Boolean(m));

      resolve({ findings, raw: parsed, errors, missing: false });
    });
  });
}

/** Quick availability probe used by the UI to show helpful setup guidance. */
export function checkSemgrepAvailable(semgrepPath: string): Promise<{ available: boolean; version?: string }> {
  return new Promise((resolve) => {
    const child = spawn(semgrepPath, ['--version'], { shell: process.platform === 'win32' });
    let out = '';
    child.stdout?.on('data', (c) => (out += c.toString()));
    child.on('error', () => resolve({ available: false }));
    child.on('close', (code) => {
      resolve({ available: code === 0, version: out.trim() || undefined });
    });
  });
}
