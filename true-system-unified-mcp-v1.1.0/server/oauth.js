import crypto from "node:crypto";

const GROK_CALLBACK = "https://grok.com/connectors-oauth-exchange-code/";
const clients = new Map();
const authCodes = new Map();
const pendingApprovals = new Map();
const revokedJti = new Set();
const encoder = new TextEncoder();

const b64u = (value) => Buffer.from(value).toString("base64url");
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("base64url");
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const signingSecret = () => process.env.MCP_OAUTH_SIGNING_SECRET || process.env.MCP_AUTH_TOKEN || "";

function sign(payload) {
  const secret = signingSecret();
  if (!secret) throw new Error("OAuth signing secret is not configured");
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64u(JSON.stringify(payload));
  const input = head + "." + body;
  const sig = crypto.createHmac("sha256", secret).update(input).digest("base64url");
  return input + "." + sig;
}
function verify(token, expectedType = "access") {
  try {
    const [head, body, signature] = String(token).split(".");
    if (!head || !body || !signature) return null;
    const input = head + "." + body;
    const expected = crypto.createHmac("sha256", signingSecret()).update(input).digest("base64url");
    if (!safeEqual(signature, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (payload.typ !== expectedType || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    if (revokedJti.has(payload.jti)) return null;
    return payload;
  } catch { return null; }
}

export function isOAuthAccessTokenValid(token, expectedAudience) {
  const payload = verify(token, "access");
  return !!payload && (!expectedAudience || payload.aud === expectedAudience);
}

const html = (title, body) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font:16px system-ui;background:#f6f6f6;color:#171717;margin:0;padding:24px}.card{max-width:440px;margin:8vh auto;background:white;border-radius:18px;padding:28px;box-shadow:0 8px 36px #0001}input,button{box-sizing:border-box;width:100%;padding:14px;border-radius:10px;font:inherit;margin-top:12px}input{border:1px solid #bbb}button{border:0;background:#111;color:white;font-weight:650}small{color:#666}</style><main class="card"><h2>${title}</h2>${body}</main></html>`;

export function mountOAuth(app, publicBase) {
  const issuer = publicBase.replace(/\/$/, "");
  const configuredClientId = process.env.MCP_GROK_CLIENT_ID || "";
  if (configuredClientId) clients.set(configuredClientId, { redirectUris: [GROK_CALLBACK], name: "Grok web connector", createdAt: Date.now() });
  const oauthConfig = {
    issuer,
    authorization_endpoint: issuer + "/authorize",
    token_endpoint: issuer + "/token",
    registration_endpoint: issuer + "/register",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["mcp:read"],
    client_id_metadata_document_supported: false
  };

  app.get("/.well-known/oauth-authorization-server", (c) => c.json(oauthConfig));
  app.get("/.well-known/oauth-authorization-server/mcp", (c) => c.json(oauthConfig));

  app.post("/register", async (c) => {
    let body;
    try { body = await c.req.json(); } catch { return c.json({ error: "invalid_client_metadata" }, 400); }
    const redirects = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
    if (!redirects.length || redirects.some(uri => uri !== GROK_CALLBACK)) {
      return c.json({ error: "invalid_redirect_uri", error_description: "Only the official Grok connector callback is allowed." }, 400);
    }
    const clientId = "tsmcp_" + crypto.randomBytes(24).toString("hex");
    clients.set(clientId, { redirectUris: redirects, name: String(body.client_name || "Grok connector").slice(0, 100), createdAt: Date.now() });
    return c.json({
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: String(body.client_name || "Grok connector").slice(0, 100),
      redirect_uris: redirects,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"]
    }, 201);
  });

  app.get("/authorize", (c) => {
    const q = c.req.query();
    const client = clients.get(q.client_id);
    if (!client) return c.text("Unknown OAuth client. Reconnect the Grok connector.", 400);
    if (!client.redirectUris.includes(q.redirect_uri) || q.redirect_uri !== GROK_CALLBACK) return c.text("Invalid redirect URI.", 400);
    if (q.response_type !== "code" || q.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(q.code_challenge || "")) return c.text("Authorization Code + PKCE (S256) is required.", 400);
    if (q.scope && q.scope.split(/\s+/).some(s => s !== "mcp:read")) return c.text("Unsupported scope.", 400);
    if (!process.env.MCP_OAUTH_PASSPHRASE) return c.text("OAuth is not enabled yet. Add MCP_OAUTH_PASSPHRASE to the Railway service variables, then redeploy.", 503);
    const approvalId = crypto.randomBytes(24).toString("base64url");
    pendingApprovals.set(approvalId, {
      clientId: q.client_id, redirectUri: q.redirect_uri, state: q.state || "",
      challenge: q.code_challenge, resource: q.resource || issuer + "/mcp",
      expiresAt: Date.now() + 10 * 60 * 1000
    });
    const form = `<p>Approve read-only access to TRUE System + Scripture?</p><p><small>Grok will be able to look up and search Bible passages. No write actions are exposed.</small></p><form method="post" action="/authorize"><input type="hidden" name="approval_id" value="${approvalId}"><label>Owner approval passphrase</label><input type="password" name="passphrase" autocomplete="current-password" required><button type="submit">Approve Grok connection</button></form>`;
    return c.html(html("Connect Grok to Scripture", form));
  });

  app.post("/authorize", async (c) => {
    const form = await c.req.parseBody();
    const approvalId = String(form.approval_id || "");
    const approval = pendingApprovals.get(approvalId);
    pendingApprovals.delete(approvalId);
    if (!approval || approval.expiresAt < Date.now()) return c.text("Approval session expired. Restart the Grok connection.", 400);
    const client = clients.get(approval.clientId);
    if (!client || approval.redirectUri !== GROK_CALLBACK || !client.redirectUris.includes(approval.redirectUri)) return c.text("Invalid OAuth request.", 400);
    if (!process.env.MCP_OAUTH_PASSPHRASE || !safeEqual(String(form.passphrase || ""), process.env.MCP_OAUTH_PASSPHRASE)) {
      return c.html(html("Approval not granted", '<p>That passphrase did not match. No access was granted.</p><a href="/health">Close</a>'), 401);
    }
    const code = crypto.randomBytes(32).toString("base64url");
    authCodes.set(code, {
      clientId: approval.clientId, redirectUri: approval.redirectUri, challenge: approval.challenge,
      resource: approval.resource,
      expiresAt: Date.now() + 5 * 60 * 1000
    });
    const dest = new URL(approval.redirectUri);
    dest.searchParams.set("code", code);
    if (approval.state) dest.searchParams.set("state", approval.state);
    return c.redirect(dest.toString(), 302);
  });

  app.post("/token", async (c) => {
    const form = await c.req.parseBody();
    const grant = String(form.grant_type || "");
    if (grant === "authorization_code") {
      const code = String(form.code || "");
      const record = authCodes.get(code);
      authCodes.delete(code);
      if (!record || record.expiresAt < Date.now()) return c.json({ error: "invalid_grant" }, 400);
      if (String(form.client_id || "") !== record.clientId || String(form.redirect_uri || "") !== record.redirectUri) return c.json({ error: "invalid_grant" }, 400);
      const verifier = String(form.code_verifier || "");
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || sha256(verifier) !== record.challenge) return c.json({ error: "invalid_grant" }, 400);
      const now = Math.floor(Date.now() / 1000);
      const access = sign({ typ: "access", sub: record.clientId, aud: record.resource, scope: "mcp:read", iat: now, exp: now + 3600, jti: crypto.randomUUID() });
      const refresh = sign({ typ: "refresh", sub: record.clientId, aud: record.resource, scope: "mcp:read", iat: now, exp: now + 30 * 86400, jti: crypto.randomUUID() });
      return c.json({ access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: "mcp:read" });
    }
    if (grant === "refresh_token") {
      const payload = verify(String(form.refresh_token || ""), "refresh");
      if (!payload || String(form.client_id || "") !== payload.sub) return c.json({ error: "invalid_grant" }, 400);
      revokedJti.add(payload.jti);
      const now = Math.floor(Date.now() / 1000);
      const access = sign({ typ: "access", sub: payload.sub, aud: payload.aud, scope: payload.scope, iat: now, exp: now + 3600, jti: crypto.randomUUID() });
      const refresh = sign({ typ: "refresh", sub: payload.sub, aud: payload.aud, scope: payload.scope, iat: now, exp: now + 30 * 86400, jti: crypto.randomUUID() });
      return c.json({ access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: payload.scope });
    }
    return c.json({ error: "unsupported_grant_type" }, 400);
  });

  app.post("/revoke", async (c) => {
    const form = await c.req.parseBody();
    const token = String(form.token || "");
    const access = verify(token, "access");
    const refresh = verify(token, "refresh");
    if (access) revokedJti.add(access.jti);
    if (refresh) revokedJti.add(refresh.jti);
    return c.body(null, 200);
  });
}
