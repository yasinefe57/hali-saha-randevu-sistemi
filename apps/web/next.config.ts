import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@halisaha/shared", "@halisaha/database"],
};

export default nextConfig;

