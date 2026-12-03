import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { APP_NAME, TAGLINE } from "../shared/appConfig";

const MARK = fileURLToPath(new URL("./src/brand/grantly-mark.svg", import.meta.url));

const manifest = () =>
  JSON.stringify(
    {
      name: APP_NAME,
      short_name: APP_NAME,
      description: TAGLINE,
      start_url: "/home",
      display: "standalone",
      background_color: "#0B0D10",
      theme_color: "#0B0D10",
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      ],
    },
    null,
    2,
  );

/** Serves/emits the single logo file as /icon.svg, the web manifest, and injects APP_NAME into index.html. */
function brandIcon(): Plugin {
  return {
    name: "grantly-brand-icon",
    configureServer(server) {
      server.middlewares.use("/icon.svg", (_req, res) => {
        res.setHeader("Content-Type", "image/svg+xml");
        res.end(readFileSync(MARK));
      });
      server.middlewares.use("/manifest.webmanifest", (_req, res) => {
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(manifest());
      });
    },
    transformIndexHtml(html) {
      return html.replaceAll("%APP_NAME%", APP_NAME).replaceAll("%TAGLINE%", TAGLINE);
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "icon.svg", source: readFileSync(MARK) });
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifest() });
    },
  };
}

export default defineConfig({
  plugins: [react(), brandIcon()],
  build: {
    target: "es2020",
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes("node_modules/firebase") || id.includes("node_modules/@firebase")) return "firebase";
          if (id.includes("node_modules/react")) return "react";
          return undefined;
        },
      },
    },
  },
});
