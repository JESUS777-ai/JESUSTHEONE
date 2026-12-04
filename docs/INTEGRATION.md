# Client integration

The deployed MCP service is the shared backend. ChatGPT and Grok are clients; neither product hosts this backend process.

## MCP endpoint
Configure the remote Streamable HTTP endpoint as `https://YOUR-HOST/mcp`. Authenticate using the client-supported secret field and an HTTP Bearer authorization header. Do not put the token in browser code, public repositories, or prompts.

## Tools
- `scripture_lookup` with a reference such as `John 3:16`
- `scripture_search` with a phrase such as `be still`
- `true_system_status` when `TRUE_SYSTEM_URL` is configured

## Security
This package uses a static bearer token. If a client requires OAuth rather than a bearer header, add an OAuth layer instead of placing the bearer token in an unsupported field. Rotate credentials if exposed. The service is read-only and does not change platform permissions or hosted model behavior.