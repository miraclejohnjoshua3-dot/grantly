// Copies every file in shared/ into a package's src/shared/ folder. Cross-platform (no `cp`).
// Usage (from web/ or worker/): node ../scripts/sync-shared.mjs
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "shared");
const dest = join(process.cwd(), "src", "shared");
mkdirSync(dest, { recursive: true });
const files = readdirSync(src).filter((f) => f.endsWith(".ts"));
for (const f of files) copyFileSync(join(src, f), join(dest, f));
console.log(`synced shared/{${files.join(",")}} -> ${dest}`);
