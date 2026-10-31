/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["three"],
  // Webhooks (Stripe, Pix) are App Router route handlers: there is no body parser to
  // disable — they read the raw bytes with req.text() for signature verification.
  // The Pages Router `api.bodyParser` option does not apply and must not be added here.
  experimental: {
    serverActions: { bodySizeLimit: "12mb" },
    // The OS builder validates generated code with the TypeScript compiler at runtime;
    // load it from node_modules instead of bundling it into the route. Stripe ships its
    // own Node build and is kept external too.
    serverComponentsExternalPackages: ["typescript", "stripe"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
