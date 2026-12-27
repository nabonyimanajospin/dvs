/** @type {import('next').NextConfig} */
import path from "path";
import { fileURLToPath } from "url";
import { withSentryConfig } from "@sentry/nextjs/config";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const backendOrigin = (
  process.env.DDVS_BACKEND_ORIGIN ||
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/api\/v\d+$/, "") ||
  "http://127.0.0.1:8000"
).replace(/\/$/, "");

// Extra hosts allowed to load the development server (comma-separated, no port), for testing on a phone.
const devOrigins = (process.env.DDVS_DEV_ORIGINS || "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

const nextConfig = {
  output: "standalone",
  reactStrictMode: true,
  // Keep the development toolbar out of the application UI. Compile/runtime
  // errors still appear through Next's error overlay and the server console.
  devIndicators: false,
  // Next 16 blocks /_next/* when the browser host differs from the
  // hostname the dev server thinks it is (localhost vs 127.0.0.1).
  // Without this, login/verify pages look fine but clicks do nothing.
  // Phone testing: scripts/start-lan.ps1 sets DDVS_DEV_ORIGINS to this PC's Wi-Fi address.
  allowedDevOrigins: ["127.0.0.1", "localhost", ...devOrigins],
  // Keeps Turbopack scoped to dvs-frontend (avoids wrong lockfile on Windows Desktop paths)
  turbopack: {
    root: projectRoot,
  },

  // Validate required env vars at build time
  env: {
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1",
  },

  // Forwarding to the backend stops after 30 seconds by default, which cut off large uploads and big batches.
  // Ten minutes, like the browser (lib/api.ts) and the production proxy (infra/nginx/nginx.conf).
  experimental: { proxyTimeout: 600_000 },

  // Same-origin /api/v1 → backend. Login cookies stay on the page host
  // (fixes Windows localhost vs 127.0.0.1 session bounce after sign-in).
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },

  async headers() {
    const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
    let apiOrigin = "http://127.0.0.1:8000";
    try {
      apiOrigin = new URL(apiBase).origin;
    } catch {
      /* keep default */
    }
    const connectSources = new Set(["'self'", apiOrigin, "http://localhost:8000", "http://127.0.0.1:8000"]);
    if (process.env.NODE_ENV !== "production") {
      connectSources.add("ws://localhost:3000");
      connectSources.add("ws://127.0.0.1:3000");
      for (const host of devOrigins) connectSources.add(`ws://${host}:3000`); // live-reload socket on a phone
      // Exact LAN origins only — browsers do not treat CIDR (192.168.0.0/16) as a subnet.
      for (const extra of (process.env.DDVS_CSP_CONNECT_ORIGINS || "").split(",")) {
        const origin = extra.trim();
        if (origin.startsWith("http://") || origin.startsWith("https://") || origin.startsWith("ws://")) {
          connectSources.add(origin.replace(/\/$/, ""));
        }
      }
    }
    const csp = [
      "default-src 'self'",
      `connect-src ${Array.from(connectSources).join(" ")}`,
      `script-src 'self'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-inline' 'unsafe-eval'"}`,
      // Note: style-src requires 'unsafe-inline' for Tailwind CSS JIT utility classes.
      // script-src enforces strict 'self' execution without unsafe-inline in production.
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      // Certificate previews are PDFs opened from a local blob: URL inside a frame.
      "frame-src 'self' blob: https://accounts.google.com",
      "font-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ");
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
      {
        source: "/verify",
        headers: [
          { key: "Cache-Control", value: "public, max-age=60, s-maxage=120, stale-while-revalidate=300" },
        ],
      },
      {
        source: "/verify/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store" },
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


export default withSentryConfig(nextConfig, {
  silent: true,
  org: "dvs",
  project: "dvs-frontend",
  widenClientFileUpload: true,
  hideSourceMaps: true,
  disableLogger: true,
});
