/**
 * Guarded evaluator for model-proposed rewrites.
 * Never executes candidate code, writes files, or deploys changes.
 */
const DANGEROUS = [
  ["dynamic-code-execution", /\b(eval|Function)\s*\(/],
  ["shell-execution", /\b(child_process|execSync|spawnSync)\b/],
  ["credential-exfiltration-risk", /\b(process\.env|localStorage|document\.cookie)\b.*\b(fetch|axios|https?:\/\/)/i],
  ["disabled-authentication", /AUTH_DISABLED\s*=\s*true|auth\s*:\s*["']disabled["']/i],
  ["tls-verification-disabled", /rejectUnauthorized\s*:\s*false/],
];
const PLACEHOLDERS = [/TODO(?::|\b)/i, /FIXME(?::|\b)/i, /YOUR_API_KEY|INSERT_.*_HERE|CHANGE_ME/i];

function inspect(value) {
  const source = String(value ?? "").replace(/\r\n/g, "\n");
  const lines = source.split("\n");
  return {
    characters: source.length,
    lines: lines.length,
    placeholders: PLACEHOLDERS.reduce((sum, pattern) => sum + (source.match(new RegExp(pattern.source, "gi")) ?? []).length, 0),
    dangerousFindings: DANGEROUS.filter(([, pattern]) => pattern.test(source)).map(([name]) => name),
    hasFinalNewline: source.endsWith("\n"),
    hasTrailingWhitespace: lines.some(line => /[ \t]+$/.test(line)),
  };
}

export function evaluateRewrite({ original, candidate, format = "code", criteria = [] }) {
  if (typeof original !== "string" || typeof candidate !== "string") throw new TypeError("original and candidate must be strings");
  if (!["code", "text"].includes(format)) throw new TypeError("format must be 'code' or 'text'");
  const before = inspect(original), after = inspect(candidate), findings = [];
  if (!candidate.trim()) findings.push("empty-candidate");
  if (candidate === original) findings.push("no-change");
  findings.push(...after.dangerousFindings.map(name => "security:" + name));
  if (after.placeholders > before.placeholders) findings.push("new-placeholders");
  if (after.characters > Math.max(500_000, before.characters * 5)) findings.push("unexpected-size-growth");
  if (format === "code" && !after.hasFinalNewline) findings.push("missing-final-newline");

  const checks = [
    { name: "non-empty", passed: candidate.trim().length > 0 },
    { name: "changed", passed: candidate !== original },
    { name: "no-new-placeholders", passed: after.placeholders <= before.placeholders },
    { name: "no-known-dangerous-patterns", passed: after.dangerousFindings.length === 0 },
    { name: "bounded-size", passed: after.characters <= Math.max(500_000, before.characters * 5) },
    ...(format === "code" ? [{ name: "final-newline", passed: after.hasFinalNewline }] : []),
  ];
  const score = Math.round(checks.filter(item => item.passed).length / checks.length * 100);
  const blocked = findings.some(item => item.startsWith("security:") || ["empty-candidate", "unexpected-size-growth"].includes(item));
  return {
    engine: "TRUE Adaptive Rewrite Engine", version: "1.2.0", score,
    verdict: blocked ? "blocked" : findings.length ? "needs-review" : "eligible-for-human-review",
    findings, checks, criteria: criteria.slice(0, 20), before, after,
    promotion: { automatic: false, requiresHumanApproval: true, requiresExternalTests: true, executesCandidate: false, writesFiles: false, deploys: false },
  };
}

export function rewritePolicy() {
  return {
    version: "1.2.0",
    workflow: ["inspect", "propose", "evaluate", "run-tests", "human-review", "promote"],
    safeguards: [
      "Candidate code is never executed by the evaluator",
      "No automatic file writes or deployments",
      "Known risky patterns block promotion",
      "External unit, integration, security, and regression tests are required",
      "Keep a rollback-capable prior release",
    ],
    limitations: [
      "Static pattern checks are not a substitute for a security audit",
      "The evaluator scores proposals; the separate AI adapter requests candidates from the configured model",
      "A passing score does not prove semantic correctness",
    ],
  };
}
