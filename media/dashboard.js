// Code Guardian dashboard — webview client script.
// Runs inside the sandboxed VS Code webview. Communicates with the
// extension host exclusively via postMessage/acquireVsCodeApi.
(function () {
  const vscode = acquireVsCodeApi();

  /** @type {'critical'|'high'|'medium'|'low'} */
  const ACTIVE_SEVERITIES = new Set(['critical', 'high', 'medium', 'low']);
  let currentReport = null;
  let searchTerm = '';

  const el = (id) => document.getElementById(id);

  const els = {
    subtitle: el('subtitle'),
    loadingState: el('loadingState'),
    loadingMessage: el('loadingMessage'),
    emptyState: el('emptyState'),
    toolMissingState: el('toolMissingState'),
    toolMissingMessage: el('toolMissingMessage'),
    reportRoot: el('reportRoot'),
    app: el('app'),
    scoreNumber: el('scoreNumber'),
    scoreRingFg: el('scoreRingFg'),
    gradeBadge: el('gradeBadge'),
    scoreCard: el('scoreCard'),
    gateCard: el('gateCard'),
    gateStatus: el('gateStatus'),
    gateIcon: el('gateIcon'),
    gateLabel: el('gateLabel'),
    gateReasons: el('gateReasons'),
    gateThreshold: el('gateThreshold'),
    gateDuration: el('gateDuration'),
    countTotal: el('countTotal'),
    countCritical: el('countCritical'),
    countHigh: el('countHigh'),
    countMedium: el('countMedium'),
    countLow: el('countLow'),
    categoryGrid: el('categoryGrid'),
    findingsList: el('findingsList'),
    noFindingsMatch: el('noFindingsMatch'),
    searchInput: el('searchInput'),
    severityFilters: el('severityFilters'),
    warningsSection: el('warningsSection'),
    warningsList: el('warningsList')
  };

  const CIRCUMFERENCE = 2 * Math.PI * 70; // r=70 per the SVG markup

  // ---------------------------------------------------------------------
  // View state machine
  // ---------------------------------------------------------------------
  function showView(view) {
    els.loadingState.classList.toggle('hidden', view !== 'loading');
    els.emptyState.classList.toggle('hidden', view !== 'empty');
    els.toolMissingState.classList.toggle('hidden', view !== 'toolMissing');
    els.reportRoot.classList.toggle('hidden', view !== 'report');
  }

  // ---------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------
  function renderReport(report) {
    currentReport = report;
    showView('report');

    const { score } = report;
    const fileCount = new Set(report.findings.map((f) => f.file)).size;
    els.subtitle.textContent = `Last scan: ${new Date(report.generatedAt).toLocaleString()} · ${
      report.findings.length
    } finding(s) across ${fileCount} file(s) · ${(report.durationMs / 1000).toFixed(1)}s`;

    renderScore(score);
    renderGate(score, report.durationMs);
    renderSummary(score.severityCounts);
    renderCategories(score.categoryCounts, score.severityCounts.total);
    renderWarnings(report.errors);
    applyFiltersAndRender();
  }

  function renderScore(score) {
    els.scoreNumber.textContent = String(score.score);
    els.gradeBadge.textContent = `Grade ${score.grade}`;

    const offset = CIRCUMFERENCE - (CIRCUMFERENCE * score.score) / 100;
    // Force reflow so the transition animates from the previous state.
    els.scoreRingFg.style.transition = 'none';
    els.scoreRingFg.style.strokeDashoffset = String(CIRCUMFERENCE);
    void els.scoreRingFg.offsetWidth;
    els.scoreRingFg.style.transition = '';
    requestAnimationFrame(() => {
      els.scoreRingFg.style.strokeDashoffset = String(offset);
    });

    els.app.classList.remove('score-good', 'score-warn', 'score-bad');
    if (score.score >= 80) {
      els.app.classList.add('score-good');
    } else if (score.score >= 50) {
      els.app.classList.add('score-warn');
    } else {
      els.app.classList.add('score-bad');
    }
  }

  function renderGate(score, durationMs) {
    const pass = score.gateStatus === 'PASS';
    els.gateStatus.parentElement.classList.remove('gate-pass', 'gate-fail');
    els.gateStatus.parentElement.classList.add(pass ? 'gate-pass' : 'gate-fail');
    els.gateIcon.textContent = pass ? '✔' : '✘';
    els.gateLabel.textContent = pass ? 'Quality Gate: PASSED' : 'Quality Gate: FAILED — commit will be blocked';

    els.gateReasons.innerHTML = '';
    for (const reason of score.gateReasons) {
      const li = document.createElement('li');
      li.textContent = reason;
      els.gateReasons.appendChild(li);
    }

    els.gateThreshold.textContent = `Threshold: ${score.threshold}`;
    els.gateDuration.textContent = `Scan time: ${(durationMs / 1000).toFixed(1)}s`;
  }

  function renderSummary(counts) {
    els.countTotal.textContent = String(counts.total);
    els.countCritical.textContent = String(counts.critical);
    els.countHigh.textContent = String(counts.high);
    els.countMedium.textContent = String(counts.medium);
    els.countLow.textContent = String(counts.low);
  }

  const CATEGORY_ICONS = {
    Security: '🔒',
    Reliability: '⚙️',
    Maintainability: '🧩',
    'Code Smells': '👃'
  };

  function renderCategories(categoryCounts, total) {
    els.categoryGrid.innerHTML = '';
    for (const [name, count] of Object.entries(categoryCounts)) {
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      const card = document.createElement('div');
      card.className = `category-card cat-${name.replace(/\s+/g, '')}`;
      card.innerHTML = `
        <div class="category-card-head">
          <span class="category-name"><span class="dot"></span>${CATEGORY_ICONS[name] || ''} ${name}</span>
          <span class="category-count">${count}</span>
        </div>
        <div class="category-bar-track">
          <div class="category-bar-fill" style="width:${pct}%"></div>
        </div>
      `;
      els.categoryGrid.appendChild(card);
    }
  }

  function renderWarnings(errors) {
    const filtered = (errors || []).filter(Boolean);
    els.warningsSection.classList.toggle('hidden', filtered.length === 0);
    els.warningsList.innerHTML = '';
    for (const e of filtered) {
      const li = document.createElement('li');
      li.textContent = e;
      els.warningsList.appendChild(li);
    }
  }

  function fileBaseName(path) {
    const parts = path.split(/[\\/]/);
    return parts[parts.length - 1];
  }

  function renderFindings(findings) {
    els.findingsList.innerHTML = '';
    els.noFindingsMatch.classList.toggle('hidden', findings.length !== 0);

    const frag = document.createDocumentFragment();
    for (const f of findings) {
      const card = document.createElement('div');
      card.className = `finding-card finding-sev-${f.severity}`;
      card.setAttribute('role', 'button');
      card.tabIndex = 0;

      card.innerHTML = `
        <span class="severity-badge ${f.severity}">${f.severity}</span>
        <div class="finding-body">
          <div class="finding-top-row">
            <span class="finding-location">${escapeHtml(fileBaseName(f.file))}:${f.line}</span>
            <span class="finding-category-tag">${escapeHtml(f.category)}</span>
            <span class="finding-rule">${escapeHtml(f.ruleId)}</span>
          </div>
          <div class="finding-message">${escapeHtml(f.message)}</div>
          <div class="finding-tip"><span class="tip-icon">💡</span><span>${escapeHtml(f.tip)}</span></div>
        </div>
      `;

      const openFinding = () => {
        vscode.postMessage({ type: 'openFinding', file: f.file, line: f.line });
      };
      card.addEventListener('click', openFinding);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openFinding();
        }
      });

      frag.appendChild(card);
    }
    els.findingsList.appendChild(frag);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applyFiltersAndRender() {
    if (!currentReport) return;
    const term = searchTerm.trim().toLowerCase();

    const filtered = currentReport.findings.filter((f) => {
      if (!ACTIVE_SEVERITIES.has(f.severity)) return false;
      if (!term) return true;
      const haystack = `${f.message} ${f.file} ${f.ruleId} ${f.category}`.toLowerCase();
      return haystack.includes(term);
    });

    renderFindings(filtered);
  }

  // ---------------------------------------------------------------------
  // User interactions
  // ---------------------------------------------------------------------
  el('btnRescan').addEventListener('click', () => vscode.postMessage({ type: 'rescan' }));
  el('btnRescanEmpty').addEventListener('click', () => vscode.postMessage({ type: 'rescan' }));
  el('btnRetry').addEventListener('click', () => vscode.postMessage({ type: 'rescan' }));
  el('btnInstallHook').addEventListener('click', () => vscode.postMessage({ type: 'installHook' }));
  el('btnThreshold').addEventListener('click', () => vscode.postMessage({ type: 'setThreshold' }));

  els.searchInput.addEventListener('input', (e) => {
    searchTerm = e.target.value;
    applyFiltersAndRender();
  });

  els.severityFilters.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    const sev = chip.dataset.severity;
    if (ACTIVE_SEVERITIES.has(sev)) {
      ACTIVE_SEVERITIES.delete(sev);
      chip.classList.remove('active');
    } else {
      ACTIVE_SEVERITIES.add(sev);
      chip.classList.add('active');
    }
    applyFiltersAndRender();
  });

  // ---------------------------------------------------------------------
  // Messages from the extension host
  // ---------------------------------------------------------------------
  window.addEventListener('message', (event) => {
    const message = event.data;
    switch (message.type) {
      case 'loading':
        showView('loading');
        els.loadingMessage.textContent = message.message || 'Scanning your project…';
        break;
      case 'report':
        if (message.payload.toolMissing) {
          showView('toolMissing');
          els.toolMissingMessage.textContent =
            (message.payload.errors && message.payload.errors[0]) ||
            'Semgrep could not be found. Install it and retry.';
        } else {
          renderReport(message.payload);
        }
        break;
      case 'error':
        showView('toolMissing');
        els.toolMissingMessage.textContent = message.message;
        break;
    }
  });

  // Restore state if the webview was hidden/reshown (retainContextWhenHidden).
  const previousState = vscode.getState();
  if (previousState && previousState.report) {
    renderReport(previousState.report);
  } else {
    showView('empty');
  }

  // Persist the latest report into webview state for instant restore.
  window.addEventListener('message', (event) => {
    if (event.data.type === 'report' && !event.data.payload.toolMissing) {
      vscode.setState({ report: event.data.payload });
    }
  });

  // Tell the extension host we're ready to receive the current report.
  vscode.postMessage({ type: 'ready' });
})();
