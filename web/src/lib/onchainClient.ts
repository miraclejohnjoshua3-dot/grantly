/** App-wide CoinGecko on-chain client (token picker, safety check). Browser only; see onchain.ts for the logic. */
import { WORKER_URL } from "../config";
import { OnchainClient } from "./onchain";

// Proxy through the Grantly Worker (holds the CoinGecko key) when configured; falls back to GeckoTerminal's
// keyless public API automatically if the proxy isn't there (e.g. an older Worker). No key ever ships here.
export const onchain = new OnchainClient({
  fetcher: (url, init) => fetch(url, init),
  proxyUrl: (import.meta.env.VITE_ONCHAIN_PROXY_URL as string | undefined) ?? WORKER_URL,
});
