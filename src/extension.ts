import * as vscode from 'vscode';
import { runScan } from './scanner/resultAggregator';
import { computeScore, sortFindings } from './scanner/scoring';
import { DiagnosticsManager } from './diagnostics/diagnosticsManager';
import { StatusBarManager } from './statusBar/statusBarManager';
import { DashboardPanel } from './webview/dashboardPanel';
import { installPreCommitHook } from './hooks/hookInstaller';
import { writeProjectConfig } from './hooks/projectConfig';
import { getAutoScanOnSave, getProjectConfig, setAutoScanOnSave, setScoreThreshold } from './utils/config';
import { logger } from './utils/logger';
import { ScanReport } from './types';

let diagnosticsManager: DiagnosticsManager;
let statusBarManager: StatusBarManager;
let outputChannel: vscode.OutputChannel;
let isScanning = false;
let lastReport: ScanReport | undefined;

export function activate(context: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel('Code Guardian');
  logger.attachSink((line) => outputChannel.appendLine(line));
  logger.info('Code Guardian activating...');

  diagnosticsManager = new DiagnosticsManager();
  statusBarManager = new StatusBarManager();

  context.subscriptions.push(outputChannel, diagnosticsManager, statusBarManager);

  // ------------------------------------------------------------------
  // Commands
  // ------------------------------------------------------------------
  context.subscriptions.push(
    vscode.commands.registerCommand('codeGuardian.runFullScan', () => runFullScan(context)),
    vscode.commands.registerCommand('codeGuardian.openDashboard', () => openDashboard(context)),
    vscode.commands.registerCommand('codeGuardian.toggleAutoScan', toggleAutoScan),
    vscode.commands.registerCommand('codeGuardian.setThreshold', promptSetThreshold),
    vscode.commands.registerCommand('codeGuardian.installHook', () => installHookForWorkspace(context, true))
  );

  // ------------------------------------------------------------------
  // Auto-scan on save
  // ------------------------------------------------------------------
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (getAutoScanOnSave() && doc.uri.scheme === 'file') {
        void runFullScan(context, { targets: [doc.uri.fsPath], silent: false });
      }
    })
  );

  // ------------------------------------------------------------------
  // Keep the hook-readable project config file in sync with settings.
  // ------------------------------------------------------------------
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('codeGuardian')) {
        syncProjectConfigToDisk();
      }
    })
  );

  // ------------------------------------------------------------------
  // On activation: sync config, and silently install/refresh the
  // pre-commit hook in any open Git repository so protection is active
  // by default without requiring a manual step.
  // ------------------------------------------------------------------
  syncProjectConfigToDisk();
  void installHookForWorkspace(context, false);

  logger.info('Code Guardian activated.');
}

export function deactivate(): void {
  logger.info('Code Guardian deactivating.');
}

// ==========================================================================
// Core actions
// ==========================================================================

function getWorkspaceRoot(): string | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) return undefined;
  return folders[0].uri.fsPath;
}

function syncProjectConfigToDisk(): void {
  const root = getWorkspaceRoot();
  if (!root) return;
  writeProjectConfig(root, getProjectConfig());
}

interface RunFullScanOptions {
  /** Restrict the scan to specific files instead of the whole workspace. */
  targets?: string[];
  /** If true, does not steal focus by opening the dashboard. */
  silent?: boolean;
}

async function runFullScan(context: vscode.ExtensionContext, options: RunFullScanOptions = {}): Promise<void> {
  const root = getWorkspaceRoot();
  if (!root) {
    void vscode.window.showWarningMessage('Code Guardian: open a folder/workspace before running a scan.');
    return;
  }

  if (isScanning) {
    void vscode.window.showInformationMessage('Code Guardian: a scan is already running.');
    return;
  }
  isScanning = true;

  const dashboard = options.silent ? DashboardPanel.current : openDashboard(context);
  dashboard?.showLoading(
    options.targets && options.targets.length === 1
      ? `Analyzing ${options.targets[0].split(/[\\/]/).pop()}…`
      : 'Analyzing your project — this can take a moment on first run…'
  );
  statusBarManager.setScanning();
  syncProjectConfigToDisk();

  try {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Code Guardian: scanning…',
        cancellable: false
      },
      async (progress) => {
        progress.report({ message: 'Running Semgrep…' });
        const config = getProjectConfig();
        const report = await runScan({ workspaceRoot: root, config, targets: options.targets });
        lastReport = report;

        if (report.toolMissing) {
          statusBarManager.setError(report.errors[0] ?? 'Semgrep not available');
          dashboard?.showReport(report);
          diagnosticsManager.clear();
          void vscode.window.showWarningMessage(
            'Code Guardian: Semgrep is not installed. Run "pip install semgrep" and try again.',
            'Open Docs'
          ).then((choice) => {
            if (choice === 'Open Docs') {
              void vscode.env.openExternal(vscode.Uri.parse('https://semgrep.dev/docs/getting-started/'));
            }
          });
          return;
        }

        // For single-file (save-triggered) scans, merge new findings into the
        // existing diagnostics/report rather than discarding whole-project
        // context, so the dashboard doesn't appear to "forget" other files.
        const mergedReport = options.targets ? mergeIntoLastFullReport(report, options.targets) : report;
        lastReport = mergedReport;

        diagnosticsManager.update(mergedReport.findings);
        statusBarManager.setScore(mergedReport.score);
        dashboard?.showReport(mergedReport);

        if (mergedReport.errors.length > 0) {
          logger.warn(`Scan completed with warnings: ${mergedReport.errors.join(' | ')}`);
        }

        if (!options.silent) {
          const gatePass = mergedReport.score.gateStatus === 'PASS';
          const icon = gatePass ? '✅' : '⚠️';
          void vscode.window.showInformationMessage(
            `${icon} Code Guardian: score ${mergedReport.score.score}/100 — Quality gate ${mergedReport.score.gateStatus}.`
          );
        }
      }
    );
  } catch (e) {
    const message = `Scan failed: ${(e as Error).message}`;
    logger.error(message);
    statusBarManager.setError(message);
    dashboard?.showError(message);
    void vscode.window.showErrorMessage(`Code Guardian: ${message}`);
  } finally {
    isScanning = false;
  }
}

/** When a save-triggered single-file scan runs, we don't want it to look
 * like the rest of the project has zero findings. We merge the fresh
 * per-file findings into whatever the last full report contained. */
function mergeIntoLastFullReport(freshReport: ScanReport, targets: string[]): ScanReport {
  if (!lastReport) return freshReport;

  const targetSet = new Set(targets);
  const retained = lastReport.findings.filter((f) => !targetSet.has(f.file));
  const combinedFindings = [...retained, ...freshReport.findings];

  // Recompute score/gate over the combined finding set using the same config.
  const config = getProjectConfig();
  const sorted = sortFindings(combinedFindings);
  const score = computeScore(sorted, config.scoreThreshold, config.blockOnCritical);

  return {
    ...freshReport,
    findings: sorted,
    score
  };
}

function openDashboard(context: vscode.ExtensionContext): DashboardPanel {
  const panel = DashboardPanel.createOrShow(context.extensionUri);

  panel.onRescanRequested = () => void runFullScan(context);
  panel.onToggleAutoScanRequested = () => void toggleAutoScan();
  panel.onSetThresholdRequested = () => void promptSetThreshold();
  panel.onInstallHookRequested = () => void installHookForWorkspace(context, true);

  if (lastReport) {
    panel.showReport(lastReport);
  }

  return panel;
}

async function toggleAutoScan(): Promise<void> {
  const current = getAutoScanOnSave();
  await setAutoScanOnSave(!current);
  void vscode.window.showInformationMessage(
    `Code Guardian: auto-scan on save is now ${!current ? 'ENABLED' : 'DISABLED'}.`
  );
}

async function promptSetThreshold(): Promise<void> {
  const config = getProjectConfig();
  const input = await vscode.window.showInputBox({
    title: 'Code Guardian: Set Score Threshold',
    prompt: 'Minimum score (0-100) required to pass the quality gate and allow commits.',
    value: String(config.scoreThreshold),
    validateInput: (value) => {
      const n = Number(value);
      if (Number.isNaN(n) || n < 0 || n > 100) {
        return 'Enter a number between 0 and 100.';
      }
      return null;
    }
  });

  if (input === undefined) return; // user cancelled

  await setScoreThreshold(Number(input));
  syncProjectConfigToDisk();
  void vscode.window.showInformationMessage(`Code Guardian: score threshold set to ${input}.`);

  // Recompute the gate against the new threshold without a full re-scan.
  if (lastReport) {
    const newConfig = getProjectConfig();
    lastReport = {
      ...lastReport,
      score: computeScore(lastReport.findings, newConfig.scoreThreshold, newConfig.blockOnCritical)
    };
    statusBarManager.setScore(lastReport.score);
    DashboardPanel.current?.showReport(lastReport);
  }
}

async function installHookForWorkspace(context: vscode.ExtensionContext, interactive: boolean): Promise<void> {
  const root = getWorkspaceRoot();
  if (!root) {
    if (interactive) {
      void vscode.window.showWarningMessage('Code Guardian: open a folder/workspace to install the pre-commit hook.');
    }
    return;
  }

  syncProjectConfigToDisk();
  const result = installPreCommitHook(root, context.extensionPath);

  if (interactive) {
    if (result.success) {
      void vscode.window.showInformationMessage(`Code Guardian: ${result.message}`);
    } else {
      void vscode.window.showWarningMessage(`Code Guardian: ${result.message}`);
    }
  } else if (!result.success) {
    // Non-interactive activation-time install: log quietly, don't nag the user.
    logger.warn(`Pre-commit hook not installed automatically: ${result.message}`);
  } else {
    logger.info(result.message);
  }
}
