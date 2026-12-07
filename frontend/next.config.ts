import type { NextConfig } from "next";

// [TEMP DISABLED - Original Localhost Config]
// const nextConfig: NextConfig = {
//   /* config options here */
// };

const BACKEND_ORIGIN =
  process.env.BACKEND_PROXY_TARGET || "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Izinkan origin VS Code DevTunnels agar resource dev Next.js 16 (/_next/*) tidak diblokir 403
  allowedDevOrigins: ["*.devtunnels.ms", "**.devtunnels.ms", "127.0.0.1"],
  experimental: {
    proxyTimeout: 60000,
  },
  async rewrites() {
    return [
      {
        source: "/api-backend/storage/:path*",
        destination: `${BACKEND_ORIGIN}/storage/:path*`,
      },
      {
        source: "/storage/:path*",
        destination: `${BACKEND_ORIGIN}/storage/:path*`,
      },
      {
        source: "/api-backend/:path*",
        destination: `${BACKEND_ORIGIN}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
