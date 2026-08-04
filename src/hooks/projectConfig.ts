import * as fs from 'fs';
import * as path from 'path';
import { ProjectConfig } from '../types';
import { logger } from '../utils/logger';

const CONFIG_DIR = '.codeguardian';
const CONFIG_FILE = 'config.json';

/** Writes the current settings to <workspaceRoot>/.codeguardian/config.json
 * so the pre-commit hook's standalone CLI can read them without depending
 * on the VS Code extension host. Called on activation and whenever
 * relevant settings change. */
export function writeProjectConfig(workspaceRoot: string, config: ProjectConfig): void {
  const dir = path.join(workspaceRoot, CONFIG_DIR);
  const file = path.join(dir, CONFIG_FILE);
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(file, JSON.stringify(config, null, 2), 'utf-8');
    ensureGitignoreEntry(workspaceRoot);
    logger.info(`Wrote project config to ${file}`);
  } catch (e) {
    logger.error(`Failed to write project config: ${(e as Error).message}`);
  }
}

export function readProjectConfig(workspaceRoot: string, fallback: ProjectConfig): ProjectConfig {
  const file = path.join(workspaceRoot, CONFIG_DIR, CONFIG_FILE);
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      return { ...fallback, ...parsed };
    }
  } catch {
    // fall through to fallback
  }
  return fallback;
}

/** Keeps generated scan artifacts out of version control without surprising
 * the user by silently editing a hand-maintained .gitignore beyond this
 * single, clearly-scoped entry. */
function ensureGitignoreEntry(workspaceRoot: string): void {
  const gitignorePath = path.join(workspaceRoot, '.gitignore');
  const entry = '.codeguardian/';
  try {
    let content = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf-8') : '';
    if (!content.split('\n').some((l) => l.trim() === entry)) {
      content = content.length > 0 && !content.endsWith('\n') ? content + '\n' : content;
      content += `${entry}\n`;
      fs.writeFileSync(gitignorePath, content, 'utf-8');
    }
  } catch (e) {
    logger.warn(`Could not update .gitignore: ${(e as Error).message}`);
  }
}
