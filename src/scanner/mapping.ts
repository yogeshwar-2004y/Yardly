import { Category, Severity } from '../types';

/**
 * Semgrep natively reports only INFO / WARNING / ERROR. We refine that into
 * our four-tier severity model (critical/high/medium/low) using additional
 * signal from rule metadata: OWASP/CWE tags, confidence, and impact/likelihood
 * hints that many community and Pro rulesets attach under `extra.metadata`.
 */
export function mapSemgrepSeverity(rawSeverity: string, metadata: Record<string, unknown> | undefined): Severity {
  const meta = metadata ?? {};
  const confidence = String(meta['confidence'] ?? '').toUpperCase();
  const impact = String(meta['impact'] ?? '').toUpperCase();
  const likelihood = String(meta['likelihood'] ?? '').toUpperCase();
  const owasp = meta['owasp'];
  const cwe = meta['cwe'];
  const hasSecurityTag = Boolean(owasp || cwe);

  const upper = rawSeverity.toUpperCase();

  // Strong signal: security-tagged rule, ERROR level, high confidence/impact
  // => treat as critical (e.g. SQLi, RCE, hardcoded secrets, SSRF).
  if (upper === 'ERROR' && hasSecurityTag && (confidence === 'HIGH' || impact === 'HIGH' || likelihood === 'HIGH')) {
    return 'critical';
  }

  switch (upper) {
    case 'ERROR':
      return hasSecurityTag ? 'high' : 'high';
    case 'WARNING':
      return 'medium';
    case 'INFO':
      return 'low';
    default:
      return 'medium';
  }
}

/**
 * Maps a Semgrep rule's metadata.category (and OWASP/CWE presence) into our
 * four report categories: Security, Reliability, Maintainability, Code Smells.
 */
export function mapCategory(metadata: Record<string, unknown> | undefined): Category {
  const meta = metadata ?? {};
  const rawCategory = String(meta['category'] ?? '').toLowerCase();
  const hasSecurityTag = Boolean(meta['owasp'] || meta['cwe']);

  if (rawCategory.includes('security') || hasSecurityTag) {
    return 'Security';
  }
  if (rawCategory.includes('correctness') || rawCategory.includes('bug') || rawCategory.includes('reliability')) {
    return 'Reliability';
  }
  if (rawCategory.includes('maintainability') || rawCategory.includes('performance')) {
    return 'Maintainability';
  }
  // best-practice, style, portability, compatibility, unknown -> Code Smells
  return 'Code Smells';
}

/**
 * Builds a specific, actionable remediation tip. Prefers the rule's own
 * authored guidance (message / fix / references) and falls back to a
 * category-driven generic tip when nothing more specific is available.
 */
export function buildTip(params: {
  message: string;
  category: Category;
  severity: Severity;
  fix?: string;
  references?: string[];
}): string {
  const { message, category, fix, references } = params;

  if (fix && fix.trim().length > 0) {
    return `Apply the suggested fix: ${fix.trim()}`;
  }

  // Extract the most actionable sentence from the rule message, if any.
  const sentences = message.split(/(?<=[.!?])\s+/).filter(Boolean);
  const actionable = sentences.find((s) =>
    /\b(use|avoid|replace|sanitize|escape|validate|parameterize|upgrade|remove|disable|enable|set|add|ensure)\b/i.test(
      s
    )
  );
  if (actionable) {
    return actionable.trim();
  }

  const refHint = references && references.length > 0 ? ` See ${references[0]} for details.` : '';

  switch (category) {
    case 'Security':
      return `Review this code path for untrusted input handling; validate/sanitize input and follow the principle of least privilege.${refHint}`;
    case 'Reliability':
      return `This pattern can cause incorrect behavior at runtime; add explicit handling for this case and cover it with a test.${refHint}`;
    case 'Maintainability':
      return `Refactor this section to reduce complexity/duplication and improve long-term readability.${refHint}`;
    default:
      return `Align this code with your team's style/best-practice conventions to reduce review friction.${refHint}`;
  }
}

/** Extracts CWE/OWASP reference strings from Semgrep rule metadata. */
export function extractReferences(metadata: Record<string, unknown> | undefined): string[] {
  const meta = metadata ?? {};
  const refs: string[] = [];
  const cwe = meta['cwe'];
  const owasp = meta['owasp'];
  const references = meta['references'];

  const pushAll = (v: unknown) => {
    if (Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === 'string') refs.push(item);
      }
    } else if (typeof v === 'string') {
      refs.push(v);
    }
  };

  pushAll(cwe);
  pushAll(owasp);
  pushAll(references);
  return refs;
}
