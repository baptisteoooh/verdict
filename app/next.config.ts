import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // let the dev server answer on 127.0.0.1 too (it only trusts localhost by default)
  allowedDevOrigins: ["127.0.0.1"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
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
