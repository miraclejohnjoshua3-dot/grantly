/**
 * CoinGecko on-chain data for "Pay with any Solana token" (built 2026-12-07).
 *  - One /tokens/multi call prices every token in the wallet (symbol, decimals, USD price, liquidity).
 *  - Picking a token loads its /info (mint & freeze authority, holders) and /pools (liquidity) for the safety check.
 *  - Access: the Grantly Worker proxy (/v1/onchain/..., holds the CoinGecko key) when VITE_ONCHAIN_PROXY_URL is set,
 *    else GeckoTerminal's keyless public API (CoinGecko's on-chain API). Results are cached 60 s; 429 backs off.
 * No DOM or Vite imports, so it runs under node:test with an injected fetcher.
 */
import {
  checkTokenSafety,
  liquidityFromPools,
  onchainBase,
  parseTokenInfo,
  parseTokenPools,
  parseTokensMulti,
  tokenInfoPath,
  tokenPoolsPath,
  tokensMultiPath,
  type PoolInfo,
  type SafetyResult,
  type TokenMarket,
  type TokenSecurity,
} from "../shared/onchain";

export type OnchainFetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export interface OnchainOptions {
  fetcher: OnchainFetch;
  /** Worker base URL; requests go to `${proxyUrl}/v1/onchain${path}`. Empty = GeckoTerminal public API. */
  proxyUrl?: string;
  now?: () => number;
  ttlMs?: number;
}

export interface TokenCheck {
  market: TokenMarket | null;
  security: TokenSecurity | null;
  pools: PoolInfo[];
  safety: SafetyResult;
}

export class OnchainClient {
  private cache = new Map<string, { at: number; v: unknown }>();
  private inflight = new Map<string, Promise<unknown>>();
  private cooldownUntil = 0;
  /** Set when the proxy answers 404/5xx or can't be reached (e.g. an older Worker): use the public API from then on. */
  private proxyDown = false;
  calls = 0;
  constructor(private o: OnchainOptions) {}

  private now() {
    return (this.o.now ?? Date.now)();
  }

  private urls(path: string): { url: string; proxy: boolean }[] {
    const pub = { url: `${onchainBase("public")}${path}`, proxy: false };
    return this.o.proxyUrl && !this.proxyDown ? [{ url: `${this.o.proxyUrl.replace(/\/$/, "")}/v1/onchain${path}`, proxy: true }, pub] : [pub];
  }

  /** Which source answered last: the Worker proxy (CoinGecko API with key) or GeckoTerminal's public API. */
  source: "proxy" | "public" | null = null;

  async get(path: string): Promise<unknown> {
    const hit = this.cache.get(path);
    if (hit && this.now() - hit.at < (this.o.ttlMs ?? 60_000)) return hit.v;
    if (this.now() < this.cooldownUntil) {
      if (hit) return hit.v;
      throw new Error("On-chain data is busy right now. Try again in a minute.");
    }
    let p = this.inflight.get(path);
    if (!p) {
      p = (async () => {
        let last: Error = new Error("On-chain data unavailable");
        for (const { url, proxy } of this.urls(path)) {
          this.calls++;
          const r = await this.o.fetcher(url, { headers: { accept: "application/json" } }).catch(() => null);
          if (!r || (proxy && (r.status === 404 || r.status >= 500))) {
            if (proxy) this.proxyDown = true;
            last = new Error("Couldn't reach on-chain data. Check your connection.");
            continue;
          }
          if (r.status === 429) {
            this.cooldownUntil = this.now() + 60_000;
            throw new Error("On-chain data is busy right now. Try again in a minute.");
          }
          if (!r.ok) throw new Error(`On-chain data HTTP ${r.status}`);
          const v = await r.json();
          this.source = proxy ? "proxy" : "public";
          this.cache.set(path, { at: this.now(), v });
          return v;
        }
        throw last;
      })();
      this.inflight.set(path, p);
      void p.catch(() => undefined).finally(() => this.inflight.delete(path));
    }
    try {
      return await p;
    } catch (e) {
      if (hit) return hit.v;
      throw e;
    }
  }

  /** Market data for every mint (one request, up to 30 mints). Unknown mints are absent. */
  async tokens(mints: string[]): Promise<TokenMarket[]> {
    if (!mints.length) return [];
    return parseTokensMulti(await this.get(tokensMultiPath(mints)));
  }

  /** Safety check for one token. `tokenProgram` and authorities from the chain (when known) override CoinGecko's. */
  async check(mint: string, symbol: string, chain?: { program?: string; freezeAuthority?: string | null; mintAuthority?: string | null } | null): Promise<TokenCheck> {
    const [multi, info, pools] = await Promise.all([
      this.tokens([mint]).catch(() => [] as TokenMarket[]),
      this.get(tokenInfoPath(mint)).then(parseTokenInfo).catch(() => null),
      this.get(tokenPoolsPath(mint)).then((j) => parseTokenPools(j, mint)).catch(() => [] as PoolInfo[]),
    ]);
    const market = multi.find((m) => m.mint === mint) ?? null;
    let security = info;
    if (chain && chain.freezeAuthority !== undefined) {
      security = { mintAuthority: null, freezeAuthority: null, isHoneypot: null, holdersCount: null, top10Pct: null, gtScore: null, coingeckoId: null, ...(info ?? {}) };
      security.freezeAuthority = chain.freezeAuthority ? "yes" : "no";
      if (chain.mintAuthority !== undefined) security.mintAuthority = chain.mintAuthority ? "yes" : "no";
    }
    const safety = checkTokenSafety({
      mint,
      symbol: market?.symbol ?? symbol,
      priceUsd: market?.priceUsd ?? null,
      liquidityUsd: liquidityFromPools(pools, market?.reserveUsd ?? null),
      security,
      tokenProgram: chain?.program,
    });
    return { market, security, pools, safety };
  }
}
