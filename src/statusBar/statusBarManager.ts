import * as vscode from 'vscode';
import { ScoreResult } from '../types';

/**
 * A single status bar item that always reflects the most recent scan's
 * score. Uses VS Code's built-in status-bar warning/error background colors
 * (the only backgrounds the API allows) to reinforce the same red/yellow/green
 * language used throughout the dashboard, and shows a rich tooltip with a
 * severity breakdown on hover.
 */
export class StatusBarManager {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.item.command = 'codeGuardian.openDashboard';
    this.setIdle();
    this.item.show();
  }

  setIdle(): void {
    this.item.text = '$(shield) Code Guardian';
    this.item.tooltip = 'Code Guardian — click to run a scan and open the dashboard';
    this.item.backgroundColor = undefined;
  }

  setScanning(): void {
    this.item.text = '$(sync~spin) Scanning...';
    this.item.tooltip = 'Code Guardian is analyzing your project';
    this.item.backgroundColor = undefined;
  }

  setScore(score: ScoreResult): void {
    const icon = score.score >= 80 ? '$(pass-filled)' : score.score >= 50 ? '$(warning)' : '$(error)';
    this.item.text = `${icon} Guardian: ${score.score}/100`;

    if (score.score < 50) {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    } else if (score.score < 80) {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
      this.item.backgroundColor = undefined;
    }

    const c = score.severityCounts;
    const gate = score.gateStatus === 'PASS' ? '✔ Quality gate: PASS' : '✘ Quality gate: FAIL';
    this.item.tooltip = new vscode.MarkdownString(
      [
        `**Code Guardian Score: ${score.score}/100 (Grade ${score.grade})**`,
        '',
        gate,
        '',
        `Critical: ${c.critical} · High: ${c.high} · Medium: ${c.medium} · Low: ${c.low}`,
        '',
        '_Click to open the full dashboard._'
      ].join('\n')
    );
  }

  setError(message: string): void {
    this.item.text = '$(error) Guardian: error';
    this.item.tooltip = message;
    this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
  }

  dispose(): void {
    this.item.dispose();
  }
}
