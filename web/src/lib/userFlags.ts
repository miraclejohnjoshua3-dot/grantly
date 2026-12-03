import { doc, getDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import { db } from "../firebase";

/** Public flags shown next to a name (verified tick). Cached per session so a feed reads each profile once. */
export interface UserFlags { verified: boolean }
const cache = new Map<string, Promise<UserFlags>>();

export function getUserFlags(uid: string): Promise<UserFlags> {
  let p = cache.get(uid);
  if (!p) {
    p = getDoc(doc(db, "users", uid))
      .then((s) => ({ verified: s.get("verified") === true }))
      .catch(() => ({ verified: false }));
    cache.set(uid, p);
  }
  return p;
}

/** Forget a cached user (after an admin changes their tick). */
export function invalidateUserFlags(uid: string) { cache.delete(uid); }

export function useVerified(uid: string | null | undefined): boolean {
  const [v, setV] = useState(false);
  useEffect(() => {
    let live = true;
    if (!uid) { setV(false); return; }
    getUserFlags(uid).then((f) => live && setV(f.verified));
    return () => { live = false; };
  }, [uid]);
  return v;
}
