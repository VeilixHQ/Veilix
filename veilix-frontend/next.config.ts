import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), display-capture=(), browsing-topics=(), bluetooth=()" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const paymentHeaders = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Permissions-Policy", value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com"), usb=(), serial=(), hid=(), display-capture=(), browsing-topics=(), bluetooth=()' },
];

const paymentRoutes = ["/paiement", "/paiement/:path*"];

const fallbackContentSecurityPolicy = "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const outsideProxy = ["/_next/static/:path*", "/_next/image", "/favicon.ico"];

const sharedAssets = ["/logo.png", "/vlx-mark.svg", "/vlx-mark-white.png", "/vlx-black.svg", "/vlx-white.svg"];

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: {
    isrFlushToDisk: false,
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      ...paymentRoutes.map((source) => ({
        source,
        headers: paymentHeaders,
      })),
      ...outsideProxy.map((source) => ({
        source,
        headers: [{ key: "Content-Security-Policy", value: fallbackContentSecurityPolicy }],
      })),
      ...sharedAssets.map((source) => ({
        source,
        headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }],
      })),
    ];
  },
};

export default nextConfig;
