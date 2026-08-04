import * as vscode from 'vscode';
import { ProjectConfig } from '../types';

/** Reads the current `codeGuardian.*` settings into a plain ProjectConfig. */
export function getProjectConfig(): ProjectConfig {
  const cfg = vscode.workspace.getConfiguration('codeGuardian');
  return {
    scoreThreshold: cfg.get<number>('scoreThreshold', 80),
    blockOnCritical: cfg.get<boolean>('blockOnCritical', true),
    semgrepPath: cfg.get<string>('semgrepPath', 'semgrep'),
    semgrepConfig: cfg.get<string>('semgrepConfig', 'auto'),
    useSonarScanner: cfg.get<boolean>('useSonarScanner', false),
    sonarScannerPath: cfg.get<string>('sonarScannerPath', 'sonar-scanner'),
    excludePatterns: cfg.get<string[]>('excludePatterns', [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/build/**',
      '**/.git/**'
    ]),
    scanTimeoutSeconds: cfg.get<number>('scanTimeoutSeconds', 180)
  };
}

export function getAutoScanOnSave(): boolean {
  return vscode.workspace.getConfiguration('codeGuardian').get<boolean>('autoScanOnSave', false);
}

export async function setAutoScanOnSave(value: boolean): Promise<void> {
  await vscode.workspace
    .getConfiguration('codeGuardian')
    .update('autoScanOnSave', value, vscode.ConfigurationTarget.Workspace);
}

export async function setScoreThreshold(value: number): Promise<void> {
  await vscode.workspace
    .getConfiguration('codeGuardian')
    .update('scoreThreshold', value, vscode.ConfigurationTarget.Workspace);
}
