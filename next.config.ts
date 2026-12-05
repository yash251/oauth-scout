import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Reports and audit records are read from disk at request time, so they have to ship with every server bundle.
  outputFileTracingIncludes: {
    "/*": ["./data/library/**/*.json", "./data/audit/**/*.json"],
  },
  cacheComponents: true,
  partialPrefetching: true,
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
