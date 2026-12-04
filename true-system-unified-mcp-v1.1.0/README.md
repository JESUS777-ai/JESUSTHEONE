# TRUE System + Scripture MCP — unified build

A single remote Streamable HTTP MCP service consolidating the uploaded Scripture deployment and Grok bundle. It exposes read-only tools to compatible clients:

- `scripture_lookup` — WEBU passage lookup by reference.
- `scripture_search` — WEBU full-text search (up to 20 matches).
- `true_system_status` — bounded GET request to the configured TRUE System `/api/security` endpoint.

The bundled dataset is the World English Bible Updated (WEBU), expected to contain exactly 31,098 verse records. Its wording and edition label are preserved.

## Security changes in this build

- Removed the startup behavior that printed an auto-generated bearer token to stderr.
- Startup now fails closed when `MCP_AUTH_TOKEN` is missing.
- Production startup rejects `MCP_AUTH_DISABLED=true`.
- Corpus is validated and loaded once at startup rather than reparsed on every tool call.
- No shell execution, arbitrary file writes, credential access, or remote code execution tools are exposed.

## Run locally

Requires Node.js 20+.

```bash
npm install
cp .env.example .env
# Set MCP_AUTH_TOKEN to output of: openssl rand -hex 32
npm run verify:corpus
npm test
MCP_AUTH_TOKEN='YOUR_LONG_RANDOM_SECRET' PUBLIC_BASE_URL='http://localhost:3000' node server/http.js
```

For local-only development without auth, set `MCP_AUTH_DISABLED=true` and `NODE_ENV=development`. Never do this in production.

## Deploy

A persistent Node.js host (for example Railway or a container host) is appropriate for this server. Configure `MCP_AUTH_TOKEN`, `PUBLIC_BASE_URL`, and optionally `TRUE_SYSTEM_URL` as encrypted environment variables. Use HTTPS, enable platform health checks at `/health`, and restrict access to deployment settings.

The service does not run inside ChatGPT.com or Grok.com. Those products can connect as clients only where their current MCP/custom-connector features permit. See [client integration](docs/INTEGRATION.md).

## Autonomous operation boundary

The service can remain running under a process supervisor and be restarted after failure. It does not recursively rewrite its own source, grant itself credentials, bypass platform authorization, or modify either AI platform. Updates are versioned and tested before deployment.
