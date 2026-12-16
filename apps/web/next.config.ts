import type { NextConfig } from "next";

const API = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@lupa/core"],
  // No floating Next.js badge in development: the screens should look exactly as they ship.
  devIndicators: false,
  // Turbopack segfaults on this machine (Node 25 on Windows), so dev and build use webpack (see package.json).
  // The browser talks to one origin: /api/* is forwarded to the NestJS server.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default nextConfig;
