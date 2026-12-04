import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { evaluateRewrite, rewritePolicy } from "../lib/rewrite-engine.js";
import { proposeRewrite } from "../lib/rewrite-proposer.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CORPUS = path.join(ROOT, "data", "scripture.json");

// ---------------------------------------------------------------------------
// Authentication configuration
// ---------------------------------------------------------------------------
// Primary token (required in production)
const PRIMARY_TOKEN = process.env.MCP_AUTH_TOKEN || (() => {
  const token = crypto.randomBytes(32).toString("hex");
  console.error(`[SECURE] Generated MCP_AUTH_TOKEN: ${token}`);
  console.error("[SECURE] Set MCP_AUTH_TOKEN env var in production. Do not share this token.");
  return token;
})();

// Optional additional tokens (comma-separated)
const EXTRA_TOKENS = (process.env.MCP_AUTH_TOKENS || "")
  .split(",")
  .map(t => t.trim())
  .filter(Boolean);

const VALID_TOKENS = new Set([PRIMARY_TOKEN, ...EXTRA_TOKENS]);

// Optional: disable auth for local development only
const AUTH_DISABLED = process.env.MCP_AUTH_DISABLED === "true";

// Resource metadata base (for RFC 9728 style discovery)
const PUBLIC_BASE = process.env.PUBLIC_BASE_URL || "http://localhost:3000";

// ---------------------------------------------------------------------------
// Constant-time token comparison
// ---------------------------------------------------------------------------
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidToken(token) {
  if (!token || AUTH_DISABLED) return AUTH_DISABLED;
  for (const valid of VALID_TOKENS) {
    if (timingSafeEqual(token, valid)) return true;
  }
  return false;
}

function extractBearer(authHeader) {
  if (!authHeader || typeof authHeader !== "string") return "";
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
}

// ---------------------------------------------------------------------------
// Rate limiting strategies
// ---------------------------------------------------------------------------
// Sliding window (per key) + optional token bucket burst
const windows = new Map(); // key -> { timestamps: number[] }
const buckets = new Map(); // key -> { tokens: number, last: number }

const RATE_WINDOW_MS = parseInt(process.env.RATE_WINDOW_MS || "60000", 10);
const RATE_MAX_IP = parseInt(process.env.RATE_LIMIT_IP || "60", 10);
const RATE_MAX_TOKEN = parseInt(process.env.RATE_LIMIT_TOKEN || "120", 10);
const RATE_BURST = parseInt(process.env.RATE_BURST || "10", 10);
const RATE_REFILL_PER_SEC = parseFloat(process.env.RATE_REFILL || "1");

function slidingWindowAllow(key, max) {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  let entry = windows.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    windows.set(key, entry);
  }
  entry.timestamps = entry.timestamps.filter(t => t > cutoff);
  if (entry.timestamps.length >= max) {
    const oldest = entry.timestamps[0];
    const retryAfter = Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000);
    return { allowed: false, retryAfter, remaining: 0 };
  }
  entry.timestamps.push(now);
  return { allowed: true, retryAfter: 0, remaining: max - entry.timestamps.length };
}

function tokenBucketAllow(key, burst = RATE_BURST, refillPerSec = RATE_REFILL_PER_SEC) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) {
    b = { tokens: burst, last: now };
    buckets.set(key, b);
  }
  const elapsed = (now - b.last) / 1000;
  b.tokens = Math.min(burst, b.tokens + elapsed * refillPerSec);
  b.last = now;
  if (b.tokens < 1) {
    const needed = 1 - b.tokens;
    const retryAfter = Math.ceil(needed / refillPerSec);
    return { allowed: false, retryAfter };
  }
  b.tokens -= 1;
  return { allowed: true, retryAfter: 0, remaining: Math.floor(b.tokens) };
}

function checkRateLimit(ip, token) {
  // 1. Token bucket burst protection (per IP)
  const burst = tokenBucketAllow(`ip:${ip}`);
  if (!burst.allowed) {
    return { allowed: false, reason: "burst", retryAfter: burst.retryAfter, scope: "ip" };
  }

  // 2. Sliding window per IP
  const ipWin = slidingWindowAllow(`ip:${ip}`, RATE_MAX_IP);
  if (!ipWin.allowed) {
    return { allowed: false, reason: "window", retryAfter: ipWin.retryAfter, scope: "ip" };
  }

  // 3. Sliding window per token (if authenticated)
  if (token && token !== "anonymous") {
    const tokWin = slidingWindowAllow(`tok:${token}`, RATE_MAX_TOKEN);
    if (!tokWin.allowed) {
      return { allowed: false, reason: "window", retryAfter: tokWin.retryAfter, scope: "token" };
    }
    return { allowed: true, remaining: Math.min(ipWin.remaining, tokWin.remaining) };
  }

  return { allowed: true, remaining: ipWin.remaining };
}

// Cleanup old entries every 5 minutes to prevent memory growth
setInterval(() => {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS * 2;
  for (const [k, v] of windows) {
    v.timestamps = v.timestamps.filter(t => t > cutoff);
    if (v.timestamps.length === 0) windows.delete(k);
  }
  for (const [k, b] of buckets) {
    if (now - b.last > RATE_WINDOW_MS * 5) buckets.delete(k);
  }
}, 5 * 60 * 1000).unref();

// ---------------------------------------------------------------------------
// Corpus & tools
// ---------------------------------------------------------------------------
function loadCorpus() {
  if (!fs.existsSync(CORPUS)) {
    throw new Error("WEBU corpus is not installed. Run: npm run install:scripture");
  }
  const rows = JSON.parse(fs.readFileSync(CORPUS, "utf8"));
  if (!Array.isArray(rows) || rows.length !== 31098) {
    throw new Error("WEBU corpus failed validation: expected 31,098 verse records.");
  }
  return rows;
}

function output(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function createMcpServer() {
  const server = new McpServer({
    name: "true-system-scripture",
    version: "1.0.0"
  });

  server.registerTool(
    "rewrite_propose",
    {
      title: "Propose and evaluate an AI rewrite",
      description: "Use the configured OpenAI model to propose a code/text rewrite, then statically evaluate it. The candidate is returned for review only: it is never executed, written, committed, or deployed.",
      inputSchema: {
        source: z.string().min(1).max(100000),
        instruction: z.string().min(1).max(5000),
        format: z.enum(["code", "text"]).optional(),
        maxIterations: z.number().int().min(1).max(3).optional()
      }
    },
    async ({ source, instruction, format = "code", maxIterations = 2 }) => {
      try {
        return output(await proposeRewrite({ source, instruction, format, maxIterations }));
      } catch (error) {
        return output({ error: error instanceof Error ? error.message : "AI rewrite proposal failed" });
      }
    }
  );

  server.registerTool(
    "rewrite_evaluate",
    {
      title: "Evaluate a proposed rewrite",
      description: "Statically evaluate proposed text or code. Does not execute, write, or deploy. Passing requires human approval and external tests.",
      inputSchema: {
        original: z.string().max(500000),
        candidate: z.string().max(500000),
        format: z.enum(["code", "text"]).optional(),
        criteria: z.array(z.string().max(200)).max(20).optional()
      }
    },
    async ({ original, candidate, format = "code", criteria = [] }) => {
      try { return output(evaluateRewrite({ original, candidate, format, criteria })); }
      catch (error) { return output({ error: error instanceof Error ? error.message : "Rewrite evaluation failed" }); }
    }
  );

  server.registerTool(
    "rewrite_policy",
    {
      title: "TRUE System rewrite policy",
      description: "Return guarded rewrite workflow, promotion requirements, and evaluator limitations.",
      inputSchema: {}
    },
    async () => output(rewritePolicy())
  );

  server.registerTool(
    "scripture_lookup",
    {
      title: "Look up Bible Scripture",
      description: "Read-only lookup of a passage by reference, such as John 3:16 or Psalm 23. Uses the bundled World English Bible Updated (WEBU) text.",
      inputSchema: { reference: z.string().min(2).max(100) }
    },
    async ({ reference }) => {
      const m = reference.trim().match(/^([1-3]?\s*[A-Za-z]+)\s+(\d+)(?::(\d+)(?:-(\d+))?)?$/i);
      if (!m) return output({ error: "Use a reference such as John 3:16, Genesis 1, or 1 John 4:7-9." });
      const book = m[1].replace(/\s+/g, " ").toLowerCase();
      const chapter = Number(m[2]);
      const start = m[3] ? Number(m[3]) : null;
      const end = m[4] ? Number(m[4]) : start;
      const rows = loadCorpus().filter(v =>
        String(v.book).toLowerCase() === book &&
        Number(v.chapter) === chapter &&
        (start === null || (Number(v.verse) >= start && Number(v.verse) <= end))
      );
      return output({
        reference,
        count: rows.length,
        verses: rows.map(v => ({
          book: v.book,
          chapter: v.chapter,
          verse: v.verse,
          text: v.text
        }))
      });
    }
  );

  server.registerTool(
    "scripture_search",
    {
      title: "Search Bible Scripture",
      description: "Read-only search of the WEBU corpus for words or phrases. Returns up to 20 matching verses.",
      inputSchema: {
        query: z.string().min(2).max(200),
        limit: z.number().int().min(1).max(20).optional()
      }
    },
    async ({ query, limit = 10 }) => {
      const q = query.toLowerCase();
      const matches = loadCorpus()
        .filter(v => String(v.text).toLowerCase().includes(q))
        .slice(0, limit)
        .map(v => ({
          reference: `${v.book} ${v.chapter}:${v.verse}`,
          text: v.text
        }));
      return output({ query, count: matches.length, matches });
    }
  );

  server.registerTool(
    "true_system_status",
    {
      title: "TRUE System Status",
      description: "Read-only status check of a configured TRUE System deployment (requires TRUE_SYSTEM_URL).",
      inputSchema: {}
    },
    async () => {
      const base = process.env.TRUE_SYSTEM_URL;
      if (!base) {
        return output({ configured: false, message: "TRUE_SYSTEM_URL is not set." });
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(`${base.replace(/\/$/, "")}/api/security`, {
          headers: { accept: "application/json" },
          signal: controller.signal
        });
        const body = await response.text();
        return output({
          configured: true,
          endpoint: `${base}/api/security`,
          http_status: response.status,
          ok: response.ok,
          response: body.slice(0, 6000)
        });
      } catch (error) {
        return output({
          configured: true,
          endpoint: `${base}/api/security`,
          error: error instanceof Error ? error.message : "Request failed"
        });
      } finally {
        clearTimeout(timer);
      }
    }
  );

  return server;
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const app = new Hono();

app.use("*", cors({
  origin: "*",
  allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "mcp-session-id", "Last-Event-ID", "mcp-protocol-version"],
  exposeHeaders: ["mcp-session-id", "mcp-protocol-version", "WWW-Authenticate"]
}));

// Protected resource metadata (RFC 9728 style discovery)
app.get("/.well-known/oauth-protected-resource", (c) => {
  return c.json({
    resource: `${PUBLIC_BASE}/mcp`,
    authorization_servers: [],
    bearer_methods_supported: ["header"],
    resource_name: "TRUE System + Scripture MCP",
    resource_documentation: "https://github.com/psishift-eva/true-system-scripture",
    scopes_supported: ["mcp:read"]
  });
});

app.get("/.well-known/oauth-protected-resource/mcp", (c) => {
  return c.json({
    resource: `${PUBLIC_BASE}/mcp`,
    authorization_servers: [],
    bearer_methods_supported: ["header"],
    resource_name: "TRUE System + Scripture MCP",
    scopes_supported: ["mcp:read"]
  });
});

// Auth + rate limit middleware for /mcp
app.use("/mcp", async (c, next) => {
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim()
    || c.req.header("cf-connecting-ip")
    || "unknown";

  const tokenForLimit = AUTH_DISABLED ? "anonymous" : extractBearer(c.req.header("authorization") || "") || "anonymous";
  const rl = checkRateLimit(ip, tokenForLimit);
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfter || 60));
    c.header("X-RateLimit-Scope", rl.scope || "ip");
    return c.json(
      {
        error: "rate_limit_exceeded",
        message: `Rate limit exceeded (${rl.reason} on ${rl.scope}). Retry after ${rl.retryAfter}s.`,
        retry_after: rl.retryAfter,
        scope: rl.scope
      },
      429
    );
  }
  if (rl.remaining !== undefined) {
    c.header("X-RateLimit-Remaining", String(rl.remaining));
  }

  if (!AUTH_DISABLED) {
    const token = extractBearer(c.req.header("authorization") || "");
    if (!isValidToken(token)) {
      const metadataUrl = `${PUBLIC_BASE}/.well-known/oauth-protected-resource`;
      c.header(
        "WWW-Authenticate",
        `Bearer resource_metadata="${metadataUrl}", scope="mcp:read"`
      );
      return c.json(
        {
          error: "unauthorized",
          message: "Provide Authorization: Bearer <MCP_AUTH_TOKEN>"
        },
        401
      );
    }
  }

  await next();
});

app.get("/health", (c) => c.json({
  status: "ok",
  tools: ["scripture_lookup", "scripture_search", "true_system_status", "rewrite_propose", "rewrite_evaluate", "rewrite_policy"],
  corpus: fs.existsSync(CORPUS) ? "installed" : "missing",
  true_system_configured: !!process.env.TRUE_SYSTEM_URL,
  auth: AUTH_DISABLED ? "disabled" : "bearer",
  rate_limit: { ip: RATE_MAX_IP, token: RATE_MAX_TOKEN, burst: RATE_BURST, window_ms: RATE_WINDOW_MS }
}));

// MCP Streamable HTTP endpoint (stateless per request)
app.all("/mcp", async (c) => {
  const transport = new WebStandardStreamableHTTPServerTransport();
  const server = createMcpServer();
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
console.log(`TRUE System + Scripture MCP server starting on port ${PORT}`);
console.log(`Health: http://localhost:${PORT}/health`);
console.log(`MCP endpoint: http://localhost:${PORT}/mcp`);
console.log(`Auth: ${AUTH_DISABLED ? "DISABLED (dev only)" : "Bearer token required"}`);
console.log(`Protected resource metadata: ${PUBLIC_BASE}/.well-known/oauth-protected-resource`);

serve({
  fetch: app.fetch,
  port: PORT
});
