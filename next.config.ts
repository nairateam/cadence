import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Plain static files: host anywhere, install as an app, works offline.
  output: "export",
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
