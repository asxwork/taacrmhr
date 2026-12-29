import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Bill reading on the server (OCR) runs these as they are, with their own worker files.
  serverExternalPackages: ["tesseract.js", "pdfjs-dist"],
  // The bill reader's engine files are read from disk at run time, so the host's build copy must include them (they
  // were missing live, and attaching a bill stopped the app).
  outputFileTracingIncludes: { "/**": ["./node_modules/tesseract.js-core/*.wasm", "./node_modules/tesseract.js-core/*.wasm.js", "./node_modules/tesseract.js/src/worker-script/**"] },
  // Tutorial videos, their previews and brand images change rarely: browsers keep them for a week instead of
  // downloading them again on every open (a new version gets a new deploy, and the week is short enough).
  // unzipper (Excel reading) can open zips on Amazon S3 if that SDK is installed; we never do, so don't look for it.
  webpack(config, { webpack }) {
    config.plugins.push(new webpack.IgnorePlugin({ resourceRegExp: /^@aws-sdk\/client-s3$/, contextRegExp: /unzipper/ }));
    return config;
  },
  async headers() {
    return [
      { source: "/tutorials/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
      { source: "/brand/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=86400" }] },
    ];
  },
  experimental: {
    // Photo uploads and CSV imports go through server actions (default limit is 1 MB).
    serverActions: { bodySizeLimit: "150mb" },
    // The middleware (sign-in check) reads each request first and only passed on 10 MB: bigger uploads (brochures,
    // several photos) arrived cut off and failed with "Unexpected end of form".
    middlewareClientMaxBodySize: "150mb",
    // Shared hosting (Hostinger) caps threads per account; parallel build workers exhaust it.
    cpus: 1,
    // Don't load the code of all ~280 pages into memory at start: the host stops apps that use too much memory, and
    // every restart makes the next click wait. Each page's code loads the first time someone opens it.
    preloadEntriesOnStart: false,
    // "Create" buttons prefetch their screen in the background; keep that copy at most a minute.
    // Recently visited pages are reused too, so Cancel and Back are instant; any save clears this.
    staleTimes: { static: 60, dynamic: 30 },
  },
};

export default nextConfig;
