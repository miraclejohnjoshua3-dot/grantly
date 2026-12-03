/**
 * CoinGecko market client for "Local Value" (built 2026-12-03).
 *  - One /simple/price call prices SOL in every supported currency (cached 60 s).
 *  - One /market_chart call gives the 24h SOL trend for the give screen (cached 10 min).
 *  - Rate limits: on HTTP 429 the client backs off (Retry-After, else 60 s doubling to 10 min) and keeps
 *    serving the last good data, marked stale. Concurrent callers share one in-flight request.
 *  - Access: an optional proxy (the Grantly Worker, which holds the key server-side), else CoinGecko directly,
 *    keyless or with a free Demo key. The key is never logged.
 * No DOM or Vite imports here, so it runs under node:test with an injected fetcher and storage.
 */
import { coingeckoBase, coingeckoHeaders, MARKET_CHART_PATH, parseMarketChart, parseSimplePrice, simplePricePath, type CoinGeckoPlan, type MarketSnapshot, type PricePoint } from "../shared/localMoney";

export type MarketFetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; headers?: { get(name: string): string | null }; json: () => Promise<unknown> }>;

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export interface MarketOptions {
  fetcher: MarketFetch;
  storage?: KV | null;
  now?: () => number;
  plan?: CoinGeckoPlan;
  apiKey?: string;
  /** Base URL of a proxy exposing /v1/market/price and /v1/market/chart (the Grantly Worker). */
  proxyUrl?: string;
  priceTtlMs?: number;
  chartTtlMs?: number;
}

export class RateLimitedError extends Error {
  constructor(public retryAt: number) {
    super("Live prices are busy right now. Showing the last known price.");
  }
}

interface Entry<T> {
  v: T;
  at: number;
}

export interface Fresh<T> {
  value: T;
  /** true when this is older data served because a refresh failed or is rate-limited. */
  stale: boolean;
  at: number;
}

const MIN_BACKOFF = 60_000;
const MAX_BACKOFF = 600_000;

export class MarketClient {
  private o: Required<Omit<MarketOptions, "storage" | "apiKey" | "proxyUrl">> & Pick<MarketOptions, "storage" | "apiKey" | "proxyUrl">;
  private mem = new Map<string, Entry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  private cooldownUntil = 0;
  private backoff = MIN_BACKOFF;
  /** Number of network requests made (for tests and the debug overlay). */
  calls = 0;

  constructor(opts: MarketOptions) {
    this.o = { plan: "public", now: () => Date.now(), priceTtlMs: 60_000, chartTtlMs: 600_000, ...opts };
  }

  get rateLimitedUntil(): number {
    return this.cooldownUntil;
  }

  private read<T>(key: string): Entry<T> | null {
    const m = this.mem.get(key) as Entry<T> | undefined;
    if (m) return m;
    try {
      const s = this.o.storage?.getItem(`grantly-cg:${key}`);
      if (s) {
        const e = JSON.parse(s) as Entry<T>;
        this.mem.set(key, e);
        return e;
      }
    } catch {
      /* ignore bad cache */
    }
    return null;
  }

  private write<T>(key: string, v: T) {
    const e = { v, at: this.o.now() };
    this.mem.set(key, e);
    try {
      this.o.storage?.setItem(`grantly-cg:${key}`, JSON.stringify(e));
    } catch {
      /* storage full or blocked */
    }
  }

  private url(kind: "price" | "chart"): { url: string; headers: Record<string, string> } {
    if (this.o.proxyUrl) return { url: `${this.o.proxyUrl.replace(/\/$/, "")}/v1/market/${kind}`, headers: { accept: "application/json" } };
    const path = kind === "price" ? simplePricePath() : MARKET_CHART_PATH;
    return { url: coingeckoBase(this.o.plan) + path, headers: coingeckoHeaders(this.o.plan, this.o.apiKey) };
  }

  private async getJson(kind: "price" | "chart"): Promise<unknown> {
    const now = this.o.now();
    if (now < this.cooldownUntil) throw new RateLimitedError(this.cooldownUntil);
    const { url, headers } = this.url(kind);
    this.calls++;
    const r = await this.o.fetcher(url, { headers });
    if (r.status === 429) {
      const ra = Number(r.headers?.get("retry-after"));
      const wait = Number.isFinite(ra) && ra > 0 ? Math.min(MAX_BACKOFF, ra * 1000) : this.backoff;
      this.backoff = Math.min(MAX_BACKOFF, this.backoff * 2);
      this.cooldownUntil = now + wait;
      throw new RateLimitedError(this.cooldownUntil);
    }
    if (!r.ok) throw new Error(`CoinGecko HTTP ${r.status}`);
    this.backoff = MIN_BACKOFF;
    return r.json();
  }

  private async cached<T>(key: string, ttl: number, force: boolean, load: () => Promise<T>): Promise<Fresh<T>> {
    const hit = this.read<T>(key);
    const now = this.o.now();
    if (hit && !force && now - hit.at < ttl) return { value: hit.v, stale: false, at: hit.at };
    let p = this.inflight.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load().then((v) => {
        this.write(key, v);
        return v;
      });
      this.inflight.set(key, p);
      void p.catch(() => undefined).finally(() => this.inflight.delete(key));
    }
    try {
      const v = await p;
      return { value: v, stale: false, at: this.o.now() };
    } catch (e) {
      if (hit) return { value: hit.v, stale: true, at: hit.at };
      throw e;
    }
  }

  /** SOL price in every supported currency plus 24h change. */
  snapshot(force = false): Promise<Fresh<MarketSnapshot>> {
    return this.cached("price", this.o.priceTtlMs, force, async () => {
      const s = parseSimplePrice(await this.getJson("price"), this.o.now());
      if (!s) throw new Error("CoinGecko returned no SOL price.");
      return s;
    });
  }

  /** SOL/USD over the last 24 hours (≤ 48 points). */
  chart24h(force = false): Promise<Fresh<PricePoint[]>> {
    return this.cached("chart", this.o.chartTtlMs, force, async () => {
      const pts = parseMarketChart(await this.getJson("chart"));
      if (pts.length < 2) throw new Error("CoinGecko returned no chart.");
      return pts;
    });
  }
}
