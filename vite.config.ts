import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export const pagesBase = "/musica-mathematica/";

// The policy in index.html serves the Vite development server, which needs inline styles and its HMR WebSocket.
// Built bundles get this one instead.
const productionPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "media-src blob:",
  "worker-src 'self'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function productionCsp(html: string): string {
  const developmentPolicy = /(http-equiv="Content-Security-Policy"\s+content=")[^"]*(?=")/;
  if (!developmentPolicy.test(html)) throw new Error("index.html no longer has a CSP meta element; update vite.config.ts.");
  return html.replace(developmentPolicy, `$1${productionPolicy}`);
}

// Link previews need absolute addresses, which only the published demo has.
const publishedAddress = `https://sebastianspicker.github.io${pagesBase}`;
const linkPreview = Object.entries({
  "og:title": "Musica Mathematica",
  "og:description": "24 lessons on the mathematics of music.",
  "og:type": "website",
  "og:url": publishedAddress,
  "og:image": `${publishedAddress}social.png`,
}).map(([property, content]) => ({ tag: "meta", attrs: { property, content }, injectTo: "head" as const }));

export default defineConfig(({ mode }) => {
  const isPagesBuild = mode === "pages";

  return {
    base: isPagesBuild ? pagesBase : undefined,
    define: {
      "import.meta.env.VITE_DEMO_MODE": JSON.stringify(isPagesBuild ? "true" : "false"),
    },
    // The polyfill is the only `fetch` in the bundle, and the production policy allows no connections.
    build: { modulePreload: { polyfill: false } },
    plugins: [
      react(),
      { name: "production-csp", apply: "build" as const, transformIndexHtml: productionCsp },
      ...(isPagesBuild ? [{ name: "pages-link-preview", apply: "build" as const, transformIndexHtml: () => linkPreview }] : []),
    ],
    test: {
      environment: "node",
      include: ["src/**/*.test.{js,ts,tsx}"],
    },
  };
});
