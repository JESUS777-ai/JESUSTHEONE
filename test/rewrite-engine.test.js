import test from "node:test";
import assert from "node:assert/strict";
import { evaluateRewrite, rewritePolicy } from "../lib/rewrite-engine.js";

test("changed candidate is eligible only for human review", () => {
  const result = evaluateRewrite({ original: "export const answer = 1;\n", candidate: "export const answer = 2;\n" });
  assert.equal(result.verdict, "eligible-for-human-review");
  assert.equal(result.promotion.automatic, false);
  assert.equal(result.promotion.requiresHumanApproval, true);
});
test("blocks dynamic code execution patterns", () => {
  const result = evaluateRewrite({ original: "export const safe = true;\n", candidate: "eval(userInput);\n" });
  assert.equal(result.verdict, "blocked");
  assert.ok(result.findings.includes("security:dynamic-code-execution"));
});
test("flags placeholders and missing final newline", () => {
  const result = evaluateRewrite({ original: "const key = 'configured';\n", candidate: "const key = 'YOUR_API_KEY';" });
  assert.equal(result.verdict, "needs-review");
  assert.ok(result.findings.includes("new-placeholders"));
  assert.ok(result.findings.includes("missing-final-newline"));
});
test("empty and unchanged candidates cannot pass", () => {
  assert.equal(evaluateRewrite({ original: "x", candidate: "" }).verdict, "blocked");
  assert.equal(evaluateRewrite({ original: "x", candidate: "x" }).verdict, "needs-review");
});
test("policy requires tests and human approval", () => {
  const policy = rewritePolicy();
  assert.ok(policy.workflow.includes("human-review"));
  assert.ok(policy.safeguards.length >= 4);
  assert.ok(policy.limitations.length >= 2);
});
test("rejects unsupported formats", () => {
  assert.throws(() => evaluateRewrite({ original: "a", candidate: "b", format: "binary" }));
});
