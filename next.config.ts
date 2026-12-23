import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Going back to a page you just saw is instant for a minute. Anything you change yourself forgets these at once
  // (refresh() in the actions).
  experimental: { staleTimes: { dynamic: 60 } },
  // The address carries a version, so browsers keep it for good.
  headers: async () => [{ source: "/world.svg", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }],
  // The shared picture of a profile reads these when it is drawn.
  outputFileTracingIncludes: { "/u/*/picture": ["./src/assets/fonts/*.ttf"] },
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
