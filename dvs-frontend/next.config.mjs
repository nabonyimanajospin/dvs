/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  reactStrictMode: true,

  // Validate required env vars at build time
  env: {
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1",
  },

  async headers() {
    const apiOrigin = process.env.NEXT_PUBLIC_API_BASE_URL
      ? new URL(process.env.NEXT_PUBLIC_API_BASE_URL).origin
      : "http://localhost:8000";
    const csp = [
      "default-src 'self'",
      `connect-src 'self' ${apiOrigin}`,
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'production' ? "" : " 'unsafe-eval'"}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // Public verify shell can be cached briefly at the edge; API results use their own Cache-Control.
      {
        source: "/verify",
        headers: [
          { key: "Cache-Control", value: "public, max-age=60, s-maxage=120, stale-while-revalidate=300" },
        ],
      },
      {
        source: "/verify/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=30, s-maxage=60, stale-while-revalidate=120" },
        ],
      },
      {
        source: "/institutions",
        headers: [
          { key: "Cache-Control", value: "public, max-age=60, s-maxage=120, stale-while-revalidate=300" },
        ],
      },
      {
        source: "/trust",
        headers: [
          { key: "Cache-Control", value: "public, max-age=300, s-maxage=600, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
};

export default nextConfig;
