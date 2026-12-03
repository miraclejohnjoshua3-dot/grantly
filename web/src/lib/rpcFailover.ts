/**
 * Fetch wrapper for Solana JSON-RPC: try each endpoint in order with the same request body.
 * Moves to the next endpoint on a network error, HTTP 401/403/429/5xx, or a JSON-RPC
 * "access/rate/internal" error. A normal JSON-RPC answer (including a preflight failure such as
 * "insufficient funds") is returned as-is: that is a real answer, not an outage.
 * The "solana-client" header is dropped (some free RPCs reject it; it is informational only).
 * No DOM or Vite imports, so it runs under node:test.
 */
export type RpcFetch = (url: string, init: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; clone(): { text(): Promise<string> } }>;

// Provider-side refusals (forbidden, key required, rate-limited, internal). NOT -32002: that is a preflight
// failure (e.g. insufficient funds), which must reach the user unchanged.
const OUTAGE_CODES = new Set([403, 429, -32052, -32029, -32603, -16401, 35, 100021]);

function looksLikeOutage(text: string): boolean {
  try {
    const j = JSON.parse(text) as { error?: { code?: number } } | { error?: { code?: number } }[];
    const errs = Array.isArray(j) ? j.map((x) => x.error) : [j.error];
    return errs.some((e) => e && typeof e.code === "number" && OUTAGE_CODES.has(e.code));
  } catch {
    return true; // not JSON at all (HTML error page, empty body)
  }
}

export function failoverFetch(urls: string[], base: RpcFetch) {
  let preferred = 0; // remember the endpoint that last worked
  return async (_url: string, init: { method?: string; headers?: Record<string, string> | Headers; body?: string }) => {
    const h: Record<string, string> = {};
    const src = init.headers ?? {};
    if (typeof (src as Headers).forEach === "function") (src as Headers).forEach((v, k) => (h[k] = v));
    else Object.assign(h, src);
    for (const k of Object.keys(h)) if (k.toLowerCase() === "solana-client") delete h[k];
    const order = urls.map((_, i) => (preferred + i) % urls.length);
    let lastErr: unknown = null;
    let lastRes: Awaited<ReturnType<RpcFetch>> | null = null;
    for (const i of order) {
      try {
        const res = await base(urls[i], { ...init, headers: h });
        const bad = res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500 || (res.ok && looksLikeOutage(await res.clone().text()));
        if (!bad) {
          preferred = i;
          return res;
        }
        lastRes = res;
      } catch (e) {
        lastErr = e;
      }
    }
    if (lastRes) return lastRes;
    throw lastErr ?? new Error("failed to fetch from every Solana RPC");
  };
}
