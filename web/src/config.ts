/** Web app configuration. Product name, ranks and cluster definitions live in ./shared (one source). */
import { explorerAddressUrl, explorerTxUrl, resolveCluster } from "./shared/appConfig";
export { APP_NAME, TAGLINE, LIMITS } from "./shared/appConfig";

/** "mainnet-beta" (default, real SOL) or "devnet" (local testing only). Set VITE_SOLANA_CLUSTER. */
export const CLUSTER = resolveCluster(import.meta.env.VITE_SOLANA_CLUSTER);
/** Public JSON-RPC endpoint. The free public ones are rate-limited; use a free Helius/QuickNode key for launch. */
export const SOLANA_RPC_URL: string = import.meta.env.VITE_SOLANA_RPC_URL || CLUSTER.defaultRpc;
/** Main RPC first, then keyless fallbacks (deduplicated). */
export const SOLANA_RPC_URLS: string[] = [...new Set([SOLANA_RPC_URL, CLUSTER.defaultRpc, ...CLUSTER.fallbackRpcs])];
/** Gift-verifier Cloudflare Worker base URL, e.g. https://grantly-verifier.<you>.workers.dev */
export const WORKER_URL: string = (import.meta.env.VITE_WORKER_URL || "").replace(/\/$/, "");

export const txUrl = (sig: string) => explorerTxUrl(CLUSTER, sig);
export const addressUrl = (a: string) => explorerAddressUrl(CLUSTER, a);
