/**
 * Grantly gift verifier (Cloudflare Worker, free plan).
 *   POST /v1/gifts  { postId, signature }   Authorization: Bearer <Firebase ID token>
 *   GET  /health
 *   cron: rebuild Top Givers boards.
 * Secrets: GCP_SERVICE_ACCOUNT_JSON (wrangler secret put). Never committed.
 */
import { resolveCluster, type ClusterKey } from "./shared/appConfig";
import { RestFirestore } from "./firestore";
import { recordGift, HttpError } from "./gifts";
import { AuthError, SECURETOKEN_JWKS_URL, serviceAccountTokenSource, verifyFirebaseIdToken, type ServiceAccount } from "./jwt";
import { rebuildLeaderboards } from "./leaderboards";
import { solPriceAt } from "./price";
import { httpRpc, isSignature } from "./solana";

export interface Env {
  FIREBASE_PROJECT_ID: string;
  SOLANA_CLUSTER: string;
  SOLANA_RPC_URL?: string;
  ALLOWED_ORIGINS?: string;
  GCP_SERVICE_ACCOUNT_JSON: string;
}

const fetcher = (url: string, init?: RequestInit) => fetch(url, init);
let jwksCache: { keys: JsonWebKey[]; exp: number } | null = null;
async function jwks(): Promise<JsonWebKey[]> {
  if (jwksCache && jwksCache.exp > Date.now()) return jwksCache.keys;
  const r = await fetch(SECURETOKEN_JWKS_URL);
  const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  jwksCache = { keys: ((await r.json()) as { keys: JsonWebKey[] }).keys, exp: Date.now() + maxAge * 1000 };
  return jwksCache.keys;
}

let tokenSource: (() => Promise<string>) | null = null;
function db(env: Env) {
  if (!env.GCP_SERVICE_ACCOUNT_JSON) throw new HttpError(500, "not-configured", "Verifier is not configured (service account secret missing).");
  tokenSource ??= serviceAccountTokenSource(JSON.parse(env.GCP_SERVICE_ACCOUNT_JSON) as ServiceAccount, fetcher);
  return new RestFirestore(env.FIREBASE_PROJECT_ID, tokenSource, fetcher);
}

function cors(env: Env, origin: string | null): Record<string, string> {
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const h: Record<string, string> = { "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "86400", vary: "Origin" };
  if (origin && allowed.includes(origin)) h["access-control-allow-origin"] = origin;
  return h;
}

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "content-type": "application/json" } });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const h = cors(env, req.headers.get("origin"));
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    const url = new URL(req.url);
    const cluster = resolveCluster(env.SOLANA_CLUSTER).key as ClusterKey;
    try {
      if (url.pathname === "/health") return json({ ok: true, cluster, project: env.FIREBASE_PROJECT_ID }, 200, h);
      if (url.pathname === "/v1/gifts" && req.method === "POST") {
        const token = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
        if (!token) throw new HttpError(401, "unauthenticated", "Please sign in.");
        const claims = await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID, jwks).catch((e) => {
          throw new HttpError(401, "unauthenticated", e instanceof AuthError ? `Sign-in check failed: ${e.message}` : "Sign-in check failed.");
        });
        const body = (await req.json().catch(() => ({}))) as { postId?: unknown; signature?: unknown };
        if (typeof body.postId !== "string" || !/^[A-Za-z0-9]{10,40}$/.test(body.postId)) throw new HttpError(400, "bad-post", "Unknown wish.");
        if (!isSignature(body.signature)) throw new HttpError(400, "bad-signature", "That is not a Solana transaction signature.");
        const database = db(env);
        const rpc = httpRpc(env.SOLANA_RPC_URL || resolveCluster(cluster).defaultRpc, fetcher);
        const result = await recordGift({ db: database, rpc, cluster, priceAt: (t) => solPriceAt(fetcher, t) }, claims.sub, body.postId, body.signature);
        if (result.status === "recorded") ctx.waitUntil(rebuildLeaderboards(database).catch((e) => console.error("leaderboards", e)));
        return json(result, result.status === "recorded" ? 200 : 202, h);
      }
      return json({ error: "Not found", code: "not-found" }, 404, h);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status, h);
      console.error(e);
      return json({ error: "The verifier hit a problem. Your SOL is safe on-chain; please retry in a minute.", code: "internal" }, 500, h);
    }
  },

  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await rebuildLeaderboards(db(env));
  },
};
