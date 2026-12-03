/** Slim animated bar at the top of the screen during navigation. */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

type State = "idle" | "running" | "done";
const Ctx = createContext<{ done: () => void }>({ done: () => {} });

export function TopProgressProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [state, setState] = useState<State>("idle");
  const [key, setKey] = useState(0);
  const first = useRef(true);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setKey((k) => k + 1);
    setState("running");
    // Safety: never leave the bar hanging.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("done"), 8000);
  }, [location.pathname]);

  const done = useCallback(() => {
    window.clearTimeout(timer.current);
    setState((s) => (s === "running" ? "done" : s));
  }, []);

  return (
    <Ctx.Provider value={{ done }}>
      <div key={key} className={`top-progress ${state === "idle" ? "" : state}`} aria-hidden="true">
        <div className="top-progress-bar" />
      </div>
      {children}
    </Ctx.Provider>
  );
}

/** Render inside a route's Suspense boundary: fires once the route's code has loaded. */
export function RouteReady() {
  const { done } = useContext(Ctx);
  useEffect(() => {
    const raf = requestAnimationFrame(() => done());
    return () => cancelAnimationFrame(raf);
  }, [done]);
  return null;
}
