/**
 * Full-screen branded splash: the mark draws itself (SVG stroke), the star rises, then the
 * whole mark gently pulses while light streaks sweep behind it. Fades out when `show` turns false.
 */
import { useEffect, useId, useState } from "react";
import { APP_NAME } from "../config";
import { markSvg } from "./Logo";

export function Splash({ show }: { show: boolean }) {
  const [mounted, setMounted] = useState(show);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  useEffect(() => {
    if (show) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), 450);
    return () => clearTimeout(t);
  }, [show]);
  if (!mounted) return null;
  const svg = markSvg.replaceAll("grantlyG", `grantlyG${id}`);
  return (
    <div className={`splash ${show ? "" : "out"}`} role="status" aria-live="polite" aria-label={`Loading ${APP_NAME}`}>
      <div className="splash-stripes" aria-hidden="true" />
      <div className="splash-streaks" aria-hidden="true">
        <i className="streak" />
        <i className="streak" />
        <i className="streak" />
        <i className="streak" />
      </div>
      <div className="splash-inner">
        <div className="splash-pulse">
          <div className="splash-mark" dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
        <div className="splash-word" aria-hidden="true">
          {APP_NAME}
        </div>
      </div>
    </div>
  );
}

/** Shows the splash only if loading takes longer than `delay` ms (avoids flashes on fast routes). */
export function DeferredSplash({ delay = 150 }: { delay?: number }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  return visible ? <Splash show /> : null;
}
