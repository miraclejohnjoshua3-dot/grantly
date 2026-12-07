/** Client for the gift-verifier Cloudflare Worker (the only thing that records gifts and totals). */
import { auth } from "../firebase";
import { WORKER_URL } from "../config";
import type { GiftReceipt } from "../shared/receipt";

export interface GiftResult {
  status: "recorded" | "pending";
  signature: string;
  explorerUrl: string | null;
  /** USD value at the time of the gift, e.g. "10.00". */
  amountUsd: string | null;
  sol: string | null;
  rankUp: string | null;
  newBadges: string[];
  postFunded: boolean;
  /** What moved (2026-12-07): SOL, or an SPL token sent directly. */
  asset?: { kind: "sol" } | { kind: "spl"; mint: string; symbol: string; amount: string };
  /** NGN + USD value at the gift's block time (CoinGecko), from the Worker. */
  receipt?: GiftReceipt | null;
  message?: string;
}

export class ApiError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  return new ApiError(e instanceof Error ? e.message : "Something went wrong.", "unknown");
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  if (!WORKER_URL) throw new ApiError("Gift verification isn't configured yet (VITE_WORKER_URL).", "not-configured");
  const token = await auth.currentUser?.getIdToken();
  let res: Response;
  try {
    res = await fetch(`${WORKER_URL}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Could not reach the verification service. Check your connection.", "unavailable");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok && res.status !== 202) throw new ApiError(data.error ?? `Request failed (${res.status}).`, data.code ?? String(res.status));
  return data;
}

export const api = {
  submitGift: (postId: string, signature: string) => call<GiftResult>("/v1/gifts", { postId, signature }),
  health: () => call<{ ok: boolean; cluster: string; project: string }>("/health"),
};

/** Ask the Worker to record a gift, retrying while the transaction finalizes (~15–30 s on Solana). */
export async function submitGiftUntilRecorded(postId: string, signature: string, onWait?: (n: number) => void): Promise<GiftResult> {
  let last: GiftResult | null = null;
  for (let i = 0; i < 24; i++) {
    last = await api.submitGift(postId, signature);
    if (last.status === "recorded") return last;
    onWait?.(i + 1);
    await new Promise((r) => setTimeout(r, 5000));
  }
  return last!;
}

/** Gifts whose recording didn't finish (tab closed, offline) are retried on the next visit. */
const PENDING_KEY = "grantly-pending-gifts";
export interface PendingGift {
  postId: string;
  signature: string;
  at: number;
}
export function pendingGifts(): PendingGift[] {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]") as PendingGift[];
  } catch {
    return [];
  }
}
export function setPendingGifts(list: PendingGift[]) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-20)));
  } catch {
    /* ignore */
  }
}
export function addPendingGift(g: PendingGift) {
  setPendingGifts([...pendingGifts().filter((x) => x.signature !== g.signature), g]);
}
export function removePendingGift(signature: string) {
  setPendingGifts(pendingGifts().filter((x) => x.signature !== signature));
}
