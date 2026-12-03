// Renders web/src/brand/grantly-mark.svg (the single logo source) into PNG app icons.
// Run from web/: npm run icons
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const svg = readFileSync("src/brand/grantly-mark.svg", "utf8");
mkdirSync("public/icons", { recursive: true });

function render(src, size, out) {
  const png = new Resvg(src, { fitTo: { mode: "width", value: size } }).render().asPng();
  writeFileSync(out, png);
  console.log("wrote", out);
}

render(svg, 192, "public/icons/icon-192.png");
render(svg, 512, "public/icons/icon-512.png");
render(svg, 180, "public/icons/apple-touch-icon.png");
// Maskable: full-bleed background with the mark scaled into the safe zone (80%).
const inner = svg.replace(/<svg[^>]*>/, "").replace("</svg>", "");
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0B0D10"/><g transform="translate(6.4 6.4) scale(0.8)">${inner}</g></svg>`;
render(maskable, 512, "public/icons/maskable-512.png");
