import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The photo video job copies these into a Vercel Sandbox, so ship them with the routes that run it.
  outputFileTracingIncludes: {
    "/api/video/**": ["./video/engine/*.py", "./video/fonts/*.otf"],
    "/api/internal/video-run": ["./video/engine/*.py", "./video/fonts/*.otf"],
    // Video clips are trimmed and checked with ffmpeg (a static Linux build, about 80 MB).
    "/api/video/[token]/clips": ["./node_modules/ffmpeg-static/ffmpeg"],
    // Reaction videos are cleaned (metadata removed) and sampled with the same ffmpeg.
    "/api/share/[via]/[token]/video/finish": ["./node_modules/ffmpeg-static/ffmpeg"],
    // Link-preview cards read the logo and the Fredoka font from disk.
    "/opengraph-image": ["./src/assets/brand/*.png", "./src/assets/fonts/*.woff"],
    "/gift/[giftToken]/opengraph-image": ["./src/assets/brand/*.png", "./src/assets/fonts/*.woff"],
  },
  // Keep ffmpeg-static as a normal Node require so it finds its binary next to itself.
  serverExternalPackages: ["ffmpeg-static"],
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
