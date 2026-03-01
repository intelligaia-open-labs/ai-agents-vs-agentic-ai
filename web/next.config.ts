import type { NextConfig } from "next";

const config: NextConfig = {
  // Import agent / agentic code from the parent src/ directory.
  experimental: {
    externalDir: true,
  },
  // The parent src/ uses Node-ESM-style `.js` extensions on imports of .ts files.
  // Tell webpack to try .ts/.tsx when resolving those.
  webpack(cfg) {
    cfg.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"],
    };
    return cfg;
  },
};

export default config;
