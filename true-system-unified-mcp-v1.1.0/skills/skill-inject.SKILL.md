---
name: skill-inject
description: "Inject skills, MCP servers, scripture tools, or custom instructions into the current agent session. Use when the user says 'skill inject', 'inject skill', 'load skill', 'inject scripture', 'install true system', 'inject mcp', or provides a skill/MCP package to activate."
type: workflow
lifecycle: active
---

# Skill Inject

Inject skills, MCP configurations, or content into the current session so they become immediately available.

## When to Use

Trigger on:
- "skill inject" / "inject skill" / "load this skill"
- "inject scripture" / "install true system" / "inject mcp"
- User attaches a skill directory, SKILL.md, or MCP package (zip)
- Requests to activate a local or remote MCP server

## Injection Workflow

1. **Identify the target**
   - Skill directory or SKILL.md path
   - MCP config (command + args, or URL + headers)
   - Inline instructions or content to inject

2. **For a skill directory**
   - Read its `SKILL.md` frontmatter (`name`, `description`)
   - Load the body into context
   - Note any `scripts/`, `references/`, or `evals/`
   - Confirm activation: "Skill **<name>** is now injected and active for this session."

3. **For MCP (TRUE System + Scripture or other)**
   - If a local path is given: verify `node server/index.js` or equivalent starts
   - If remote URL + Bearer token: record the connection details
   - Expose the tools by name (e.g. `scripture_lookup`, `scripture_search`, `true_system_status`)
   - Confirm: "MCP **<server_label>** injected. Available tools: …"

4. **For raw content / instructions**
   - Append the content under a clear heading
   - State the scope: "Injected for this conversation only" or "Persisted as a skill"

## TRUE System + Scripture (bundled package)

When the user provides the scripture MCP zip or asks to inject scripture:

| Tool | Purpose |
|------|---------|
| `scripture_lookup` | Retrieve WEBU passage by reference |
| `scripture_search` | Full-text search across the corpus |
| `true_system_status` | Read-only status check against configured TRUE System URL |

**Local activation command:**
```bash
node /path/to/true-system-grok-bundle/server/index.js
```

**Remote MCP connection:**
```json
{
  "type": "mcp",
  "server_label": "true-scripture",
  "server_url": "https://YOUR-DOMAIN/mcp",
  "authorization": "Bearer YOUR_TOKEN"
}
```

## Confirmation Format

Always reply with:

```
Injected: <name or description>
Type: skill | mcp | content
Scope: session
Available: <list of tools, sections, or capabilities>
```

## Constraints

- Injection is session-scoped unless the user explicitly asks to persist a skill file
- Never claim permanent installation into Grok.com or other clients without verification
- Read-only tools stay read-only
- If a required path, token, or URL is missing, ask once for it
