# TRUE System Unified MCP v1.1.0

Read-only Scripture and TRUE System status tools exposed through MCP Streamable HTTP.

## Included tools
- `scripture_lookup` — look up a Bible passage by reference.
- `scripture_search` — search the bundled World English Bible Updated (WEBU) corpus.
- `true_system_status` — read the configured TRUE System `/api/security` endpoint.

## Local verification
```sh
npm install
npm run verify:corpus
npm test
MCP_AUTH_TOKEN="$(openssl rand -hex 32)" PUBLIC_BASE_URL="http://localhost:3000" node server/http.js
```

Health endpoint: `/health`. MCP endpoint: `/mcp`.

## Deploy
Use Railway or another persistent Node.js 20+ host. Set `MCP_AUTH_TOKEN` and `PUBLIC_BASE_URL` as encrypted environment variables. Keep the service behind HTTPS and set the health check path to `/health`.

The server fails closed when the bearer token is missing. Never set `MCP_AUTH_DISABLED=true` in production. The service is read-only and does not modify ChatGPT, Grok, or their hosted runtimes.

See [client integration](docs/INTEGRATION.md).