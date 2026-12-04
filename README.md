# JESUSTHEONE — TRUE System Scripture MCP

Version 1.2.0 adds a guarded AI-assisted rewrite proposal and evaluation layer to the Scripture MCP service.

## Capabilities

- `scripture_lookup`: read-only lookup in the bundled WEBU Scripture corpus.
- `scripture_search`: read-only phrase search in the bundled corpus.
- `true_system_status`: read-only check of the configured TRUE System security endpoint.
- `rewrite_propose`: ask the configured OpenAI model for a rewrite candidate, score it, and optionally refine it using evaluator feedback for up to three bounded iterations.
- `rewrite_evaluate`: statically evaluate a proposed text/code rewrite.
- `rewrite_policy`: return the rewrite workflow and safety requirements.

## Rewrite safety model

The proposal tool can ask a configured OpenAI model to generate a candidate, and the evaluator checks it. Neither tool executes candidate code, writes files, changes model weights, or deploys releases. It checks proposed changes for a small set of risky patterns, new placeholders, empty/no-op candidates, excessive size growth, and missing final newlines.

The proposal adapter requires both `OPENAI_API_KEY` and `OPENAI_MODEL` at runtime. The Railway services currently do not expose those variables, so AI proposal generation will remain unavailable until the owner configures them securely. A passing result means only that a candidate is eligible for human review. It is not proof of correctness or security. Run unit, integration, regression, and security tests; inspect the diff; obtain human approval; and retain a rollback path before promotion.

## Setup

- Node.js 22 or newer recommended.
- Install dependencies with `npm install`.
- Install/verify the Scripture corpus with `npm run install:scripture`.
- Run tests with `npm test`.
- Start the HTTP MCP server with `npm run start:http`.

## Runtime configuration

- `MCP_AUTH_TOKEN`: required bearer token in production.
- `MCP_AUTH_TOKENS`: optional comma-separated additional tokens.
- `MCP_AUTH_DISABLED=true`: local development only; never use in production.
- `PUBLIC_BASE_URL`: externally reachable service base URL.
- `TRUE_SYSTEM_URL`: optional URL used by the read-only status tool.
- `OPENAI_API_KEY`: server-side secret required by `rewrite_propose`.
- `OPENAI_MODEL`: model identifier enabled for the API key; required by `rewrite_propose`.
- `PORT`: HTTP listen port.

Never commit credentials or expose bearer tokens in logs or client-side code.

## HTTP endpoints

- `GET /health`: health and enabled-tool summary.
- `POST /mcp` (and supported MCP transport methods): authenticated MCP endpoint.
- `/.well-known/oauth-protected-resource`: protected-resource metadata.

## Release process

Changes are developed on a branch and reviewed before promotion. A green test suite, security review, human approval, and a rollback plan are required. The rewrite evaluator intentionally cannot promote or deploy code on its own.
