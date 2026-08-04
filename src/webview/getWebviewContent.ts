import * as vscode from 'vscode';

function getNonce(): string {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

export function getWebviewContent(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'dashboard.css'));
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'dashboard.js'));
  const nonce = getNonce();

  return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';"
  />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>Code Guardian Dashboard</title>
</head>
<body>
  <div id="app" class="app">

    <!-- ============== HEADER ============== -->
    <header class="header">
      <div class="header-title">
        <span class="header-icon">🛡️</span>
        <div>
          <h1>Code Guardian</h1>
          <p class="header-subtitle" id="subtitle">No scan run yet</p>
        </div>
      </div>
      <div class="header-actions">
        <button id="btnRescan" class="btn btn-primary">
          <span class="icon">⟳</span> Run Full Scan
        </button>
        <button id="btnInstallHook" class="btn btn-ghost" title="Install/Update Git pre-commit hook">
          <span class="icon">⎇</span> Pre-commit Hook
        </button>
        <button id="btnThreshold" class="btn btn-ghost" title="Set score threshold">
          <span class="icon">⚙</span>
        </button>
      </div>
    </header>

    <!-- ============== LOADING STATE ============== -->
    <div id="loadingState" class="loading-state hidden">
      <div class="spinner"></div>
      <p id="loadingMessage">Scanning your project…</p>
      <div class="progress-track"><div class="progress-fill"></div></div>
    </div>

    <!-- ============== EMPTY STATE ============== -->
    <div id="emptyState" class="empty-state">
      <div class="empty-icon">🔍</div>
      <h2>Ready when you are</h2>
      <p>Run a full scan to generate your score, quality gate status, and a prioritized list of findings.</p>
      <button id="btnRescanEmpty" class="btn btn-primary btn-lg">
        <span class="icon">▶</span> Run Full Scan
      </button>
    </div>

    <!-- ============== TOOL MISSING STATE ============== -->
    <div id="toolMissingState" class="tool-missing-state hidden">
      <div class="empty-icon">⚠️</div>
      <h2>Semgrep not found</h2>
      <p id="toolMissingMessage">Code Guardian uses Semgrep as its primary analysis engine.</p>
      <pre class="code-block">pip install semgrep<br/># or
brew install semgrep</pre>
      <button id="btnRetry" class="btn btn-primary">
        <span class="icon">⟳</span> Retry Scan
      </button>
    </div>

    <!-- ============== MAIN REPORT ============== -->
    <main id="reportRoot" class="report-root hidden">

      <!-- Score + Gate hero -->
      <section class="hero-grid">
        <div class="score-card" id="scoreCard">
          <div class="score-ring-wrap">
            <svg class="score-ring" viewBox="0 0 160 160">
              <circle class="score-ring-bg" cx="80" cy="80" r="70"></circle>
              <circle class="score-ring-fg" id="scoreRingFg" cx="80" cy="80" r="70"></circle>
            </svg>
            <div class="score-ring-label">
              <span class="score-number" id="scoreNumber">--</span>
              <span class="score-max">/100</span>
            </div>
          </div>
          <div class="score-meta">
            <span class="grade-badge" id="gradeBadge">-</span>
            <span class="score-caption">Overall Quality Score</span>
          </div>
        </div>

        <div class="gate-card" id="gateCard">
          <div class="gate-status" id="gateStatus">
            <span class="gate-icon" id="gateIcon"></span>
            <span id="gateLabel">--</span>
          </div>
          <ul class="gate-reasons" id="gateReasons"></ul>
          <div class="gate-footer">
            <span id="gateThreshold" class="threshold-pill"></span>
            <span id="gateDuration" class="duration-pill"></span>
          </div>
        </div>
      </section>

      <!-- Summary cards -->
      <section class="summary-grid" id="summaryGrid">
        <div class="summary-card summary-total">
          <span class="summary-value" id="countTotal">0</span>
          <span class="summary-label">Total</span>
        </div>
        <div class="summary-card summary-critical">
          <span class="summary-value" id="countCritical">0</span>
          <span class="summary-label">Critical</span>
        </div>
        <div class="summary-card summary-high">
          <span class="summary-value" id="countHigh">0</span>
          <span class="summary-label">High</span>
        </div>
        <div class="summary-card summary-medium">
          <span class="summary-value" id="countMedium">0</span>
          <span class="summary-label">Medium</span>
        </div>
        <div class="summary-card summary-low">
          <span class="summary-value" id="countLow">0</span>
          <span class="summary-label">Low</span>
        </div>
      </section>

      <!-- Category breakdown -->
      <section class="category-section">
        <h3 class="section-title">Category Breakdown</h3>
        <div class="category-grid" id="categoryGrid"></div>
      </section>

      <!-- Findings -->
      <section class="findings-section">
        <div class="findings-header">
          <h3 class="section-title">Findings</h3>
          <div class="findings-controls">
            <input id="searchInput" class="search-input" type="text" placeholder="Filter by message, file, or rule id…" />
            <div class="filter-chips" id="severityFilters">
              <button class="chip chip-critical active" data-severity="critical">Critical</button>
              <button class="chip chip-high active" data-severity="high">High</button>
              <button class="chip chip-medium active" data-severity="medium">Medium</button>
              <button class="chip chip-low active" data-severity="low">Low</button>
            </div>
          </div>
        </div>
        <div class="findings-list" id="findingsList"></div>
        <div class="no-findings hidden" id="noFindingsMatch">No findings match the current filters.</div>
      </section>

      <!-- Tool errors / warnings -->
      <section class="warnings-section hidden" id="warningsSection">
        <h3 class="section-title">Warnings</h3>
        <ul id="warningsList" class="warnings-list"></ul>
      </section>
    </main>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
