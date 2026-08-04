import * as vscode from 'vscode';
import { ScanReport } from '../types';
import { getWebviewContent } from './getWebviewContent';

type OutboundMessage =
  | { type: 'loading'; message: string }
  | { type: 'report'; payload: ScanReport }
  | { type: 'error'; message: string };

interface InboundMessage {
  type: 'ready' | 'rescan' | 'openFinding' | 'toggleAutoScan' | 'setThreshold' | 'installHook';
  file?: string;
  line?: number;
}

/**
 * Singleton webview panel wrapper for the Code Guardian dashboard. Keeps a
 * single panel instance alive (revealing it if already open), forwards
 * scan reports to the UI, and wires UI actions back to extension commands.
 */
export class DashboardPanel {
  public static current: DashboardPanel | undefined;
  public static readonly viewType = 'codeGuardianDashboard';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private disposables: vscode.Disposable[] = [];
  private lastReport: ScanReport | undefined;

  /** Callbacks wired up by extension.ts so the panel can trigger real actions. */
  public onRescanRequested?: () => void;
  public onToggleAutoScanRequested?: () => void;
  public onSetThresholdRequested?: () => void;
  public onInstallHookRequested?: () => void;

  public static createOrShow(extensionUri: vscode.Uri): DashboardPanel {
    const column = vscode.window.activeTextEditor?.viewColumn;

    if (DashboardPanel.current) {
      DashboardPanel.current.panel.reveal(column);
      return DashboardPanel.current;
    }

    const panel = vscode.window.createWebviewPanel(
      DashboardPanel.viewType,
      'Code Guardian Dashboard',
      column ?? vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
      }
    );

    DashboardPanel.current = new DashboardPanel(panel, extensionUri);
    return DashboardPanel.current;
  }

  private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri) {
    this.panel = panel;
    this.extensionUri = extensionUri;

    this.panel.webview.html = getWebviewContent(this.panel.webview, this.extensionUri);

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      (message: InboundMessage) => this.handleMessage(message),
      null,
      this.disposables
    );
  }

  private handleMessage(message: InboundMessage): void {
    switch (message.type) {
      case 'ready':
        if (this.lastReport) {
          this.postMessage({ type: 'report', payload: this.lastReport });
        }
        return;
      case 'rescan':
        this.onRescanRequested?.();
        return;
      case 'toggleAutoScan':
        this.onToggleAutoScanRequested?.();
        return;
      case 'setThreshold':
        this.onSetThresholdRequested?.();
        return;
      case 'installHook':
        this.onInstallHookRequested?.();
        return;
      case 'openFinding':
        if (message.file) {
          void this.openFileAtLine(message.file, message.line ?? 1);
        }
        return;
    }
  }

  private async openFileAtLine(file: string, line: number): Promise<void> {
    try {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      const editor = await vscode.window.showTextDocument(doc, { preview: true });
      const pos = new vscode.Position(Math.max(0, line - 1), 0);
      editor.selection = new vscode.Selection(pos, pos);
      editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    } catch (e) {
      void vscode.window.showErrorMessage(`Code Guardian: could not open ${file} — ${(e as Error).message}`);
    }
  }

  showLoading(message: string): void {
    this.postMessage({ type: 'loading', message });
  }

  showReport(report: ScanReport): void {
    this.lastReport = report;
    this.postMessage({ type: 'report', payload: report });
  }

  showError(message: string): void {
    this.postMessage({ type: 'error', message });
  }

  private postMessage(message: OutboundMessage): void {
    void this.panel.webview.postMessage(message);
  }

  reveal(): void {
    this.panel.reveal();
  }

  dispose(): void {
    DashboardPanel.current = undefined;
    this.panel.dispose();
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}
