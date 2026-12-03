/** JWT helpers on WebCrypto (Workers + Node 20): Firebase ID-token verification and service-account OAuth. */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const enc = new TextEncoder();

export function b64urlEncode(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(b64urlDecode(part))) as T;
}

export class AuthError extends Error {}

export interface IdTokenClaims {
  sub: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
  auth_time?: number;
  email?: string;
}

/** Google's public keys for Firebase ID tokens, as JWKs (cached by the caller). */
export const SECURETOKEN_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  getJwks: () => Promise<JsonWebKey[]>,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<IdTokenClaims> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new AuthError("Malformed token");
  const header = decodeJson<{ alg: string; kid: string }>(parts[0]);
  const claims = decodeJson<IdTokenClaims>(parts[1]);
  if (header.alg !== "RS256") throw new AuthError("Unexpected algorithm");
  const jwk = (await getJwks()).find((k) => (k as JsonWebKey & { kid?: string }).kid === header.kid);
  if (!jwk) throw new AuthError("Unknown signing key");
  const key = await crypto.subtle.importKey("jwk", { ...jwk, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
  if (!ok) throw new AuthError("Bad signature");
  if (claims.aud !== projectId) throw new AuthError("Wrong audience");
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new AuthError("Wrong issuer");
  if (!claims.sub || typeof claims.sub !== "string") throw new AuthError("No subject");
  if (claims.exp <= nowSec) throw new AuthError("Token expired");
  if (claims.iat > nowSec + 300) throw new AuthError("Token issued in the future");
  return claims;
}

export interface ServiceAccount {
  client_email: string;
  private_key: string;
  project_id?: string;
}

function pemToPkcs8(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  return b64urlDecode(body.replace(/\+/g, "-").replace(/\//g, "_"));
}

export async function signServiceAccountJwt(sa: ServiceAccount, scope: string, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const header = b64urlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64urlEncode(JSON.stringify({ iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: nowSec, exp: nowSec + 3600 }));
  const key = await crypto.subtle.importKey("pkcs8", pemToPkcs8(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${header}.${payload}`)));
  return `${header}.${payload}.${b64urlEncode(sig)}`;
}

/** Cached OAuth access token for the Firestore REST API. */
export function serviceAccountTokenSource(sa: ServiceAccount, fetcher: FetchLike) {
  let cached: { token: string; exp: number } | null = null;
  return async (): Promise<string> => {
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.exp - 120 > now) return cached.token;
    const assertion = await signServiceAccountJwt(sa, "https://www.googleapis.com/auth/datastore", now);
    const res = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${assertion}`,
    });
    if (!res.ok) throw new Error(`OAuth token exchange failed (${res.status})`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    cached = { token: j.access_token, exp: now + j.expires_in };
    return cached.token;
  };
}
