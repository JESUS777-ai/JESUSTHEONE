# Client integration

The deployed MCP service is the shared backend. ChatGPT and Grok are clients; neither product becomes the process host for the backend.

## ChatGPT.com

ChatGPT supports custom remote MCP servers through its custom MCP app/plugin flow on supported accounts and workspaces. Current OpenAI documentation lists custom MCP connections/full MCP for Business and Enterprise/Edu; Pro has read/fetch-only support in the current Help Center guidance. Go is not listed as a supported plan for custom MCP connections, so do not assume this can be installed in a Go account.

For an eligible account/workspace:

1. Open ChatGPT on the web and go to Plugins / Apps (the exact label may vary by rollout).
2. Choose **Add custom MCP server**.
3. Enter `https://YOUR-HOST/mcp` as the public HTTPS endpoint.
4. Configure authentication supported by the client. This package currently uses a static Bearer token; if the ChatGPT connector flow requires OAuth, add an OAuth layer rather than pasting a bearer token into an unsupported field.
5. Create the app, review the discovered tools, install/enable it, and test `scripture_lookup` with `John 3:16`.

Official guidance: https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt

## Grok

xAI's Remote MCP Tools documentation supports remote Streamable HTTP MCP servers in the xAI API / Responses API. Grok Build also supports configuring remote MCP servers in its Agents Window. This does not mean every ordinary Grok.com chat session automatically receives the server.

For Grok Build:

1. Open the Agents Window / Customize MCP settings.
2. Add a remote HTTP MCP server with URL `https://YOUR-HOST/mcp`.
3. Configure the Bearer authorization header using the client-supported secret field.
4. Save and refresh the server list, then test `scripture_lookup` with `John 3:16` and `scripture_search` with `be still`.

For an xAI API integration, pass `server_url`, `server_label`, and the `authorization` value in the request's MCP tool configuration. Keep the token in server-side secrets, never browser code.

Official guidance:
- https://docs.grok.com/developers/tools/remote-mcp
- https://docs.grok.com/build/agents-window/mcp

## Shared behavior

Both clients can call the same deployed service, corpus, and read-only tools. They do not share model weights, hidden prompts, private conversation history, or platform permissions.
