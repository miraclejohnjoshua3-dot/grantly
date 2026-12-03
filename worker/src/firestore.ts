/** Minimal Firestore REST client (service account; bypasses security rules) + value codec. */
import type { FetchLike } from "./jwt";

export type Doc = Record<string, unknown>;

export interface Write {
  path: string;
  data: Doc;
  /** Only these top-level fields are written (merge). Omit to replace the whole document. */
  merge?: boolean;
  /** Fail the commit if the document already exists (used for "signature not used before"). */
  mustNotExist?: boolean;
}

export interface QuerySpec {
  parent: string; // "" for root, or "periods/w_2026-W49"
  collection: string;
  orderBy: string;
  limit: number;
}

/** What the gift logic needs from a database. Implemented by RestFirestore and by the in-memory test double. */
export interface Db {
  get(paths: string[], tx?: string): Promise<Map<string, Doc | null>>;
  begin(): Promise<string>;
  commit(writes: Write[], tx?: string): Promise<void>;
  query(q: QuerySpec): Promise<{ id: string; data: Doc }[]>;
}

export class ConflictError extends Error {}

type FsValue = Record<string, unknown>;

export function encodeValue(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "bigint") return { integerValue: v.toString() };
  if (typeof v === "string") return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === "object") return { mapValue: { fields: encodeFields(v as Doc) } };
  throw new Error(`Cannot encode ${typeof v}`);
}

export function encodeFields(d: Doc): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(d)) if (v !== undefined) out[k] = encodeValue(v);
  return out;
}

export function decodeValue(v: FsValue): unknown {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return new Date(String(v.timestampValue));
  if ("arrayValue" in v) return (((v.arrayValue as { values?: FsValue[] }).values) ?? []).map(decodeValue);
  if ("mapValue" in v) return decodeFields(((v.mapValue as { fields?: Record<string, FsValue> }).fields) ?? {});
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  return null;
}

export function decodeFields(f: Record<string, FsValue>): Doc {
  const out: Doc = {};
  for (const [k, v] of Object.entries(f)) out[k] = decodeValue(v);
  return out;
}

export class RestFirestore implements Db {
  private base: string;
  constructor(private projectId: string, private token: () => Promise<string>, private fetcher: FetchLike) {
    this.base = `projects/${projectId}/databases/(default)/documents`;
  }

  private async call<T>(method: string, body: unknown): Promise<T> {
    const res = await this.fetcher(`https://firestore.googleapis.com/v1/projects/${this.projectId}/databases/(default)/documents:${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${await this.token()}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) {
      if (res.status === 409 || /ALREADY_EXISTS|ABORTED/.test(text)) throw new ConflictError(text.slice(0, 300));
      throw new Error(`Firestore ${method} failed (${res.status}): ${text.slice(0, 300)}`);
    }
    return JSON.parse(text) as T;
  }

  async get(paths: string[], tx?: string) {
    const out = new Map<string, Doc | null>(paths.map((p) => [p, null]));
    if (!paths.length) return out;
    const rows = await this.call<{ found?: { name: string; fields?: Record<string, FsValue> }; missing?: string }[]>("batchGet", {
      documents: paths.map((p) => `${this.base}/${p}`),
      ...(tx ? { transaction: tx } : {}),
    });
    for (const r of rows) if (r.found) out.set(r.found.name.slice(this.base.length + 1), decodeFields(r.found.fields ?? {}));
    return out;
  }

  async begin() {
    return (await this.call<{ transaction: string }>("beginTransaction", { options: { readWrite: {} } })).transaction;
  }

  async commit(writes: Write[], tx?: string) {
    await this.call("commit", {
      writes: writes.map((w) => ({
        update: { name: `${this.base}/${w.path}`, fields: encodeFields(w.data) },
        ...(w.merge ? { updateMask: { fieldPaths: Object.keys(w.data).map((k) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : `\`${k}\``)) } } : {}),
        ...(w.mustNotExist ? { currentDocument: { exists: false } } : {}),
      })),
      ...(tx ? { transaction: tx } : {}),
    });
  }

  async query(q: QuerySpec) {
    const parent = q.parent ? `${this.base}/${q.parent}` : this.base;
    const res = await this.fetcher(`https://firestore.googleapis.com/v1/${parent}:runQuery`, {
      method: "POST",
      headers: { authorization: `Bearer ${await this.token()}`, "content-type": "application/json" },
      body: JSON.stringify({
        structuredQuery: { from: [{ collectionId: q.collection }], orderBy: [{ field: { fieldPath: q.orderBy }, direction: "DESCENDING" }], limit: q.limit },
      }),
    });
    if (!res.ok) throw new Error(`Firestore runQuery failed (${res.status})`);
    const rows = (await res.json()) as { document?: { name: string; fields?: Record<string, FsValue> } }[];
    return rows.filter((r) => r.document).map((r) => ({ id: r.document!.name.split("/").pop()!, data: decodeFields(r.document!.fields ?? {}) }));
  }
}
