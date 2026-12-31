import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Going back to a page you just saw is instant for five minutes. Anything you change yourself forgets these at once
  // (refresh() in the actions).
  experimental: { staleTimes: { dynamic: 300 } },
  // The address carries a version, so browsers keep it for good.
  headers: async () => [
    { source: "/world.svg", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    // Flags hardly ever change. Without this a browser asks again each time a page is drawn, and the flag is gone for a moment.
    { source: "/flags/:flag*", headers: [{ key: "Cache-Control", value: "public, max-age=2592000, stale-while-revalidate=31536000" }] },
  ],
  // The pictures of a profile and a list read these when they are drawn.
  outputFileTracingIncludes: Object.fromEntries(["/u/*/picture", "/u/*/card", "/l/*/picture", "/l/*/badge", "/s/*/picture", "/make/*/story"].map((r) => [r, ["./src/assets/fonts/*.ttf"]])),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
