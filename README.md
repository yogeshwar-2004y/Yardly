# Code Guardian

A VS Code extension that gives every commit a quality gate: multi-language
static analysis (Semgrep, optional SonarScanner), a 0–100 quality score, a
premium dashboard, native Problems-panel/editor diagnostics, a live status
bar score, and an auto-installed **Git pre-commit hook that hard-blocks
commits** when the score is too low or a critical issue is found.

## Architecture

```
code-guardian/
├── package.json                 Extension manifest: commands, settings, activation
├── tsconfig.json
├── src/
│   ├── extension.ts              Activation entry point — wires everything together
│   ├── types.ts                  Shared domain types (Finding, ScoreResult, ScanReport…)
│   ├── scanner/                  Pure, vscode-free analysis engine (shared with the CLI)
│   │   ├── semgrepRunner.ts        Spawns Semgrep, parses JSON → Finding[]
│   │   ├── sonarRunner.ts          Optional SonarScanner integration
│   │   ├── mapping.ts              Severity/category heuristics + tip synthesis
│   │   ├── scoring.ts              0–100 scoring + quality gate logic
│   │   └── resultAggregator.ts     Orchestrates engines → single ScanReport
│   ├── diagnostics/
│   │   └── diagnosticsManager.ts   Problems panel + editor squiggles + hover tips
│   ├── statusBar/
│   │   └── statusBarManager.ts     Live color-coded score in the status bar
│   ├── webview/
│   │   ├── dashboardPanel.ts       Webview panel lifecycle + messaging
│   │   └── getWebviewContent.ts    CSP-safe HTML shell
│   ├── hooks/
│   │   ├── hookInstaller.ts        Writes/updates .git/hooks/pre-commit
│   │   └── projectConfig.ts        Persists settings to .codeguardian/config.json
│   ├── cli/
│   │   └── analyzeCli.ts           Standalone CLI the Git hook invokes (no vscode dep)
│   └── utils/
│       ├── config.ts               Reads codeGuardian.* settings
│       └── logger.ts               Shared logger (Output Channel in-app, console in CLI)
└── media/
    ├── dashboard.css              Premium dashboard styling (theme-aware)
    └── dashboard.js                Dashboard client logic (render, filter, search)
```

**Key design decision:** everything under `src/scanner/`, `src/types.ts`,
and `src/cli/analyzeCli.ts` has **zero dependency on the `vscode` module**.
That's what lets the exact same scoring/parsing logic run both inside the
extension host *and* standalone inside a Git hook — so the score you see in
the dashboard and the score that blocks your commit are always identical.

## Prerequisites

- **Node.js** ≥ 18 (the extension and the pre-commit hook both run on Node)
- **Semgrep** — the primary analysis engine:
  ```bash
  pip install semgrep
  # or
  brew install semgrep
  ```
  Code Guardian detects a missing Semgrep gracefully: the dashboard shows a
  clear setup screen instead of crashing, and the pre-commit hook **allows
  commits through** (with a warning) rather than blocking developers who
  haven't installed it yet.
- **SonarScanner** (optional) — only needed if you enable
  `codeGuardian.useSonarScanner`.

## Setup & Testing (F5)

1. Open this folder in VS Code.
2. Install dependencies and compile:
   ```bash
   npm install
   npm run compile
   ```
3. Press **F5** (or Run → Start Debugging). This launches a new
   **Extension Development Host** window with Code Guardian active.
4. In that new window, open any project folder that is a Git repository
   (or run `git init` in a scratch folder with some source files).
5. Open the Command Palette (`Cmd/Ctrl+Shift+P`) and try:
   - **Code Guardian: Run Full Scan** — runs Semgrep, populates the
     dashboard, Problems panel, editor underlines, and status bar.
   - **Code Guardian: Open Dashboard** — opens the webview directly.
   - **Code Guardian: Install/Update Pre-commit Hook** — (also runs
     automatically on activation) writes `.git/hooks/pre-commit`.
   - **Code Guardian: Set Score Threshold** — change the passing score
     (default 80).
   - **Code Guardian: Toggle Auto-scan on Save** — re-scans the active file
     on every save.
6. To see the commit block in action: stage a file with an obvious issue
   (e.g. a hardcoded secret, `eval()`, string-concatenated SQL, `os.system`
   with input) and run `git commit -m "test"` from a terminal in that repo.
   If the score drops below the threshold or a critical finding exists, the
   commit is rejected with a detailed terminal report; fix the issue (or run
   `git commit --no-verify` in an emergency) to proceed.

## Configuration

All settings live under `codeGuardian.*` in VS Code settings (workspace or
user), and are also mirrored to `.codeguardian/config.json` in the repo root
so the pre-commit hook can read them outside the VS Code process:

| Setting | Default | Description |
|---|---|---|
| `codeGuardian.scoreThreshold` | `80` | Minimum score to pass the quality gate |
| `codeGuardian.blockOnCritical` | `true` | Always fail the gate if any critical finding exists |
| `codeGuardian.autoScanOnSave` | `false` | Re-scan the saved file automatically |
| `codeGuardian.semgrepPath` | `semgrep` | Path to the Semgrep executable |
| `codeGuardian.semgrepConfig` | `auto` | Semgrep `--config` value (ruleset selection) |
| `codeGuardian.useSonarScanner` | `false` | Also run `sonar-scanner` and merge issues |
| `codeGuardian.sonarScannerPath` | `sonar-scanner` | Path to the SonarScanner executable |
| `codeGuardian.excludePatterns` | node_modules/dist/out/build/.git | Glob excludes |
| `codeGuardian.scanTimeoutSeconds` | `180` | Max time before a scan is aborted |

## Scoring model

- Deductions per finding: **critical −20, high −9, medium −4, low −1.25**,
  with diminishing weight after a few findings of the same severity so
  volume doesn't unfairly swamp the score (see `scanner/scoring.ts`).
- Quality gate **fails** if the score is below the threshold, **or** if
  `blockOnCritical` is true and any critical finding exists — even at a
  perfect score otherwise.
- Grades: A ≥ 90, B ≥ 80, C ≥ 65, D ≥ 50, F < 50.

## Packaging

```bash
npm install -g @vscode/vsce
npm run compile
vsce package
```

This produces a `.vsix` you can install via
**Extensions → … → Install from VSIX**.
