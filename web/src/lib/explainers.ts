/**
 * Plain-language answers for people new to crypto (2026-12-03). Short, no jargon; shown in tap-to-open
 * "?" explainers next to the thing they explain. Kept here (not in JSX) so tests can check the wording.
 */
export const EXPLAIN = {
  sol: {
    q: "What is SOL?",
    a: "SOL is the money of the Solana network, like a digital cash note. Grantly turns your naira (or dollars) into the right amount of SOL for you, and the person you help can turn it back into local money on an exchange.",
  },
  fee: {
    q: "What's a network fee?",
    a: "Every Solana transfer pays a tiny fee to the computers that run the network. It's about 0.000005 SOL, a tiny fraction of a US cent, and it comes out of your wallet, not your gift.",
  },
  price: {
    q: "Why does the amount in SOL change?",
    a: "SOL's price moves during the day. Your gift is set in your own money, so Grantly sends whatever amount of SOL matches it at the latest CoinGecko price.",
  },
  usdt: {
    q: "Why does it say ≈ USDT?",
    a: "Your wallet holds SOL. We show roughly what it's worth in US dollars (USDT is a dollar-pegged token) so you always know its value without doing maths.",
  },
  addFunds: {
    q: "How do I get SOL?",
    a: "Buy SOL on an exchange you trust (for example Binance or Bybit), then withdraw it to your address below and choose the Solana network. It usually arrives in seconds.",
  },
} as const;

export type ExplainKey = keyof typeof EXPLAIN;

/** Words a newcomer shouldn't have to know. Tests keep them out of the explainers. */
export const JARGON = ["lamport", "rpc", "blockhash", "keypair", "rent-exempt", "preflight", "devnet", "mainnet"];

/** One plain sentence for the give sheet: "You're sending about ₦5,000 (0.0712 SOL) to Ada." */
export function sendingSentence(localAmount: string, sol: string, firstName: string): string {
  return `You're sending about ${localAmount} (${sol} SOL) to ${firstName}.`;
}
