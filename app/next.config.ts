import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    // Anchor's browser build has a Node-only code path (NodeWallet) that references `fs`.
    resolveAlias: {
      fs: { browser: "./src/shims/empty.js" },
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
