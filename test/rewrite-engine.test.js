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

import { proposeRewrite } from "../lib/rewrite-proposer.js";

test("requests a candidate and evaluates it without writing or executing it", async () => {
  let request;
  const result = await proposeRewrite({
    source: "export const answer = 1;\n",
    instruction: "Change the answer to 2",
    model: "test-model",
    apiKey: "test-secret",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ output_text: "export const answer = 2;\n" }) };
    },
  });
  assert.equal(request.url, "https://api.openai.com/v1/responses");
  assert.equal(request.options.headers.authorization, "Bearer test-secret");
  assert.equal(result.candidate, "export const answer = 2;\n");
  assert.equal(result.evaluation.verdict, "eligible-for-human-review");
  assert.equal(result.promotion.candidateExecuted, false);
  assert.equal(result.promotion.filesWritten, false);
  assert.equal(result.promotion.deployed, false);
});

test("fails closed when provider credentials or model are missing", async () => {
  await assert.rejects(
    proposeRewrite({ source: "x\n", instruction: "Improve it", model: "", apiKey: "" }),
    /not configured/
  );
});

test("does not expose provider response bodies on HTTP errors", async () => {
  await assert.rejects(
    proposeRewrite({
      source: "x\n",
      instruction: "Improve it",
      model: "test-model",
      apiKey: "test-secret",
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => "secret provider diagnostic" }),
    }),
    error => error.message === "AI rewrite provider returned HTTP 401" && !error.message.includes("secret")
  );
});



test("AI proposer uses evaluator feedback for a bounded refinement pass", async () => {
  const requestBodies = [];
  const candidates = ["export const answer = 2;", "export const answer = 2;\n"];
  const result = await proposeRewrite({
    source: "export const answer = 1;\n",
    instruction: "Change the answer to 2",
    model: "test-model",
    apiKey: "test-secret",
    maxIterations: 2,
    fetchImpl: async (_url, options) => {
      requestBodies.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ output_text: candidates.shift() }) };
    },
  });
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].verdict, "needs-review");
  assert.equal(result.evaluation.verdict, "eligible-for-human-review");
  assert.equal(result.converged, true);
  assert.match(requestBodies[1].input, /Evaluator feedback to address/);
  assert.equal(result.promotion.automatic, false);
});

test("AI proposer rejects more than three refinement iterations", async () => {
  await assert.rejects(
    proposeRewrite({
      source: "x\n",
      instruction: "Improve",
      model: "test-model",
      apiKey: "test-secret",
      maxIterations: 4,
      fetchImpl: async () => { throw new Error("must not call provider"); },
    }),
    /maxIterations/
  );
});
