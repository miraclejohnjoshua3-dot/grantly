import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { auth, db } from "../firebase";
import { lockWallet } from "./vault";

/** Admins are listed in admins/{uid}, created by hand in the Firebase console (no Cloud Functions). */
async function checkAdmin(uid: string): Promise<boolean> {
  try {
    return (await getDoc(doc(db, "admins", uid))).exists();
  } catch {
    return false;
  }
}

export interface Profile {
  uid: string;
  fullName: string;
  role: "giver" | "receiver";
  address: string;
  avatarUrl: string | null;
  bio: string;
  publicGiving: boolean;
  badges: string[];
  rank: string;
  suspended: boolean;
  verified?: boolean;
  awards?: string[];
}

export interface AuthState {
  user: User | null;
  profile: Profile | null;
  isAdmin: boolean;
  /** True until we know who is signed in AND (if signed in) whether a profile exists. */
  loading: boolean;
  refreshClaims: () => Promise<void>;
}

const Ctx = createContext<AuthState>({ user: null, profile: null, isAdmin: false, loading: true, refreshClaims: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);

  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        setUser(u);
        setProfile(null);
        setProfileReady(!u);
        if (u) setIsAdmin(await checkAdmin(u.uid));
        else {
          setIsAdmin(false);
          lockWallet();
        }
        setAuthReady(true);
      }),
    [],
  );

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      doc(db, "users", user.uid),
      (snap) => {
        setProfile(snap.exists() ? ({ uid: snap.id, ...snap.data() } as Profile) : null);
        setProfileReady(true);
      },
      () => setProfileReady(true),
    );
  }, [user]);

  const refreshClaims = async () => {
    if (!auth.currentUser) return;
    setIsAdmin(await checkAdmin(auth.currentUser.uid));
  };

  return (
    <Ctx.Provider value={{ user, profile, isAdmin, loading: !authReady || !profileReady, refreshClaims }}>{children}</Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);

/** Dev/visual-QA only (used by /__ routes in `npm run dev`): supply a fake signed-in state. */
export function DevAuthProvider({ value, children }: { value: AuthState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
