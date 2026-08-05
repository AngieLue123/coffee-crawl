import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // A stray package-lock.json in the home directory makes Turbopack infer
    // the wrong workspace root, which breaks native module resolution.
    root: path.join(__dirname),
  },
};

export default nextConfig;
