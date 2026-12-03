/** Encouragement for givers and blessings for the give-success moment. Warm, never pushy. */

export const ENCOURAGEMENTS = [
  "Givers never lack ❤️",
  "Keep giving, keep growing.",
  "Small gifts, big miracles.",
  "Your kindness just changed someone's day.",
  "What you give comes back multiplied.",
  "One wish at a time, we lift each other.",
];

/** Inclusive, faith-friendly blessings (not tied to one religion). */
export const BLESSINGS = [
  "May you never lack, and may your cup overflow.",
  "God bless the work of your hands.",
  "As you have lifted someone today, may you be lifted too.",
  "Givers never lack ❤️",
  "May doors open for you that no one can shut.",
  "Your kindness will come back to you multiplied.",
  "May peace follow you into every room you enter.",
  "May the joy you gave today find its way back to you.",
];

export function shuffled<T>(arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
