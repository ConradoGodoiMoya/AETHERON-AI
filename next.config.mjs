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
    serverComponentsExternalPackages: ["typescript", "stripe", "@electric-sql/pglite"],
    // The builder type-checks generated projects against these declarations, read from disk at
    // runtime, so the deployment must carry them. react-hook-form and @hookform/resolvers are
    // dependencies of this app for this reason alone.
    outputFileTracingIncludes: {
      "/api/os/generate": [
        "./node_modules/@electric-sql/pglite/dist/**/*",
        "./node_modules/typescript/lib/lib*.d.ts",
        ...["next", "zod", "react-hook-form", "@hookform/resolvers", "@supabase", "@types", "csstype", "undici-types", "clsx", "tailwind-merge", "lucide-react", "cookie", "zustand"].flatMap((pkg) => [
          `./node_modules/${pkg}/**/*.d.{ts,mts,cts}`,
          `./node_modules/${pkg}/**/package.json`,
        ]),
      ],
    },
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
