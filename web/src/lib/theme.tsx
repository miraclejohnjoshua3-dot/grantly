/**
 * Light / dark theme. Dark is the default; on first visit we follow the OS (prefers-color-scheme).
 * Once the user picks a theme it is remembered in localStorage. index.html applies the same logic
 * before first paint so there is never a flash of the wrong theme.
 */
import { useCallback, useEffect, useState } from "react";
import { IconMoon, IconSun } from "../components/Icons";

export type Theme = "dark" | "light";
export const THEME_KEY = "grantly-theme";
const META_COLOR: Record<Theme, string> = { dark: "#0B0D10", light: "#F7F8FA" };

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "dark" || v === "light" ? v : null;
  } catch {
    return null;
  }
}

function systemTheme(): Theme {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function currentTheme(): Theme {
  const attr = document.documentElement.dataset.theme;
  return attr === "light" || attr === "dark" ? attr : stored() ?? systemTheme();
}

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  root.dataset.theme = t;
  root.style.colorScheme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", META_COLOR[t]);
  window.dispatchEvent(new CustomEvent<Theme>("grantly-theme", { detail: t }));
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>(() => (typeof document === "undefined" ? "dark" : currentTheme()));

  useEffect(() => {
    const onChange = (e: Event) => setThemeState((e as CustomEvent<Theme>).detail);
    window.addEventListener("grantly-theme", onChange);
    // Follow OS changes only until the user has made an explicit choice.
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onSystem = () => {
      if (!stored()) applyTheme(mq.matches ? "light" : "dark");
    };
    mq.addEventListener("change", onSystem);
    return () => {
      window.removeEventListener("grantly-theme", onChange);
      mq.removeEventListener("change", onSystem);
    };
  }, []);

  const setTheme = useCallback((t: Theme) => {
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      /* private mode: theme still applies for this session */
    }
    applyTheme(t);
  }, []);

  return [theme, setTheme];
}

export function ThemeToggle({ className = "icon-btn" }: { className?: string }) {
  const [theme, setTheme] = useTheme();
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className={`${className} theme-toggle`}
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
    >
      {theme === "dark" ? <IconSun size={20} /> : <IconMoon size={20} />}
    </button>
  );
}
