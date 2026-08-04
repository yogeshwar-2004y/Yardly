import * as vscode from 'vscode';
import { Finding, Severity } from '../types';

const SEVERITY_TO_VSCODE: Record<Severity, vscode.DiagnosticSeverity> = {
  critical: vscode.DiagnosticSeverity.Error,
  high: vscode.DiagnosticSeverity.Error,
  medium: vscode.DiagnosticSeverity.Warning,
  low: vscode.DiagnosticSeverity.Information
};

/**
 * Owns the DiagnosticCollection that renders findings natively in VS Code:
 * the Problems panel, red/yellow squiggly underlines in the editor gutter,
 * and rich hover tooltips (message + actionable tip + rule id).
 */
export class DiagnosticsManager {
  private readonly collection: vscode.DiagnosticCollection;

  constructor() {
    this.collection = vscode.languages.createDiagnosticCollection('codeGuardian');
  }

  /** Replaces all published diagnostics with the given findings, grouped by file. */
  update(findings: Finding[]): void {
    this.collection.clear();
    const byFile = new Map<string, Finding[]>();
    for (const f of findings) {
      const list = byFile.get(f.file) ?? [];
      list.push(f);
      byFile.set(f.file, list);
    }

    for (const [file, fileFindings] of byFile) {
      const uri = vscode.Uri.file(file);
      const diagnostics = fileFindings.map((f) => this.toDiagnostic(f));
      this.collection.set(uri, diagnostics);
    }
  }

  private toDiagnostic(f: Finding): vscode.Diagnostic {
    // VS Code lines/columns are 0-indexed; Semgrep/Sonar report 1-indexed.
    const startLine = Math.max(0, f.line - 1);
    const startCol = Math.max(0, f.column - 1);
    const endLine = Math.max(startLine, (f.endLine ?? f.line) - 1);
    const endCol = Math.max(startCol + 1, (f.endColumn ?? f.column + 1) - 1);

    const range = new vscode.Range(startLine, startCol, endLine, endCol);
    const diagnostic = new vscode.Diagnostic(range, `${f.message}\n💡 Tip: ${f.tip}`, SEVERITY_TO_VSCODE[f.severity]);
    diagnostic.source = `Code Guardian (${f.source})`;
    diagnostic.code = f.ruleId;
    return diagnostic;
  }

  clear(): void {
    this.collection.clear();
  }

  dispose(): void {
    this.collection.dispose();
  }
}
