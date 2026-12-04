---
name: mcp-config
description: "Configure and explain MCP servers, transports (stdio and Streamable HTTP), tool definitions, and Zod schemas. Use when the user asks about MCP, Model Context Protocol, true-scripture, scripture_lookup, MCP transport, or tool schemas."
type: workflow
lifecycle: active
---

# MCP Config

Guide for Model Context Protocol servers and configuration.

## Transports

| Transport | Use case | Connection |
|-----------|----------|------------|
| Stdio | Local tools (Grok CLI, Cursor) | `node server/index.js` |
| Streamable HTTP | Hosted / remote | `https://domain/mcp` + Bearer token |

## true-scripture Tools

| Tool | Input | Purpose |
|------|-------|---------|
| `scripture_lookup` | `{ reference: string }` | WEBU passage by reference |
| `scripture_search` | `{ query: string }` | Full-text search (max 20) |
| `true_system_status` | `{}` | Check `TRUE_SYSTEM_URL/api/security` |

## Stdio Config Example

```json
{
  "mcpServers": {
    "true-scripture": {
      "command": "node",
      "args": ["/absolute/path/to/server/index.js"]
    }
  }
}
```

## HTTP Config Example

```json
{
  "mcpServers": {
    "true-scripture": {
      "url": "https://YOUR-DOMAIN/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

## Zod Input Schemas

Tools use Zod for automatic validation:

```js
inputSchema: { reference: z.string().min(2).max(100) }
```

Invalid input is rejected by the MCP SDK before the handler runs.

## Constraints

- All true-scripture tools are read-only
- Corpus must contain exactly 31,098 WEBU verses
- HTTP mode requires a strong Bearer token
- This skill documents configuration; it does not run servers
